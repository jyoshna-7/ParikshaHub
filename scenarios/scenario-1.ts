
import "dotenv/config";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";

const BASE = "http://localhost:3002";
const secret = process.env.PAYMENT_WEBHOOK_SECRET;

if (!secret) {
  throw new Error("Missing webhook secret");
}

async function post(
  url: string,
  body: unknown,
  signed = false
) {
  const raw = JSON.stringify(body);

  const headers: Record<string, string> = {
    "Content-Type": "application/json"
  };

  if (signed) {
    headers["x-webhook-signature"] = createHmac(
      "sha256",
      secret!
    ).update(raw).digest("hex");
  }

  const response = await fetch(url, {
    method: "POST",
    headers,
    body: raw
  });

  return {
    status: response.status,
    data: await response.json()
  };
}

async function run() {
  const unique = randomUUID();

  const registration = await post(
    "http://localhost:3001/candidates",
    {
      name: "Payment Scenario Test",
      email: `${unique}@example.com`,
      phone: "9876543210",
      dateOfBirth: "2000-05-15",
      districtPreference1: 1,
      districtPreference2: 2,
      districtPreference3: 3,
      needsGroundFloor: false,
      needsScribe: false,
      feeWaiver: false
    }
  );

  assert.ok(registration.status < 300);

  const candidateId =
    registration.data.candidateId;

  assert.ok(candidateId);

  const request = {
    candidateId,
    idempotencyKey: `scenario-1-${unique}`
  };

  const first = await post(
    `${BASE}/payments/initiate`,
    request
  );

  assert.equal(first.status, 201);
  assert.equal(first.data.status, "PENDING");
  assert.equal(first.data.amount, 500);

  console.log("PASS: Payment initiated");

  // Simulate a lost client response and retry.
  const retry = await post(
    `${BASE}/payments/initiate`,
    request
  );

  assert.equal(retry.status, 200);
  assert.equal(retry.data.id, first.data.id);

  console.log("PASS: Lost-response retry is idempotent");

  const webhook = {
    paymentId: first.data.id,
    gatewayPaymentId: `gateway-${unique}`,
    status: "SUCCESS"
  };

  const unsigned = await post(
    `${BASE}/payments/webhook`,
    webhook
  );

  assert.equal(unsigned.status, 401);

  console.log("PASS: Unsigned callback rejected");

  await new Promise(resolve =>
    setTimeout(resolve, 1000)
  );

  const success = await post(
    `${BASE}/payments/webhook`,
    webhook,
    true
  );

  assert.equal(success.status, 200);
  assert.equal(success.data.payment.status, "PAID");

  console.log("PASS: Delayed success callback");

  const duplicate = await post(
    `${BASE}/payments/webhook`,
    webhook,
    true
  );

  assert.equal(duplicate.status, 200);

  assert.equal(
    duplicate.data.payment.paidAt,
    success.data.payment.paidAt
  );

  console.log("PASS: Duplicate callback ignored");

  const lateFailure = await post(
    `${BASE}/payments/webhook`,
    {
      ...webhook,
      status: "FAILED"
    },
    true
  );

  assert.equal(lateFailure.status, 409);

  console.log("PASS: Late failure cannot overwrite PAID");

  const finalPayment = await post(
    `${BASE}/payments/initiate`,
    request
  );

  assert.equal(finalPayment.data.status, "PAID");
  assert.equal(finalPayment.data.id, first.data.id);

  console.log("PASS: Final payment consistency");

  console.log(
    "\nSCENARIO 1 DEMO CHECKS PASSED"
  );
}

run().catch(error => {
  console.error("SCENARIO 1 FAILED:", error);
  process.exitCode = 1;
});
