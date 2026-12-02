import { randomUUID } from "node:crypto";
import type { TestWorkflowEnvironment } from "@temporalio/testing";
import { Worker } from "@temporalio/worker";
import * as activities from "./activities";
import type { LoadTestDefaults, LoadTestRun, Ramp } from "./schemas";

export async function runWithWorker<T>(
  env: TestWorkflowEnvironment,
  useWorker: (taskQueue: string) => Promise<T>,
): Promise<T> {
  const taskQueue = `test-${randomUUID()}`;
  const worker = await Worker.create({
    activities,
    connection: env.nativeConnection,
    taskQueue,
    workflowsPath: require.resolve("./localWorkflows"),
  });
  return worker.runUntil(useWorker(taskQueue));
}

export function createDefaults(): LoadTestDefaults {
  return {
    env: { BASE_URL: "https://staging.example.test" },
    sourceCode: { bucketName: "source", bucketPrefix: "team-1/repo/", globalsPrefix: "team-1/globals", kind: "gcs" },
    statusToken: "status-token",
    statusUrl: "https://status.example.test",
    tags: { loadTest: "load-test-1" },
    teamId: "team-1",
  };
}

export function createRun(
  externalId: string,
  ramp: Ramp,
  fake: { durationMs: number; status: string },
): LoadTestRun {
  return {
    externalId,
    externalWorkflowId: `workflow-${externalId}`,
    meta: { fakeDurationMs: String(fake.durationMs), fakeStatus: fake.status },
    platform: "web",
    ramp,
    runDataPathPrefix: `team-1/run-data/${externalId}`,
    runner: "node24WithPlaywright",
    sourceCode: { commitHash: "0000000", kind: "gcs", relativePath: `flows/${externalId}.js` },
  };
}

export async function withOccupiedRunnerWorkflowIds<T>(
  env: TestWorkflowEnvironment,
  occupied: { runnerSlotId: string; taskQueue: string },
  useOccupiedIds: () => Promise<T>,
): Promise<T> {
  const replacements = [0, 1, 2, 3, 4, 5];
  await Promise.all(
    replacements.map((replacement) =>
      env.client.workflow.start("startRun", {
        args: [{ payload: { meta: { fakeDurationMs: String(24 * 60 * 60_000) } } }],
        taskQueue: occupied.taskQueue,
        workflowId: `startLoadTestRunner-${occupied.runnerSlotId}-${replacement}`,
      }),
    ),
  );
  return useOccupiedIds();
}
