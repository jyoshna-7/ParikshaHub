import "dotenv/config";
import express from "express";
import cors from "cors";
import { eq, and } from "drizzle-orm";
import { db } from "../../shared/db";
import { candidates, payments } from "../../shared/schema";
import { paymentSchema, webhookSchema } from "./validation";

import { createHmac, timingSafeEqual } from "node:crypto";

const app = express();

app.use(cors());

app.use(express.json({
  verify: (req, res, buf) => {
    (req as express.Request & {
      rawBody?: Buffer
    }).rawBody = Buffer.from(buf);
  }
}));

const PORT = 3002;

const EXAM_FEE = Number(process.env.EXAM_FEE);

if (!Number.isInteger(EXAM_FEE) || EXAM_FEE <= 0) {
  throw new Error("Invalid EXAM_FEE configuration");
}

const WEBHOOK_SECRET = process.env.PAYMENT_WEBHOOK_SECRET;

if (!WEBHOOK_SECRET) {
  throw new Error("Missing PAYMENT_WEBHOOK_SECRET configuration");
}

app.get("/health", (req, res) => {
  res.json({
    service: "payment-service",
    status: "healthy"
  });
});

app.post("/payments/initiate", async (req, res) => {
  try {
    const parsed = paymentSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        message: "Invalid payment details",
        errors: parsed.error.issues
      });
    }

    const { candidateId, idempotencyKey } = parsed.data;

    const candidate = await db
      .select()
      .from(candidates)
      .where(eq(candidates.id, candidateId));

    if (candidate.length === 0) {
      return res.status(404).json({
        message: "Candidate not found"
      });
    }

    const existingKey = await db
      .select()
      .from(payments)
      .where(eq(payments.idempotencyKey, idempotencyKey));

    if (existingKey.length > 0) {
      if (existingKey[0].candidateId !== candidateId) {
        return res.status(409).json({
          message: "Idempotency key already used"
        });
      }

      return res.status(200).json(existingKey[0]);
    }

    const existingPayment = await db
      .select()
      .from(payments)
      .where(eq(payments.candidateId, candidateId));

    if (existingPayment.length > 0) {
      return res.status(200).json(existingPayment[0]);
    }

    const amount = candidate[0].feeWaiver ? 0 : EXAM_FEE;

    const result = await db
      .insert(payments)
      .values({
        candidateId,
        amount,
        idempotencyKey,
        status: candidate[0].feeWaiver ? "WAIVED" : "PENDING"
      })
      .onConflictDoNothing()
      .returning();

    if (result.length === 0) {
      return res.status(409).json({
        message: "Payment already exists. Retry request."
      });
    }

    return res.status(201).json(result[0]);

  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: "Payment initiation failed"
    });
  }
});

app.post("/payments/webhook", async (req, res) => {
  try {
    const signature = req.get("x-webhook-signature");

const rawBody = (req as express.Request & {
  rawBody?: Buffer
}).rawBody;

if (!signature || !rawBody) {
  return res.status(401).json({
    message: "Missing webhook signature or body"
  });
}

if (!/^[a-fA-F0-9]{64}$/.test(signature)) {
  return res.status(401).json({
    message: "Invalid webhook signature"
  });
}

const expectedSignature = createHmac(
  "sha256",
  WEBHOOK_SECRET
)
  .update(rawBody)
  .digest();

const receivedSignature = Buffer.from(signature, "hex");

if (!timingSafeEqual(expectedSignature, receivedSignature)) {
  return res.status(401).json({
    message: "Invalid webhook signature"
  });
}

    // Validate webhook data
    const parsed = webhookSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        message: "Invalid webhook details",
        errors: parsed.error.issues
      });
    }

    const { paymentId, gatewayPaymentId, status } =
      parsed.data;

    // Find existing payment
    const [payment] = await db
      .select()
      .from(payments)
      .where(eq(payments.id, paymentId));

    if (!payment) {
      return res.status(404).json({
        message: "Payment not found"
      });
    }

    // Protect fee waiver payments
    if (payment.status === "WAIVED") {
      return res.status(409).json({
        message: "Payment is already waived"
      });
    }

    const newStatus =
      status === "SUCCESS" ? "PAID" : "FAILED";

    // Handle duplicate webhook
    if (
      payment.status === newStatus &&
      payment.gatewayPaymentId === gatewayPaymentId
    ) {
      return res.status(200).json({
        message: "Webhook already processed",
        payment
      });
    }

    // Prevent modification of completed payments
    if (payment.status !== "PENDING") {
      return res.status(409).json({
        message: "Payment already finalized"
      });
    }

    // Update payment atomically
    const [updatedPayment] = await db
      .update(payments)
      .set({
        status: newStatus,
        gatewayPaymentId,
        paidAt: status === "SUCCESS" ? new Date() : null,
        updatedAt: new Date()
      })
      .where(
        and(
          eq(payments.id, paymentId),
          eq(payments.status, "PENDING")
        )
      )
      .returning();

    if (!updatedPayment) {
      return res.status(409).json({
        message: "Payment already updated. Retry request."
      });
    }

    return res.status(200).json({
      message: "Webhook processed successfully",
      payment: updatedPayment
    });

  } catch (error: any) {
    if (
      error.code === "23505" ||
      error.cause?.code === "23505"
    ) {
      return res.status(409).json({
        message: "Gateway payment ID already used"
      });
    }

    console.error(error);

    return res.status(500).json({
      message: "Webhook processing failed"
    });
  }
});
app.listen(PORT, () => {
  console.log(`Payment Service running on port ${PORT}`);
});