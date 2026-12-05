
import express from "express";
import cors from "cors";
import { createHash } from "crypto";
import { and, eq, asc } from "drizzle-orm";
import { z } from "zod";

import { db } from "../../shared/db";
import {
  scanBatches,
  answerSheets,
  allocations,
  outboxEvents
} from "../../shared/schema";

import {
  ensureBucket,
  uploadFile
} from "../../shared/s3";

const app = express();

app.use(cors());
app.use(express.json({ limit: "10mb" }));

const PORT = Number(process.env.SCAN_PORT || 3005);

const batchSchema = z.object({
  hubId: z.string().min(1).max(100),
  externalBatchId: z.string().min(1).max(150),
  expectedSheets: z.number().int().positive().max(10000)
});

const sheetSchema = z.object({
  candidateId: z.string().uuid(),
  shiftId: z.string().uuid(),
  sheetNumber: z.number().int().positive(),
  content: z.string().min(1).max(5000000)
});

app.get("/health", (_req, res) => {
  res.json({
    service: "scan-service",
    status: "healthy"
  });
});

// Create or resume a batch.
app.post("/scan-batches", async (req, res) => {
  try {
    const parsed = batchSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        message: "Invalid batch details"
      });
      return;
    }

    const data = parsed.data;

    const [created] = await db
      .insert(scanBatches)
      .values(data)
      .onConflictDoNothing({
        target: [
          scanBatches.hubId,
          scanBatches.externalBatchId
        ]
      })
      .returning();

    const [batch] = created
      ? [created]
      : await db.select()
          .from(scanBatches)
          .where(and(
            eq(scanBatches.hubId, data.hubId),
            eq(
              scanBatches.externalBatchId,
              data.externalBatchId
            )
          ));

    if (!batch) {
      throw new Error("Batch not found");
    }

    if (batch.expectedSheets !== data.expectedSheets) {
      res.status(409).json({
        message: "Batch size mismatch"
      });
      return;
    }

    res.status(created ? 201 : 200).json({
      message: created
        ? "Batch created"
        : "Existing batch resumed",
      batch
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({
      message: "Batch creation failed"
    });
  }
});

