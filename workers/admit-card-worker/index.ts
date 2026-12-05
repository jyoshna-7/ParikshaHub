
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, pool } from "../../shared/db";
import {
  candidates,
  allocations,
  examCentres,
  examShifts,
  admitCards
} from "../../shared/schema";
import {
  connectRabbitMQ,
  QUEUES
} from "../../shared/rabbitmq";
import {
  ensureBucket,
  uploadFile,
  downloadFile
} from "../../shared/s3";

const MAX_ATTEMPTS = 5;

const PUBLIC_URL =
  process.env.PUBLIC_ADMIT_CARD_URL ||
  "http://localhost:3004";

const eventSchema = z.object({
  eventId: z.string().uuid(),
  eventType: z.literal("CandidateAllocated"),
  eventVersion: z.literal(1),
  correlationId: z.string().uuid(),
  payload: z.object({
    candidateId: z.string().uuid(),
    allocationId: z.string().uuid(),
    centreId: z.string().uuid(),
    shiftId: z.string().uuid()
  })
});

type AllocationEvent = z.infer<typeof eventSchema>;

async function generatePDF(data: {
  name: string;
  candidateId: string;
  centreName: string;
  address: string;
  examDate: string;
  shiftNumber: number;
  verificationToken: string;
  photoKey: string | null;
}): Promise<Buffer> {

  const verificationURL =
    `${PUBLIC_URL}/verify/${data.verificationToken}`;

  const qrImage = await QRCode.toBuffer(
    verificationURL,
    { width: 150 }
  );

  const photo = data.photoKey
    ? await downloadFile(data.photoKey)
    : null;

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margin: 50
    });

    const chunks: Buffer[] = [];

    doc.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
    });

    doc.on("end", () => {
      resolve(Buffer.concat(chunks));
    });

    doc.on("error", reject);

    doc.fontSize(22)
      .text("PARIKSHAHUB", { align: "center" });

    doc.moveDown(0.5);

    doc.fontSize(14)
      .text("Saptagiri State Recruitment Board", {
        align: "center"
      });

    doc.moveDown();

    doc.fontSize(18)
      .text("EXAM ADMIT CARD", {
        align: "center"
      });

    doc.moveDown(2);

    if (photo) {
      doc.image(photo, {
        fit: [100, 120],
        align: "center"
      });
      doc.moveDown();
    } else {
      doc.fontSize(10)
        .text("Candidate photo not provided");
      doc.moveDown();
    }

    doc.fontSize(12);

    doc.text(`Candidate Name: ${data.name}`);
    doc.moveDown(0.5);

    doc.text(`Candidate ID: ${data.candidateId}`);
    doc.moveDown(0.5);

    doc.text(`Exam Centre: ${data.centreName}`);
    doc.moveDown(0.5);

    doc.text(`Address: ${data.address}`);
    doc.moveDown(0.5);

    doc.text(`Exam Date: ${data.examDate}`);
    doc.moveDown(0.5);

    doc.text(`Shift: ${data.shiftNumber}`);
    doc.moveDown(2);

    doc.fontSize(14).text("Instructions");

    doc.moveDown(0.5);

    doc.fontSize(11);
    doc.text("1. Carry this admit card to the examination centre.");
    doc.text("2. Carry a valid government-issued identity card.");
    doc.text("3. Report before the examination begins.");
    doc.text("4. Electronic devices are not permitted.");

    doc.moveDown(2);

    doc.image(qrImage, {
      fit: [120, 120],
      align: "center"
    });

    doc.moveDown();

    doc.fontSize(10)
      .text("Scan QR code to verify this admit card.", {
        align: "center"
      });

    doc.end();
  });
}

