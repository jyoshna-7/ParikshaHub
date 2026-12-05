import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn, ChildProcess } from "node:child_process";
import { pool } from "../shared/db";
import { downloadFile } from "../shared/s3";

const runId = randomUUID();

let worker: ChildProcess | undefined;

const sleep = (ms: number) =>
  new Promise(resolve => setTimeout(resolve, ms));

async function post(url: string, body: unknown) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });

  const data = await response.json();

  assert.ok(
    response.ok,
    JSON.stringify(data)
  );

  return data;
}

function startWorker(crashCandidate = "") {
  const child = spawn(
    process.execPath,
    [
      "--import",
      "tsx",
      "workers/admit-card-worker/index.ts"
    ],
    {
      env: {
        ...process.env,
        SCENARIO4_CRASH_CANDIDATE: crashCandidate
      },
      stdio: "inherit"
    }
  );

  worker = child;

  return child;
}

async function waitForExit(child: ChildProcess) {
  return new Promise<number | null>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error("Worker crash timeout"));
    }, 120000);

    child.once("exit", code => {
      clearTimeout(timer);
      resolve(code);
    });

    child.once("error", error => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

async function createCandidate(index: number) {
  const candidate = await post(
    "http://localhost:3001/candidates",
    {
      name: `Recovery Test ${index}`,
      email: `${runId}-${index}@example.com`,
      dateOfBirth: "2000-05-15",
      districtPreference1: 25,
      districtPreference2: 26,
      districtPreference3: 27,
      needsGroundFloor: false,
      needsScribe: false,
      feeWaiver: true
    }
  );

  const candidateId = candidate.candidateId;

  assert.ok(candidateId);

  await post(
    "http://localhost:3002/payments/initiate",
    {
      candidateId,
      idempotencyKey: `s4-${runId}-${index}`
    }
  );

  return candidateId;
}

async function allocate(candidateId: string) {
  await post(
    "http://localhost:3003/allocations",
    { candidateId }
  );
}

async function getCards(ids: string[]) {
  const result = await pool.query(
    `SELECT candidate_id, status, object_key,
            verification_token, version
     FROM admit_cards
     WHERE candidate_id = ANY($1::uuid[])`,
    [ids]
  );

  return result.rows;
}

async function waitForCards(ids: string[]) {
  for (let i = 0; i < 120; i++) {
    const cards = await getCards(ids);

    if (
      cards.length === ids.length &&
      cards.every(card => card.status === "GENERATED")
    ) {
      return cards;
    }

    await sleep(1000);
  }

  throw new Error("Admit card generation timeout");
}

async function run() {
  const centre = await post(
    "http://localhost:3003/centres",
    {
      name: `Recovery Centre ${runId.slice(0, 8)}`,
      districtId: 25,
      address: "Scenario 4 Test Centre",
      hasGroundFloor: true,
      supportsScribe: true
    }
  );

  await post(
    "http://localhost:3003/shifts",
    {
      centreId: centre.id,
      examDate: "2026-12-20",
      shiftNumber: 1,
      capacity: 20,
      groundFloorCapacity: 5,
      scribeCapacity: 5
    }
  );

  const ids: string[] = [];

  for (let i = 1; i <= 6; i++) {
    ids.push(await createCandidate(i));
  }

  console.log("PASS: Six test candidates created");

  // Crash while processing the fourth candidate.
  const crashCandidate = ids[3];

  const firstWorker = startWorker(crashCandidate);

  const exitPromise = waitForExit(firstWorker);

  // Complete the first three cards.
  for (const id of ids.slice(0, 3)) {
    await allocate(id);
  }

  await waitForCards(ids.slice(0, 3));

  console.log("PASS: First three cards generated");

  // Queue the remaining candidates.
  for (const id of ids.slice(3)) {
    await allocate(id);
  }

  const exitCode = await exitPromise;

  assert.equal(exitCode, 99);

  console.log("PASS: Worker crashed during generation");

  const beforeRestart = await getCards(ids);

  const interrupted = beforeRestart.find(
    card => card.candidate_id === crashCandidate
  );

  assert.ok(interrupted);
  assert.equal(interrupted.status, "PENDING");

  const interruptedToken =
    interrupted.verification_token;

  const uploadedPDF = await downloadFile(
    `cards/${crashCandidate}/v1.pdf`
  );

  assert.equal(
    uploadedPDF.subarray(0, 5).toString(),
    "%PDF-"
  );

  console.log("PASS: PDF uploaded before crash");

  console.log("PASS: Interrupted transaction rolled back");

  // Restart without crash simulation.
  startWorker();

  const cards = await waitForCards(ids);

  assert.equal(cards.length, 6);

  console.log("PASS: All six cards recovered");

  assert.equal(
    new Set(cards.map(card => card.candidate_id)).size,
    6
  );

  assert.equal(
    new Set(cards.map(card => card.object_key)).size,
    6
  );

  assert.ok(
    cards.every(card => card.version === 1)
  );

  const recovered = cards.find(
    card => card.candidate_id === crashCandidate
  );

  assert.equal(
    recovered.verification_token,
    interruptedToken
  );

  console.log("PASS: No duplicate cards");
  console.log("PASS: Original verification token preserved");

  for (const card of cards) {
    const pdf = await downloadFile(card.object_key);

    assert.equal(
      pdf.subarray(0, 5).toString(),
      "%PDF-"
    );

    const response = await fetch(
      `http://localhost:3004/verify/${card.verification_token}`
    );

    const verification = await response.json();

    assert.equal(verification.valid, true);
  }

  console.log("PASS: All PDFs and verification tokens valid");

  console.log("\nTotal candidates: 6");
  console.log("Generated cards: 6");
  console.log("Missing cards: 0");
  console.log("Duplicate cards: 0");

  console.log("\nSCENARIO 4 DEMO CHECKS PASSED");
}

run()
  .catch(error => {
    console.error("SCENARIO 4 FAILED:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (worker && worker.exitCode === null) {
      worker.kill();
    }

    await pool.end();
  });