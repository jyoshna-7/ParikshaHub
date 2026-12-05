import { z } from "zod";

export const centreSchema = z.object({
  name: z.string().trim().min(1).max(200),
  districtId: z.number().int().positive(),
  address: z.string().trim().min(1).max(500),
  hasGroundFloor: z.boolean().default(false),
  supportsScribe: z.boolean().default(false)
});

export const shiftSchema = z.object({
  centreId: z.string().uuid(),
  examDate: z.string().date(),
  shiftNumber: z.number().int().positive(),
  capacity: z.number().int().positive(),
  groundFloorCapacity: z.number().int().nonnegative().default(0),
  scribeCapacity: z.number().int().nonnegative().default(0)
}).refine(
  (data) =>
    data.groundFloorCapacity <= data.capacity &&
    data.scribeCapacity <= data.capacity,
  {
    message: "Accessibility capacity cannot exceed total capacity"
  }
);

export const allocationSchema = z.object({
  candidateId: z.string().uuid()
});