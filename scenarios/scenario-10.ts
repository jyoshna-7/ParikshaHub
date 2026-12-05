
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
import { db, pool } from "../shared/db";
import { answerSheets } from "../shared/schema";

const BASE = "http://localhost:3006";

async function request(
  path: string,
  method = "GET",
  body?: unknown
) {
  const response = await fetch(BASE + path, {
    method,
    headers: {
      "Content-Type": "application/json"
    },
    body: body === undefined
      ? undefined
      : JSON.stringify(body)
  });

  const data: any = await response.json();

  if (!response.ok) {
    throw new Error(JSON.stringify(data));
  }

  return data;
}

async function run() {
  const sheets = await db.select()
    .from(answerSheets)
    .where(eq(answerSheets.status, "PROCESSED"));

  assert(sheets.length > 0, "No processed sheets");

  const shifts = [...new Set(
    sheets.map(sheet => sheet.shiftId)
  )];

  const existing = await request("/answer-keys");

  const version = Math.max(
    0,
    ...existing.map((key: any) => key.version)
  ) + 1;

  type Key = string[] | "DROPPED";

  const original: Record<string, Key[]> = {};
  const revised: Record<string, Key[]> = {};

  for (const shift of shifts) {
    original[shift] = Array.from(
      { length: 150 },
      (_, i) => [["A", "B", "C", "D"][i % 4]]
    );

    revised[shift] = JSON.parse(
      JSON.stringify(original[shift])
    );

    revised[shift][0] = ["B"];
    revised[shift][1] = ["C"];
    revised[shift][2] = ["D"];
    revised[shift][3] = "DROPPED";
  }

  await request("/answer-keys", "POST", {
    version,
    reason: "Initial answer key",
    keys: original
  });

  const first = await request(
    `/scoring/run/${version}`,
    "POST"
  );

  console.log("Initial scoring:", first);

  await request("/answer-keys", "POST", {
    version: version + 1,
    reason: "Three corrected answers and one dropped question",
    keys: revised
  });

  const second = await request(
    `/scoring/run/${version + 1}`,
    "POST"
  );

  console.log("Revised scoring:", second);

  assert.equal(first.scoredCandidates, sheets.length);
  assert.equal(second.scoredCandidates, sheets.length);

  function marks(answer: unknown, key: Key) {
    if (key === "DROPPED") return 1;
    if (answer === null) return 0;
    return key.includes(String(answer)) ? 1 : -0.25;
  }

  for (const sheet of sheets) {
    const result = await request(
      `/results/${sheet.candidateId}`
    );

    const before = result.history.find(
      (r: any) => r.keyVersion === version
    );

    const after = result.history.find(
      (r: any) => r.keyVersion === version + 1
    );

    assert(before && after);
    assert.equal(after.dropped, 1);
    assert.equal(
      after.explanation.questionChanges.length,
      4
    );

    const answers = sheet.answers as unknown[];

    const expectedBefore = answers.reduce<number>(
      (sum, answer, i) =>
        sum + marks(answer, original[sheet.shiftId][i]),
      0
    );

    const expectedAfter = answers.reduce<number>(
      (sum, answer, i) =>
        sum + marks(answer, revised[sheet.shiftId][i]),
      0
    );

    assert.equal(before.rawMarks, expectedBefore);
    assert.equal(after.rawMarks, expectedAfter);

    assert(Number.isFinite(after.normalisedMarks));

    assert(
      after.normalisationVersion >
      before.normalisationVersion
    );

    console.log({
      candidateId: sheet.candidateId,
      oldMarks: before.rawMarks,
      newMarks: after.rawMarks,
      difference: after.rawMarks - before.rawMarks,
      normalisedMarks: after.normalisedMarks,
      rank: after.rank
    });
  }

  const merit = await request(`/merit/${version + 1}`);

  assert.equal(merit.length, sheets.length);

  for (let i = 0; i < merit.length; i++) {
    assert.equal(merit[i].rank, i + 1);

    if (i > 0) {
      assert(
        merit[i - 1].normalisedMarks >=
        merit[i].normalisedMarks
      );
    }
  }

  console.log("PASS: Answer key versioning");
  console.log("PASS: Three corrected answers");
  console.log("PASS: Dropped question marks");
  console.log("PASS: Raw marks recalculation");
  console.log("PASS: Normalisation version updated");
  console.log("PASS: Candidate explanations");
  console.log("PASS: Merit list ordering");
  console.log("SCENARIO 10 DEMO CHECKS PASSED");
}

run()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());

  