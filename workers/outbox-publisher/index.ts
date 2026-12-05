import { and, eq, lte, asc } from "drizzle-orm";
import { db, pool } from "../../shared/db";
import { outboxEvents } from "../../shared/schema";
import {
  connectRabbitMQ,
  QUEUES
} from "../../shared/rabbitmq";

const POLL_INTERVAL = 1000;
const MAX_ATTEMPTS = 5;
const BASE_RETRY_DELAY = 2000;

let stopping = false;

function sleep(ms: number) {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

type RabbitChannel = Awaited<
  ReturnType<typeof connectRabbitMQ>
>["channel"];

async function publishNextEvent(channel: RabbitChannel) {
  return db.transaction(async (tx) => {
    const [event] = await tx
      .select()
      .from(outboxEvents)
      .where(
        and(
          eq(outboxEvents.status, "PENDING"),
          lte(outboxEvents.nextAttemptAt, new Date())
        )
      )
      .orderBy(asc(outboxEvents.createdAt))
      .limit(1)
      .for("update", { skipLocked: true });

    if (!event) {
      return false;
    }

    const message = {
      eventId: event.id,
      eventType: event.eventType,
      eventVersion: event.eventVersion,
      aggregateId: event.aggregateId,
      correlationId: event.correlationId,
      occurredAt: event.createdAt.toISOString(),
      payload: event.payload
    };

    try {
      const targetQueue =
  event.eventType === "CandidateAllocated"
    ? QUEUES.ADMIT_CARD_GENERATE
    : event.eventType === "AnswerSheetUploaded"
      ? QUEUES.SCAN_PROCESS
      : null;

if (!targetQueue) {
  throw new Error(
    `Unsupported event type: ${event.eventType}`
  );
}

      await new Promise<void>((resolve, reject) => {
        let returned = false;

        const onReturn = (msg: any) => {
          if (msg.properties.messageId === event.id) {
            returned = true;
          }
        };

        channel.on("return", onReturn);

        try {
          channel.sendToQueue(
            targetQueue,
            Buffer.from(JSON.stringify(message)),
            {
              persistent: true,
              mandatory: true,
              contentType: "application/json",
              messageId: event.id,
              correlationId: event.correlationId,
              type: event.eventType,
              priority: 0
            },
            (error) => {
              channel.removeListener("return", onReturn);

              if (error) {
                reject(error);
              } else if (returned) {
                reject(new Error("Message was unroutable"));
              } else {
                resolve();
              }
            }
          );
        } catch (error) {
          channel.removeListener("return", onReturn);
          reject(error);
        }
      });

    } catch (error) {
      const attempts = event.attempts + 1;

      const errorMessage =
        error instanceof Error
          ? error.message
          : String(error);

      const retryDelay =
        BASE_RETRY_DELAY * Math.pow(2, attempts - 1);

      await tx
        .update(outboxEvents)
        .set({
          status:
            attempts >= MAX_ATTEMPTS
              ? "FAILED"
              : "PENDING",
          attempts,
          lastError: errorMessage.slice(0, 1000),
          nextAttemptAt: new Date(
            Date.now() + retryDelay
          )
        })
        .where(eq(outboxEvents.id, event.id));

      console.error("Event publishing failed", {
        eventId: event.id,
        attempts,
        correlationId: event.correlationId,
        error: errorMessage
      });

      return true;
    }

    await tx
      .update(outboxEvents)
      .set({
        status: "PUBLISHED",
        publishedAt: new Date(),
        lastError: null
      })
      .where(eq(outboxEvents.id, event.id));

    console.log("Event published successfully", {
      eventId: event.id,
      eventType: event.eventType,
      correlationId: event.correlationId
    });

    return true;
  });
}

async function startPublisher() {
  console.log("Outbox Publisher starting...");

  while (!stopping) {
    let rabbit: Awaited<
      ReturnType<typeof connectRabbitMQ>
    > | undefined;

    let disconnected = false;

    try {
      rabbit = await connectRabbitMQ();

      rabbit.connection.on("error", (error) => {
        disconnected = true;
        console.error("RabbitMQ connection error:", error.message);
      });

      rabbit.connection.on("close", () => {
        disconnected = true;
      });

      rabbit.channel.on("error", (error) => {
        disconnected = true;
        console.error("RabbitMQ channel error:", error.message);
      });

      rabbit.channel.on("close", () => {
        disconnected = true;
      });

      console.log("Outbox Publisher running");

      while (!stopping && !disconnected) {
        const processed = await publishNextEvent(
          rabbit.channel
        );

        if (!processed) {
          await sleep(POLL_INTERVAL);
        }
      }

    } catch (error) {
      console.error("Publisher error:", error);

    } finally {
      if (rabbit) {
        await rabbit.channel.close().catch(() => {});
        await rabbit.connection.close().catch(() => {});
      }
    }

    if (!stopping) {
      console.log("Reconnecting in 5 seconds...");
      await sleep(5000);
    }
  }

  await pool.end();
  console.log("Outbox Publisher stopped");
}

function shutdown() {
  console.log("Shutdown requested...");
  stopping = true;
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

startPublisher().catch(async (error) => {
  console.error("Fatal publisher error:", error);
  await pool.end();
  process.exitCode = 1;
});