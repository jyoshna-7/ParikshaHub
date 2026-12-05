import "dotenv/config";
import express from "express";
import cors from "cors";

import { eq, asc, inArray } from "drizzle-orm";

import { db } from "../../shared/db";

import {
  candidates,
  payments,
  examCentres,
  examShifts,
  allocations,
  outboxEvents
} from "../../shared/schema";

import {
  centreSchema,
  shiftSchema,
  allocationSchema
} from "./validation";

const app = express();

app.use(cors());
app.use(express.json());

const PORT = 3003;

// Health Check

app.get("/health", (req, res) => {
  res.json({
    service: "allocation-service",
    status: "healthy"
  });
});

// Create Exam Centre

app.post("/centres", async (req, res) => {
  try {
    const parsed = centreSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        message: "Invalid centre details",
        errors: parsed.error.issues
      });
    }

    const [centre] = await db
      .insert(examCentres)
      .values(parsed.data)
      .returning();

    return res.status(201).json(centre);

  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: "Centre creation failed"
    });
  }
});

// Get Exam Centres

app.get("/centres", async (req, res) => {
  try {
    const centres = await db.select().from(examCentres);

    return res.json(centres);

  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: "Unable to fetch centres"
    });
  }
});

// Create Exam Shift

app.post("/shifts", async (req, res) => {
  try {
    const parsed = shiftSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        message: "Invalid shift details",
        errors: parsed.error.issues
      });
    }

    const [centre] = await db
      .select()
      .from(examCentres)
      .where(eq(examCentres.id, parsed.data.centreId));

    if (!centre) {
      return res.status(404).json({
        message: "Exam centre not found"
      });
    }

    if (
      parsed.data.groundFloorCapacity > 0 &&
      !centre.hasGroundFloor
    ) {
      return res.status(400).json({
        message: "Centre does not support ground floor seats"
      });
    }

    if (
      parsed.data.scribeCapacity > 0 &&
      !centre.supportsScribe
    ) {
      return res.status(400).json({
        message: "Centre does not support scribes"
      });
    }

    const [shift] = await db
      .insert(examShifts)
      .values(parsed.data)
      .onConflictDoNothing()
      .returning();

    if (!shift) {
      return res.status(409).json({
        message: "Exam shift already exists"
      });
    }

    return res.status(201).json(shift);

  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: "Shift creation failed"
    });
  }
});

// Get Exam Shifts

app.get("/shifts", async (req, res) => {
  try {
    const shifts = await db.select().from(examShifts);

    return res.json(shifts);

  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: "Unable to fetch shifts"
    });
  }
});

// Allocate Candidate

app.post("/allocations", async (req, res) => {
  try {
    const parsed = allocationSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        message: "Invalid allocation details",
        errors: parsed.error.issues
      });
    }

    const { candidateId } = parsed.data;

    const result = await db.transaction(async (tx) => {

      // Lock candidate to prevent duplicate allocation

      const [candidate] = await tx
        .select()
        .from(candidates)
        .where(eq(candidates.id, candidateId))
        .for("update");

      if (!candidate) {
        return {
          status: 404,
          body: { message: "Candidate not found" }
        };
      }

      // Check existing allocation

      const [existing] = await tx
        .select()
        .from(allocations)
        .where(eq(allocations.candidateId, candidateId));

      if (existing) {
        return {
          status: 200,
          body: {
            message: "Candidate already allocated",
            allocation: existing
          }
        };
      }

      // Check payment eligibility

      const [payment] = await tx
        .select()
        .from(payments)
        .where(eq(payments.candidateId, candidateId));

      if (
        !payment ||
        !["PAID", "WAIVED"].includes(payment.status)
      ) {
        return {
          status: 403,
          body: {
            message: "Candidate is not eligible for allocation"
          }
        };
      }

      // District preference order

      const preferences = [
        candidate.districtPreference1,
        candidate.districtPreference2,
        candidate.districtPreference3
      ];

      const availableCentres = await tx
        .select()
        .from(examCentres)
        .where(inArray(examCentres.districtId, preferences))
        .orderBy(asc(examCentres.id));

      for (const districtId of preferences) {

        const districtCentres = availableCentres.filter(
          (centre) => centre.districtId === districtId
        );

        for (const centre of districtCentres) {

          if (
            candidate.needsGroundFloor &&
            !centre.hasGroundFloor
          ) {
            continue;
          }

          if (
            candidate.needsScribe &&
            !centre.supportsScribe
          ) {
            continue;
          }

          const shifts = await tx
            .select()
            .from(examShifts)
            .where(eq(examShifts.centreId, centre.id))
            .orderBy(
              asc(examShifts.examDate),
              asc(examShifts.shiftNumber)
            );

          for (const shift of shifts) {

            // Lock shift to prevent overbooking

            const [lockedShift] = await tx
              .select()
              .from(examShifts)
              .where(eq(examShifts.id, shift.id))
              .for("update");

            if (!lockedShift) {
              continue;
            }

            const assigned = await tx
              .select({
                needsGroundFloor: candidates.needsGroundFloor,
                needsScribe: candidates.needsScribe
              })
              .from(allocations)
              .innerJoin(
                candidates,
                eq(allocations.candidateId, candidates.id)
              )
              .where(eq(allocations.shiftId, shift.id));

            // Total capacity check

            if (assigned.length >= lockedShift.capacity) {
              continue;
            }

            const groundFloorUsed = assigned.filter(
              (item) => item.needsGroundFloor
            ).length;

            const scribeUsed = assigned.filter(
              (item) => item.needsScribe
            ).length;

            // Accessibility capacity checks

            if (
              candidate.needsGroundFloor &&
              groundFloorUsed >= lockedShift.groundFloorCapacity
            ) {
              continue;
            }

            if (
              candidate.needsScribe &&
              scribeUsed >= lockedShift.scribeCapacity
            ) {
              continue;
            }

            // Create allocation

            const [allocation] = await tx
              .insert(allocations)
              .values({
                candidateId,
                shiftId: shift.id
              })
              .returning();
            // Create transactional outbox event

await tx.insert(outboxEvents).values({
  eventType: "CandidateAllocated",
  eventVersion: 1,
  aggregateId: allocation.id,
  payload: {
    candidateId: candidate.id,
    allocationId: allocation.id,
    centreId: centre.id,
    shiftId: lockedShift.id
  },
  status: "PENDING"
});

            return {
              status: 201,
              body: {
                message: "Candidate allocated successfully",
                allocation,
                centre,
                shift: lockedShift
              }
            };
          }
        }
      }

      return {
        status: 409,
        body: {
          message: "No suitable exam seat available"
        }
      };
    });

    return res.status(result.status).json(result.body);

  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: "Allocation failed"
    });
  }
});

// Get Allocations

app.get("/allocations", async (req, res) => {
  try {
    const result = await db
      .select()
      .from(allocations)
      .innerJoin(
        examShifts,
        eq(allocations.shiftId, examShifts.id)
      )
      .innerJoin(
        examCentres,
        eq(examShifts.centreId, examCentres.id)
      );

    return res.json(result);

  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: "Unable to fetch allocations"
    });
  }
});

// Start Service

app.listen(PORT, () => {
  console.log(`Allocation Service running on port ${PORT}`);
});