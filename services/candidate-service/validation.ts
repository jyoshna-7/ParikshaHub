import { z } from "zod";

export const candidateSchema = z.object({
  name: z.string().trim().min(2).max(150),

  email: z.string().trim().email().max(255)
    .transform(value => value.toLowerCase()),

  dateOfBirth: z.iso.date().refine(
    value => value < new Date().toISOString().slice(0, 10),
    "Date of birth must be in the past"
  ),

  districtPreference1: z.number().int().min(1).max(30),
  districtPreference2: z.number().int().min(1).max(30),
  districtPreference3: z.number().int().min(1).max(30),

  needsGroundFloor: z.boolean().default(false),
  needsScribe: z.boolean().default(false),
  feeWaiver: z.boolean().default(false)

}).refine(
  data => new Set([
    data.districtPreference1,
    data.districtPreference2,
    data.districtPreference3
  ]).size === 3,
  {
    message: "District preferences must be different"
  }
);