import { spawnSync } from "node:child_process";
import { pool } from "../shared/db";

const scenarios = [
  {
    name: "Scenario 1 - Payment reliability",
    file: "scenarios/scenario-1.ts"
  },
  {
    name: "Scenario 2 - Allocation",
    file: "scenarios/scenario-2.ts"
  },
  {
    name: "Scenario 4 - Worker crash recovery",
    file: "scenarios/scenario-4.ts"
  },
  {
    name: "Scenario 7 - Resumable scan uploads",
    file: "simulators/scanning-hub/index.ts"
  },
  {
    name: "Scenario 10 - Revised answer key",
    file: "scenarios/scenario-10.ts"
  }
];

async function waitForScans() {
  for (let i = 0; i < 120; i++) {
    const result = await pool.query(`
      SELECT COUNT(*)::int AS pending
      FROM answer_sheets
      WHERE status IN ('UPLOADED', 'PROCESSING')
    `);

    if (result.rows[0].pending === 0) {
      return;
    }

    await new Promise(resolve =>
      setTimeout(resolve, 1000)
    );
  }

  throw new Error("Scan processing timeout");
}

async function run() {
  const results: {
    scenario: string;
    status: string;
  }[] = [];

  const startedAt = Date.now();

  for (const scenario of scenarios) {
    console.log("\n================================");
    console.log(scenario.name);
    console.log("================================\n");

    try {
      if (scenario.file === "scenarios/scenario-10.ts") {
        await waitForScans();
      }

      const result = spawnSync(
        process.execPath,
        ["--import", "tsx", scenario.file],
        {
          stdio: "inherit",
          env: process.env,
          timeout: 300000
        }
      );

      const passed = result.status === 0;

      results.push({
        scenario: scenario.name,
        status: passed ? "PASS" : "FAIL"
      });

      if (!passed) {
        console.error(
          result.error || "Scenario failed"
        );
      }

    } catch (error) {
      console.error(error);

      results.push({
        scenario: scenario.name,
        status: "FAIL"
      });
    }
  }

  const passed = results.filter(
    result => result.status === "PASS"
  ).length;

  console.log("\n===== FINAL SCENARIO REPORT =====");

  console.table(results);

  console.log(`Total scenarios: ${results.length}`);
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${results.length - passed}`);

  console.log(
    `Duration: ${((Date.now() - startedAt) / 1000).toFixed(2)} seconds`
  );

  if (passed !== results.length) {
    process.exitCode = 1;
  }
}

run()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());