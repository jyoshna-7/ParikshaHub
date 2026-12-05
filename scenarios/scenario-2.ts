
import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID, randomInt } from "node:crypto";
import { pool } from "../shared/db";

const BASE = "http://localhost:3003";
const runId = randomUUID();
let district1: number;
let district2: number;
let district3: number;

async function post(url: string, body: unknown) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });

  return {
    status: response.status,
    data: await response.json()
  };
}

async function createCentre(
  districtId: number,
  capacity: number
) {
  const centre = await post(`${BASE}/centres`, {
    name: `Scenario 2 Centre ${districtId}`,
    districtId,
    address: "Test Examination Centre",
    hasGroundFloor: true,
    supportsScribe: true
  });

  assert.equal(centre.status, 201);

  const shift = await post(`${BASE}/shifts`, {
    centreId: centre.data.id,
    examDate: "2026-12-20",
    shiftNumber: 1,
    capacity,
    groundFloorCapacity: 1,
    scribeCapacity: 1
  });

  assert.equal(shift.status, 201);

  return shift.data.id;
}

async function createCandidate(
  index: number,
  groundFloor = false,
  scribe = false,
  eligible = true
) {
  const candidate = await post(
    "http://localhost:3001/candidates",
    {
      name: `Allocation Test ${index}`,
      email: `${runId}-${index}@example.com`,
      phone: "9876543210",
      dateOfBirth: "2000-05-15",
      districtPreference1: district1,
      districtPreference2: district2,
      districtPreference3: district3,
      needsGroundFloor: groundFloor,
      needsScribe: scribe,
      feeWaiver: true
    }
  );

  assert.ok(candidate.status < 300);

  const candidateId = candidate.data.candidateId;
  assert.ok(candidateId);

  if (eligible) {
    const payment = await post(
      "http://localhost:3002/payments/initiate",
      {
        candidateId,
        idempotencyKey: `s2-${runId}-${index}`
      }
    );

    assert.equal(payment.data.status, "WAIVED");
  }

  return candidateId;
}

async function allocate(candidateId: string) {
  return post(`${BASE}/allocations`, {
    candidateId
  });
}

async function run() {
      const available = await pool.query(`
    SELECT district
    FROM generate_series(1, 30) AS district
    WHERE NOT EXISTS (
      SELECT 1 FROM exam_centres
      WHERE district_id = district
    )
    ORDER BY district DESC
    LIMIT 3
  `);

  assert.ok(
    available.rows.length >= 3,
    "Not enough unused test districts"
  );

  district1 = available.rows[0].district;
  district2 = available.rows[1].district;
  district3 = available.rows[2].district;
  const shift1 = await createCentre(district1, 5);
  const shift2 = await createCentre(district2, 5);

  const first = await createCandidate(1, true, true);
  const second = await createCandidate(2, true, true);
  const unpaid = await createCandidate(3, false, false, false);

  const rejected = await allocate(unpaid);
  assert.equal(rejected.status, 403);

  console.log("PASS: Unpaid candidate rejected");

  const a = await allocate(first);

  assert.equal(a.status, 201);
  assert.equal(a.data.allocation.shiftId, shift1);

  console.log("PASS: First district preference");

  const b = await allocate(second);

  assert.equal(b.status, 201);
  assert.equal(b.data.allocation.shiftId, shift2);

  console.log("PASS: Accessibility capacity and district fallback");

  const duplicate = await allocate(first);

  assert.equal(duplicate.status, 200);
  assert.equal(
    duplicate.data.allocation.id,
    a.data.allocation.id
  );

  console.log("PASS: Duplicate allocation prevented");

  const ids: string[] = [];

  for (let i = 4; i <= 15; i++) {
    ids.push(await createCandidate(i));
  }

  const results = await Promise.all(
    ids.map(id => allocate(id))
  );

  const successful = results.filter(
    result => result.status === 201
  );

  const full = results.filter(
    result => result.status === 409
  );

  assert.equal(successful.length, 8);
  assert.equal(full.length, 4);

  console.log("PASS: Concurrent allocation");
  console.log("PASS: Excess candidates rejected");

  const capacityCheck = await pool.query(
    `SELECT
       s.id,
       s.capacity,
       COUNT(a.id)::int AS allocated
     FROM exam_shifts s
     LEFT JOIN allocations a ON a.shift_id = s.id
     WHERE s.id IN ($1, $2)
     GROUP BY s.id, s.capacity`,
    [shift1, shift2]
  );

  assert.equal(capacityCheck.rows.length, 2);

  for (const row of capacityCheck.rows) {
    assert.equal(row.allocated, 5);
    assert.ok(row.allocated <= row.capacity);
  }

  console.log("PASS: No seat overbooking");

  const events = await pool.query(
    `SELECT
       a.id,
       COUNT(o.id)::int AS event_count
     FROM allocations a
     LEFT JOIN outbox_events o
       ON o.aggregate_id = a.id
       AND o.event_type = 'CandidateAllocated'
     WHERE a.shift_id IN ($1, $2)
     GROUP BY a.id`,
    [shift1, shift2]
  );

  assert.equal(events.rows.length, 10);

  for (const row of events.rows) {
    assert.equal(row.event_count, 1);
  }

  console.log("PASS: Exactly one outbox event per allocation");

  console.log("\nTotal seats: 10");
  console.log("Allocated candidates: 10");
  console.log("Capacity rejections: 4");
  console.log("Unpaid rejections: 1");

  console.log("\nSCENARIO 2 DEMO CHECKS PASSED");
}

run()
  .catch(error => {
    console.error("SCENARIO 2 FAILED:", error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
