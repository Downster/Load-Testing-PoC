import { randomUUID } from "node:crypto";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { createDefaults, createRun, runWithWorker } from "../testWorker";
import { startLoadTestRunner } from "./workflow";
import type { StartLoadTestRunnerTask } from "./workflow";

const FIVE_MINUTES_MS = 5 * 60_000;

describe("startLoadTestRunner", () => {
  let env: TestWorkflowEnvironment;

  beforeEach(async () => {
    env = await TestWorkflowEnvironment.createTimeSkipping();
  });

  afterEach(async () => {
    await env?.teardown();
  });

  async function createTask(fake: { durationMs: number; status: string }): Promise<StartLoadTestRunnerTask> {
    return {
      id: randomUUID(),
      name: "startLoadTestRunner",
      payload: {
        byStatusBeforeContinueAsNew: undefined,
        defaults: createDefaults(),
        externalRunGroupId: "load-test-1",
        run: createRun("checkout", { holdForMinutes: 5, overMinutes: 0, to: 1 }, fake),
        replacement: 0,
        runGroupId: "load-test-1",
        runnerIndex: 0,
        stopAt: (await env.currentTimeMs()) + FIVE_MINUTES_MS,
      },
    };
  }

  it("starts a new run each time one finishes until the stop time", async () => {
    const task = await createTask({ durationMs: 60_000, status: "passed" });

    const result = await runWithWorker(env, (taskQueue) =>
      env.client.workflow.execute(startLoadTestRunner, { args: [task], taskQueue, workflowId: task.id }),
    );

    expect(result).toEqual({ byStatus: { passed: 5 } });
  });

  it("counts a run whose workflow throws as aborted", async () => {
    const task = await createTask({ durationMs: 240_000, status: "throw" });

    const result = await runWithWorker(env, (taskQueue) =>
      env.client.workflow.execute(startLoadTestRunner, { args: [task], taskQueue, workflowId: task.id }),
    );

    expect(result).toEqual({ byStatus: { aborted: 2 } });
  });

  it("counts a run that returns no status as aborted", async () => {
    const task = await createTask({ durationMs: 240_000, status: "none" });

    const result = await runWithWorker(env, (taskQueue) =>
      env.client.workflow.execute(startLoadTestRunner, { args: [task], taskQueue, workflowId: task.id }),
    );

    expect(result).toEqual({ byStatus: { aborted: 2 } });
  });

  it("counts a run that is cancelled from outside as aborted and carries on", async () => {
    const task = await createTask({ durationMs: 600_000, status: "passed" });

    const result = await runWithWorker(env, async (taskQueue) => {
      const handle = await env.client.workflow.start(startLoadTestRunner, {
        args: [task],
        taskQueue,
        workflowId: task.id,
      });
      await env.sleep("1 minute");
      const events = (await handle.fetchHistory()).events ?? [];
      const runWorkflowId = events
        .map((event) => event.startChildWorkflowExecutionInitiatedEventAttributes?.workflowId)
        .find((workflowId) => workflowId);
      await env.client.workflow.getHandle(String(runWorkflowId)).cancel();
      return handle.result();
    });

    expect(result).toEqual({ byStatus: { aborted: 1, passed: 1 } });
  });

  it("waits longer after each aborted run before starting the next", async () => {
    const task = await createTask({ durationMs: 1, status: "aborted" });

    const result = await runWithWorker(env, (taskQueue) =>
      env.client.workflow.execute(startLoadTestRunner, { args: [task], taskQueue, workflowId: task.id }),
    );

    expect(result.byStatus.aborted).toBeGreaterThanOrEqual(8);
    expect(result.byStatus.aborted).toBeLessThanOrEqual(12);
  });
});
