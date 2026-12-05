
import { asc, notExists, eq } from "drizzle-orm";
import { db, pool } from "../../shared/db";
import { allocations, answerSheets } from "../../shared/schema";
import { randomUUID } from "node:crypto";

const BASE_URL =
  process.env.SCAN_SERVICE_URL ||
  "http://localhost:3005";

async function request(
  path: string,
  method = "GET",
  body?: unknown
) {
  const response = await fetch(
    `${BASE_URL}${path}`,
    {
      method,
      headers: {
        "Content-Type": "application/json"
      },
      body: body === undefined
        ? undefined
        : JSON.stringify(body)
    }
  );

  const data: any = await response.json();

  if (!response.ok) {
    throw new Error(
      `${response.status}: ${JSON.stringify(data)}`
    );
  }

  return data;
}

async function run() {
  const candidates = await db.select()
  .from(allocations)
  .where(
    notExists(
      db.select()
        .from(answerSheets)
        .where(
          eq(
            answerSheets.candidateId,
            allocations.candidateId
          )
        )
    )
  )
  .orderBy(asc(allocations.id))
  .limit(4);

  if (candidates.length < 4) {
    throw new Error(
      "At least four allocated candidates required"
    );
  }

  const batchData = {
    hubId: "HYDERABAD-HUB-01",
    externalBatchId: `DEMO-BATCH-${randomUUID()}`,
    expectedSheets: candidates.length
  };

  const created = await request(
    "/scan-batches",
    "POST",
    batchData
  );

  const batchId = created.batch.id;

  console.log("Batch:", batchId);

  async function upload(index: number) {
    const candidate = candidates[index];

    const options = ["A", "B", "C", "D"];

    const answers = Array.from(
      { length: 150 },
      (_, question) =>
        options[(question + index) % 4]
    );

    const content = Buffer.from(
      JSON.stringify({
        candidateId: candidate.candidateId,
        shiftId: candidate.shiftId,
        answers
      })
    ).toString("base64");

    const result = await request(
      `/scan-batches/${batchId}/sheets`,
      "POST",
      {
        candidateId: candidate.candidateId,
        shiftId: candidate.shiftId,
        sheetNumber: index + 1,
        content
      }
    );

    console.log(
      `Sheet ${index + 1}:`,
      result.message
    );
  }

  // First half of the upload.
  await upload(0);
  await upload(1);

  console.log("Simulating interrupted upload...");

  const progress = await request(
    `/scan-batches/${batchId}`
  );

  console.log(
    "Missing sheets:",
    progress.missingSheets
  );

  // Resume the same batch.
  const resumed = await request(
    "/scan-batches",
    "POST",
    batchData
  );

  if (resumed.batch.id !== batchId) {
    throw new Error("Duplicate batch created");
  }

  for (const number of progress.missingSheets) {
    await upload(number - 1);
  }

  await request(
    `/scan-batches/${batchId}/complete`,
    "POST"
  );

  console.log("Simulating duplicate batch upload...");

  const duplicate = await request(
    "/scan-batches",
    "POST",
    batchData
  );

  if (duplicate.batch.id !== batchId) {
    throw new Error("Duplicate batch detected");
  }

  for (let i = 0; i < candidates.length; i++) {
    await upload(i);
  }

  const final = await request(
    `/scan-batches/${batchId}`
  );

  if (
    final.uploadedCount !== candidates.length ||
    final.missingSheets.length !== 0 ||
    final.batch.status !== "COMPLETED"
  ) {
    throw new Error("Batch invariant failed");
  }

  console.log("Final uploaded count:", final.uploadedCount);
  console.log("Missing sheets:", final.missingSheets);
  console.log("Batch status:", final.batch.status);

  console.log("Scan upload and resume checks PASSED");
}

run()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
