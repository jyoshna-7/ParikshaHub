
import { createHash } from "crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../shared/db";
import { answerSheets } from "../../shared/schema";
import {
  connectRabbitMQ,
  QUEUES
} from "../../shared/rabbitmq";
import { downloadFile } from "../../shared/s3";

const eventSchema = z.object({
  eventId: z.string().uuid(),
  eventType: z.literal("AnswerSheetUploaded"),
  eventVersion: z.literal(1),
  correlationId: z.string().uuid(),
  payload: z.object({
    sheetId: z.string().uuid(),
    batchId: z.string().uuid(),
    candidateId: z.string().uuid(),
    shiftId: z.string().uuid()
  })
});

const answerSchema = z.object({
  candidateId: z.string().uuid(),
  shiftId: z.string().uuid(),
  answers: z.array(
    z.enum(["A", "B", "C", "D"]).nullable()
  ).length(150)
});

type ScanEvent = z.infer<typeof eventSchema>;

async function processSheet(event: ScanEvent) {
  await db.transaction(async tx => {
    const [sheet] = await tx.select()
      .from(answerSheets)
      .where(eq(answerSheets.id, event.payload.sheetId))
      .for("update");

    if (!sheet) {
      throw new Error("Sheet not found");
    }

    if (
      sheet.candidateId !== event.payload.candidateId ||
      sheet.shiftId !== event.payload.shiftId ||
      sheet.batchId !== event.payload.batchId
    ) {
      throw new Error("Event metadata mismatch");
    }

    if ([
      "PROCESSED",
      "REVIEW_REQUIRED",
      "FAILED"
    ].includes(sheet.status)) {
      return;
    }

    const buffer = await downloadFile(sheet.objectKey);

    const checksum = createHash("sha256")
      .update(buffer)
      .digest("hex");

    let extracted: z.infer<typeof answerSchema>;

    try {
      if (checksum !== sheet.checksum) {
        throw new Error("Checksum mismatch");
      }

      extracted = answerSchema.parse(
        JSON.parse(buffer.toString("utf8"))
      );

      if (
        extracted.candidateId !== sheet.candidateId ||
        extracted.shiftId !== sheet.shiftId
      ) {
        throw new Error("Sheet identity mismatch");
      }
    } catch (error) {
      await tx.update(answerSheets)
        .set({
          status: "REVIEW_REQUIRED",
          errorMessage: String(error).slice(0, 1000),
          processedAt: new Date()
        })
        .where(eq(answerSheets.id, sheet.id));

      return;
    }

    await tx.update(answerSheets)
      .set({
        answers: extracted.answers,
        status: "PROCESSED",
        processedAt: new Date(),
        errorMessage: null
      })
      .where(eq(answerSheets.id, sheet.id));

    console.log("Sheet processed:", sheet.id);
  });
}

async function start() {
  const { connection, channel } =
    await connectRabbitMQ();

  connection.on("error", console.error);
  channel.on("error", console.error);
  connection.on("close", () => process.exit(1));
  channel.on("close", () => process.exit(1));

  await channel.prefetch(1);

  await channel.consume(
    QUEUES.SCAN_PROCESS,
    async msg => {
      if (!msg) return;

      let event: ScanEvent;

      try {
        event = eventSchema.parse(
          JSON.parse(msg.content.toString())
        );
      } catch {
        channel.nack(msg, false, false);
        return;
      }

      try {
        await processSheet(event);
        channel.ack(msg);
      } catch (error) {
        const attempts = Number(
          msg.properties.headers?.["x-attempts"] || 0
        ) + 1;

        const failed = attempts >= 5;

        try {
          await db.update(answerSheets)
            .set({
              status: failed ? "FAILED" : "UPLOADED",
              attempts,
              errorMessage: String(error).slice(0, 1000)
            })
            .where(and(
              eq(answerSheets.id, event.payload.sheetId),
              eq(answerSheets.status, "UPLOADED")
            ));

          channel.sendToQueue(
            failed ? QUEUES.SCAN_DLQ : QUEUES.SCAN_RETRY,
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
        } catch {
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

  console.log("Scan Worker running");
}

start().catch(error => {
  console.error(error);
  process.exit(1);
});