async function processEvent(event: AllocationEvent) {
  const { candidateId, allocationId } = event.payload;

  // Create one persistent card record per candidate/version.
  await db.insert(admitCards)
    .values({
      candidateId,
      allocationId,
      version: 1,
      status: "PENDING"
    })
    .onConflictDoNothing({
      target: [
        admitCards.candidateId,
        admitCards.version
      ]
    });

  await db.transaction(async (tx) => {
    const [card] = await tx
      .select()
      .from(admitCards)
      .where(
        and(
          eq(admitCards.candidateId, candidateId),
          eq(admitCards.version, 1)
        )
      )
      .for("update");

    if (!card) {
      throw new Error("Admit card record not found");
    }

    if (card.allocationId !== allocationId) {
      throw new Error("Allocation mismatch");
    }

    if (
      card.status === "GENERATED" ||
      card.status === "INVALIDATED"
    ) {
      console.log("Duplicate event skipped:", event.eventId);
      return;
    }

    const [data] = await tx
      .select({
        name: candidates.name,
        photoKey: candidates.photoKey,
        centreName: examCentres.name,
        address: examCentres.address,
        examDate: examShifts.examDate,
        shiftNumber: examShifts.shiftNumber
      })
      .from(allocations)
      .innerJoin(
        candidates,
        eq(allocations.candidateId, candidates.id)
      )
      .innerJoin(
        examShifts,
        eq(allocations.shiftId, examShifts.id)
      )
      .innerJoin(
        examCentres,
        eq(examShifts.centreId, examCentres.id)
      )
      .where(
        and(
          eq(allocations.id, allocationId),
          eq(allocations.candidateId, candidateId),
          eq(examShifts.id, event.payload.shiftId),
          eq(examCentres.id, event.payload.centreId)
        )
      );

    if (!data) {
      throw new Error("Candidate allocation details not found");
    }

    await tx.update(admitCards)
      .set({
        status: "PROCESSING",
        updatedAt: new Date()
      })
      .where(eq(admitCards.id, card.id));

    const pdf = await generatePDF({
      ...data,
      candidateId,
      verificationToken: card.verificationToken
    });

    // Same object key is reused after a crash.
    const objectKey =
      `cards/${candidateId}/v${card.version}.pdf`;

    await uploadFile(
        objectKey,
        pdf,
        "application/pdf"
    );

// Controlled crash for Scenario 4 testing only.
if (
  process.env.SCENARIO4_CRASH_CANDIDATE === candidateId
) {
  console.log(
    "SCENARIO 4: Simulating worker crash after PDF upload"
  );

  process.exit(99);
}

    await tx.update(admitCards)
      .set({
        status: "GENERATED",
        objectKey,
        generatedAt: new Date(),
        updatedAt: new Date(),
        errorMessage: null
      })
      .where(eq(admitCards.id, card.id));

    console.log("Admit card generated", {
      candidateId,
      objectKey,
      correlationId: event.correlationId
    });
  });
}

async function startWorker() {
  await ensureBucket();

  const { connection, channel } =
    await connectRabbitMQ();

  connection.on("error", console.error);
  channel.on("error", console.error);

  connection.on("close", () => {
    process.exit(1);
  });

  channel.on("close", () => {
    process.exit(1);
  });

  await channel.prefetch(1);

  console.log("Admit Card Worker running");

  await channel.consume(
    QUEUES.ADMIT_CARD_GENERATE,
    async (msg) => {
      if (!msg) return;

      let event: AllocationEvent;

      try {
        event = eventSchema.parse(
          JSON.parse(msg.content.toString())
        );
      } catch (error) {
        console.error("Invalid event:", error);
        channel.nack(msg, false, false);
        return;
      }

      try {
        await processEvent(event);

        // Acknowledge only after database commit.
        channel.ack(msg);

      } catch (error) {
        const attempts =
          Number(msg.properties.headers?.["x-attempts"] || 0) + 1;

        const errorMessage =
          error instanceof Error
            ? error.message
            : String(error);

        console.error("Admit card generation failed", {
          candidateId: event.payload.candidateId,
          attempts,
          error: errorMessage
        });

        try {
          await db.update(admitCards)
            .set({
              status: attempts >= MAX_ATTEMPTS
                ? "FAILED"
                : "PENDING",
              attempts,
              errorMessage: errorMessage.slice(0, 1000),
              updatedAt: new Date()
            })
            .where(
              and(
                eq(
                  admitCards.candidateId,
                  event.payload.candidateId
                ),
                eq(admitCards.version, 1),
                eq(admitCards.status, "PENDING")
              )
            );

          const targetQueue =
            attempts >= MAX_ATTEMPTS
              ? QUEUES.ADMIT_CARD_DLQ
              : QUEUES.ADMIT_CARD_RETRY;

          channel.sendToQueue(
            targetQueue,
            msg.content,
            {
              persistent: true,
              contentType: "application/json",
              messageId: event.eventId,
              correlationId: event.correlationId,
              headers: {
                ...msg.properties.headers,
                "x-attempts": attempts
              }
            }
          );

          await channel.waitForConfirms();

          channel.ack(msg);

        } catch (retryError) {
          console.error("Retry publishing failed", retryError);

          // Keep the original message available.
          try {
            channel.nack(msg, false, true);
          } catch {
            process.exit(1);
          }
        }
      }
    },
    { noAck: false }
  );

  async function shutdown() {
    await connection.close().catch(() => {});
    await pool.end();
    process.exit(0);
  }

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

startWorker().catch(async (error) => {
  console.error("Worker startup failed:", error);
  await pool.end();
  process.exit(1);
});
