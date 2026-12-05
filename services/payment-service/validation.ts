import { z } from "zod";

export const paymentSchema = z.object({
  candidateId: z.uuid(),

  idempotencyKey: z.string()
    .trim()
    .min(1)
    .max(100)
});

export const webhookSchema = z.object({
  paymentId: z.uuid(),

  gatewayPaymentId: z.string()
    .trim()
    .min(1)
    .max(255),

  status: z.enum(["SUCCESS", "FAILED"])
});