import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Client, Connection } from "@temporalio/client";
import { TASK_QUEUE } from "./shared";
import type { startLoadTest } from "./startLoadTest/workflow";

async function run() {
  const [payloadPath = "examples/load-test.json"] = process.argv.slice(2);
  const payload = JSON.parse(readFileSync(payloadPath, "utf8"));
  const id = `${payload.externalId}-${randomUUID()}`;
  const connection = await Connection.connect({
    address: process.env.TEMPORAL_ADDRESS ?? "localhost:7233",
  });
  const client = new Client({ connection });

  const result = await client.workflow.execute<typeof startLoadTest>("startLoadTest", {
    args: [{ id, name: "startLoadTest", payload }],
    taskQueue: TASK_QUEUE,
    workflowId: `startLoadTest-${id}`,
  });

  console.log(JSON.stringify(result, undefined, 2));
  await connection.close();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
