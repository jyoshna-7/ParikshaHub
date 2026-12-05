
import dotenv from "dotenv";
import amqp from "amqplib";

dotenv.config();

export const QUEUES = {
  ADMIT_CARD_GENERATE: "admit-card.generate",
  ADMIT_CARD_RETRY: "admit-card.retry",
  ADMIT_CARD_DLQ: "admit-card.dlq",

  SCAN_PROCESS: "scan.process",
  SCAN_RETRY: "scan.retry",
  SCAN_DLQ: "scan.dlq"
} as const;

export async function connectRabbitMQ() {
  const rabbitmqUrl = process.env.RABBITMQ_URL;

  if (!rabbitmqUrl) {
    throw new Error("RABBITMQ_URL is not configured");
  }

  const connection = await amqp.connect(rabbitmqUrl);

  const channel = await connection.createConfirmChannel();

  await channel.assertQueue(QUEUES.ADMIT_CARD_DLQ, {
    durable: true
  });

  await channel.assertQueue(QUEUES.ADMIT_CARD_GENERATE, {
    durable: true,
    arguments: {
      "x-max-priority": 10,
      "x-dead-letter-exchange": "",
      "x-dead-letter-routing-key": QUEUES.ADMIT_CARD_DLQ
    }
  });

  await channel.assertQueue(QUEUES.ADMIT_CARD_RETRY, {
    durable: true,
    arguments: {
      "x-message-ttl": 5000,
      "x-dead-letter-exchange": "",
      "x-dead-letter-routing-key": QUEUES.ADMIT_CARD_GENERATE
    }
  });

  await channel.assertQueue(QUEUES.SCAN_DLQ, {
  durable: true
});

await channel.assertQueue(QUEUES.SCAN_PROCESS, {
  durable: true,
  arguments: {
    "x-dead-letter-exchange": "",
    "x-dead-letter-routing-key": QUEUES.SCAN_DLQ
  }
});

await channel.assertQueue(QUEUES.SCAN_RETRY, {
  durable: true,
  arguments: {
    "x-message-ttl": 5000,
    "x-dead-letter-exchange": "",
    "x-dead-letter-routing-key": QUEUES.SCAN_PROCESS
  }
});


  await channel.prefetch(1);

  console.log("RabbitMQ connected and queues initialized");

  return { connection, channel };
}