// Batch progress and missing sheet numbers.
app.get("/scan-batches/:batchId", async (req, res) => {
  try {
    const parsed = z.string().uuid()
      .safeParse(req.params.batchId);

    if (!parsed.success) {
      res.status(400).json({
        message: "Invalid batch ID"
      });
      return;
    }

    const [batch] = await db.select()
      .from(scanBatches)
      .where(eq(scanBatches.id, parsed.data));

    if (!batch) {
      res.status(404).json({
        message: "Batch not found"
      });
      return;
    }

    const sheets = await db.select({
      sheetNumber: answerSheets.sheetNumber,
      status: answerSheets.status
    })
      .from(answerSheets)
      .where(eq(answerSheets.batchId, batch.id))
      .orderBy(asc(answerSheets.sheetNumber));

    const uploaded = new Set(
      sheets.map(sheet => sheet.sheetNumber)
    );

    const missingSheets: number[] = [];

    for (let i = 1; i <= batch.expectedSheets; i++) {
      if (!uploaded.has(i)) {
        missingSheets.push(i);
      }
    }

    res.json({
      batch,
      uploadedCount: sheets.length,
      missingSheets,
      sheets
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({
      message: "Unable to fetch batch progress"
    });
  }
});

// Upload one sheet atomically with its outbox event.
app.post(
  "/scan-batches/:batchId/sheets",
  async (req, res) => {
    try {
      const batchId = z.string().uuid()
        .safeParse(req.params.batchId);

      const parsed = sheetSchema.safeParse(req.body);

      if (!batchId.success || !parsed.success) {
        res.status(400).json({
          message: "Invalid sheet details"
        });
        return;
      }

      const data = parsed.data;

      const buffer = Buffer.from(
        data.content,
        "base64"
      );

      if (
        !buffer.length ||
        buffer.toString("base64") !== data.content
      ) {
        res.status(400).json({
          message: "Invalid base64 content"
        });
        return;
      }

      const checksum = createHash("sha256")
        .update(buffer)
        .digest("hex");

      const result = await db.transaction(
        async (tx) => {
          const [batch] = await tx.select()
            .from(scanBatches)
            .where(eq(scanBatches.id, batchId.data))
            .for("update");

          if (!batch) {
            return {
              status: 404,
              body: { message: "Batch not found" }
            };
          }

          if (data.sheetNumber > batch.expectedSheets) {
            return {
              status: 400,
              body: {
                message: "Sheet number exceeds batch size"
              }
            };
          }

          const [existing] = await tx.select()
            .from(answerSheets)
            .where(and(
              eq(answerSheets.batchId, batch.id),
              eq(
                answerSheets.sheetNumber,
                data.sheetNumber
              )
            ));

          if (existing) {
            const same =
              existing.checksum === checksum &&
              existing.candidateId === data.candidateId &&
              existing.shiftId === data.shiftId;

            return {
              status: same ? 200 : 409,
              body: {
                message: same
                  ? "Duplicate upload ignored"
                  : "Conflicting sheet upload",
                sheetId: existing.id
              }
            };
          }

          if (batch.status === "COMPLETED") {
            return {
              status: 409,
              body: {
                message: "Batch already completed"
              }
            };
          }

          const [allocation] = await tx.select()
            .from(allocations)
            .where(and(
              eq(
                allocations.candidateId,
                data.candidateId
              ),
              eq(allocations.shiftId, data.shiftId)
            ));

          if (!allocation) {
            return {
              status: 400,
              body: {
                message: "Candidate shift mismatch"
              }
            };
          }

          const objectKey =
            `scans/${batch.id}/${data.sheetNumber}/${checksum}.json`;

          await uploadFile(
            objectKey,
            buffer,
            "application/json"
          );

          const [sheet] = await tx
            .insert(answerSheets)
            .values({
              batchId: batch.id,
              candidateId: data.candidateId,
              shiftId: data.shiftId,
              sheetNumber: data.sheetNumber,
              objectKey,
              checksum,
              status: "UPLOADED"
            })
            .onConflictDoNothing()
            .returning();

          if (!sheet) {
            return {
              status: 409,
              body: {
                message: "Candidate sheet already exists"
              }
            };
          }

          await tx.insert(outboxEvents).values({
            eventType: "AnswerSheetUploaded",
            eventVersion: 1,
            aggregateId: sheet.id,
            payload: {
              sheetId: sheet.id,
              batchId: batch.id,
              candidateId: sheet.candidateId,
              shiftId: sheet.shiftId
            }
          });

          return {
            status: 201,
            body: {
              message: "Sheet uploaded successfully",
              sheetId: sheet.id
            }
          };
        }
      );

      res.status(result.status).json(result.body);

    } catch (error) {
      console.error(error);
      res.status(500).json({
        message: "Sheet upload failed"
      });
    }
  }
);

// Complete only when every expected sheet exists.
app.post(
  "/scan-batches/:batchId/complete",
  async (req, res) => {
    try {
      const parsed = z.string().uuid()
        .safeParse(req.params.batchId);

      if (!parsed.success) {
        res.status(400).json({
          message: "Invalid batch ID"
        });
        return;
      }

      const result = await db.transaction(
        async (tx) => {
          const [batch] = await tx.select()
            .from(scanBatches)
            .where(eq(scanBatches.id, parsed.data))
            .for("update");

          if (!batch) {
            return {
              status: 404,
              body: { message: "Batch not found" }
            };
          }

          if (batch.status === "COMPLETED") {
            return {
              status: 200,
              body: { message: "Batch already completed" }
            };
          }

          const sheets = await tx.select({
            id: answerSheets.id
          })
            .from(answerSheets)
            .where(eq(answerSheets.batchId, batch.id));

          if (sheets.length !== batch.expectedSheets) {
            return {
              status: 409,
              body: {
                message: "Batch upload incomplete",
                uploaded: sheets.length,
                expected: batch.expectedSheets
              }
            };
          }

          await tx.update(scanBatches)
            .set({
              status: "COMPLETED",
              completedAt: new Date()
            })
            .where(eq(scanBatches.id, batch.id));

          return {
            status: 200,
            body: { message: "Batch completed" }
          };
        }
      );

      res.status(result.status).json(result.body);

    } catch (error) {
      console.error(error);
      res.status(500).json({
        message: "Batch completion failed"
      });
    }
  }
);

async function start() {
  await ensureBucket();

  app.listen(PORT, () => {
    console.log(
      `Scan Service running on port ${PORT}`
    );
  });
}

start().catch(error => {
  console.error(error);
  process.exit(1);
});
