import { NativeConnection, Worker } from "@temporalio/worker";
import * as activities from "./activities";
import { TASK_QUEUE } from "./shared";

async function run() {
  const connection = await NativeConnection.connect({
    address: process.env.TEMPORAL_ADDRESS ?? "localhost:7233",
  });
  const worker = await Worker.create({
    activities,
    connection,
    taskQueue: TASK_QUEUE,
    workflowsPath: require.resolve("./localWorkflows"),
  });
  await worker.run();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
