import { randomUUID } from "node:crypto";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { createDefaults, createRun, runWithWorker } from "../testWorker";
import { startLoadTestRunner } from "./workflow";
import type { StartLoadTestRunnerTask } from "./workflow";

const SUGGEST_CONTINUE_AS_NEW_AT_EVENTS = 30;
const MOST_RUNS_IN_ONE_EXECUTION = 5;
const RUN_FOR_MS = 10_000;

describe("startLoadTestRunner on a real Temporal server", () => {
  let env: TestWorkflowEnvironment;

  beforeAll(async () => {
    env = await TestWorkflowEnvironment.createLocal({
      server: {
        extraArgs: [
          "--dynamic-config-value",
          `limit.historyCount.suggestContinueAsNew=${SUGGEST_CONTINUE_AS_NEW_AT_EVENTS}`,
        ],
      },
    });
  }, 120_000);

  afterAll(async () => {
    await env?.teardown();
  });

  it("keeps its counts when the server suggests continuing as new", async () => {
    const createTask = (): StartLoadTestRunnerTask => ({
      id: randomUUID(),
      name: "startLoadTestRunner",
      payload: {
        byStatusBeforeContinueAsNew: undefined,
        defaults: createDefaults(),
        externalRunGroupId: "load-test-1",
        run: createRun("checkout", { holdForMinutes: 1, overMinutes: 0, to: 1 }, { durationMs: 100, status: "passed" }),
        replacement: 0,
        runGroupId: "load-test-1",
        runnerIndex: 0,
        stopAt: Date.now() + RUN_FOR_MS,
      },
    });

    const { finalRunId, firstRunId, result } = await runWithWorker(env, async (taskQueue) => {
      const task = createTask();
      const handle = await env.client.workflow.start(startLoadTestRunner, {
        args: [task],
        taskQueue,
        workflowId: task.id,
      });
      const workflowResult = await handle.result();
      const description = await env.client.workflow.getHandle(task.id).describe();
      return { finalRunId: description.runId, firstRunId: handle.firstExecutionRunId, result: workflowResult };
    });

    expect(finalRunId).not.toBe(firstRunId);
    expect(result.byStatus.passed).toBeGreaterThan(MOST_RUNS_IN_ONE_EXECUTION);
  }, 60_000);
});
