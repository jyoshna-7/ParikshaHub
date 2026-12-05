import dotenv from "dotenv";
import fs from "node:fs";
import net from "node:net";
import {
  spawn,
  spawnSync,
  ChildProcess
} from "node:child_process";

const children: ChildProcess[] = [];

const sleep = (ms: number) =>
  new Promise(resolve => setTimeout(resolve, ms));

function command(cmd: string, args: string[]) {
  const result = spawnSync(cmd, args, {
    stdio: "inherit",
    shell: process.platform === "win32"
  });

  if (result.status !== 0) {
    throw new Error(`Command failed: ${cmd}`);
  }
}

function setupConfig() {
  if (!fs.existsSync(".env")) {
    fs.copyFileSync(".env.example", ".env");
    console.log("Created local .env file");
  }

  dotenv.config();

  fs.mkdirSync("config", { recursive: true });

  if (!fs.existsSync("config/s3.json")) {
    fs.writeFileSync(
      "config/s3.json",
      JSON.stringify({
        identities: [
          {
            name: "parikshahub",
            credentials: [
              {
                accessKey: process.env.S3_ACCESS_KEY,
                secretKey: process.env.S3_SECRET_KEY
              }
            ],
            actions: [
              "Admin",
              "Read",
              "Write",
              "List",
              "Tagging"
            ]
          }
        ]
      }, null, 2)
    );

    console.log("Created S3 configuration");
  }
}

async function waitForPort(port: number) {
  for (let i = 0; i < 120; i++) {
    const ready = await new Promise<boolean>(resolve => {
      const socket = net.createConnection({
        host: "127.0.0.1",
        port
      });

      socket.setTimeout(1000);

      socket.once("connect", () => {
        socket.destroy();
        resolve(true);
      });

      socket.once("error", () => {
        socket.destroy();
        resolve(false);
      });

      socket.once("timeout", () => {
        socket.destroy();
        resolve(false);
      });
    });

    if (ready) return;

    await sleep(1000);
  }

  throw new Error(`Port ${port} is not ready`);
}

function start(
  name: string,
  file: string,
  args: string[] = []
) {
  const child = spawn(
    process.execPath,
    ["--import", "tsx", file, ...args],
    {
      stdio: "inherit",
      env: process.env
    }
  );

  children.push(child);

  child.on("error", error => {
    console.error(`${name} failed:`, error);
    shutdown(1);
  });

  child.on("exit", code => {
    if (!stopping) {
      console.error(`${name} exited: ${code}`);
      shutdown(1);
    }
  });

  console.log(`Started: ${name}`);
}

let stopping = false;

function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;

  console.log("\nStopping application processes...");

  for (const child of children) {
    if (child.exitCode === null) {
      child.kill();
    }
  }

  process.exit(code);
}

async function run() {
  setupConfig();

  console.log("\nStarting Docker infrastructure...");

  command("docker", ["compose", "up", "-d"]);

  for (const port of [5432, 6379, 5672, 9000]) {
    await waitForPort(port);
  }

  console.log("Infrastructure ready");

  console.log("\nApplying database migrations...");

  command("npx", ["drizzle-kit", "migrate"]);

  if (!fs.existsSync("frontend/node_modules")) {
    command("npm", ["--prefix", "frontend", "ci"]);
  }

  const services = [
    ["Candidate Service", "candidate-service", 3001],
    ["Payment Service", "payment-service", 3002],
    ["Allocation Service", "allocation-service", 3003],
    ["Admit Card Service", "admit-card-service", 3004],
    ["Scan Service", "scan-service", 3005],
    ["Scoring Service", "scoring-service", 3006]
  ] as const;

  for (const [name, folder, port] of services) {
    start(name, `services/${folder}/index.ts`);
    await waitForPort(port);
  }

  start(
    "Outbox Publisher",
    "workers/outbox-publisher/index.ts"
  );

    if (!process.argv.includes("--scenario-mode")) {
    start(
      "Admit Card Worker",
      "workers/admit-card-worker/index.ts"
    );
  } else {
    console.log("Scenario mode: Admit Card Worker managed by scenario runner");
  }

  start(
    "Scan Worker",
    "workers/scan-worker/index.ts"
  );
    start(
    "API Gateway",
    "gateway/index.ts"
  );

  await waitForPort(8080);

  process.env.VITE_API_BASE_URL =
    "http://127.0.0.1:8080";

  start(
    "React Frontend",
    "frontend/node_modules/vite/bin/vite.js",
    ["frontend", "--host", "127.0.0.1", "--port", "5173", "--strictPort"]
  );

  await waitForPort(5173);

  console.log("\n================================");
  console.log("PARIKSHAHUB PLATFORM STARTED");
  console.log("================================");
  console.log("Frontend: http://localhost:5173");
  console.log("API Gateway: http://127.0.0.1:8080");
  console.log("RabbitMQ: http://localhost:15672");
  console.log("Press Ctrl+C to stop application");
}

process.on("SIGINT", () => shutdown());
process.on("SIGTERM", () => shutdown());

run().catch(error => {
  console.error("Startup failed:", error);
  shutdown(1);
});