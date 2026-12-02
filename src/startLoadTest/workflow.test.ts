import { randomUUID } from "node:crypto";
import { WorkflowFailedError } from "@temporalio/client";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import type { StartLoadTestTask } from "../schemas";
import { createDefaults, createRun, runWithWorker, withOccupiedRunnerWorkflowIds } from "../testWorker";
import { startLoadTest } from "./workflow";

describe("startLoadTest", () => {
  let env: TestWorkflowEnvironment;

  beforeEach(async () => {
    env = await TestWorkflowEnvironment.createTimeSkipping();
  });

  afterEach(async () => {
    await env?.teardown();
  });

  function createTask(runs: StartLoadTestTask["payload"]["runs"]): StartLoadTestTask {
    const id = randomUUID();
    return { id, name: "startLoadTest", payload: { defaults: createDefaults(), externalId: id, runs } };
  }

  it("runs every profile and returns the totals for each", async () => {
    const task = createTask([
      createRun("checkout", { holdForMinutes: 1, overMinutes: 0, to: 2 }, { durationMs: 30_000, status: "passed" }),
      createRun("search", { holdForMinutes: 2, overMinutes: 0, to: 1 }, { durationMs: 60_000, status: "failed" }),
    ]);

    const result = await runWithWorker(env, (taskQueue) =>
      env.client.workflow.execute(startLoadTest, { args: [task], taskQueue, workflowId: task.id }),
    );

    expect(result).toEqual({
      runs: [
        { byStatus: { passed: 4 }, externalId: "checkout", runnersReplaced: 0, started: 4, status: "completed" },
        { byStatus: { failed: 2 }, externalId: "search", runnersReplaced: 0, started: 2, status: "completed" },
      ],
    });
  });

  it("fails without starting a profile when the ramp target is not a positive integer", async () => {
    const task = createTask([
      createRun("checkout", { holdForMinutes: 1, overMinutes: 0, to: 0 }, { durationMs: 30_000, status: "passed" }),
    ]);

    const { error, profileDescription } = await runWithWorker(env, async (taskQueue) => {
      const failure = await env.client.workflow
        .execute(startLoadTest, { args: [task], taskQueue, workflowId: task.id })
        .catch((caught: unknown) => caught);
      const description = await env.client.workflow
        .getHandle(`startLoadTestProfile-${task.id}-checkout`)
        .describe()
        .catch(() => undefined);
      return { error: failure, profileDescription: description };
    });

    expect(error).toBeInstanceOf(WorkflowFailedError);
    expect(String((error as WorkflowFailedError).cause?.cause)).toMatch(/Invalid startLoadTest task/);
    expect(profileDescription).toBeUndefined();
  });

  it("reports a run whose profile failed and still returns the totals of the other runs", async () => {
    const task = createTask([
      createRun("checkout", { holdForMinutes: 1, overMinutes: 0, to: 1 }, { durationMs: 30_000, status: "passed" }),
      createRun("search", { holdForMinutes: 1, overMinutes: 0, to: 1 }, { durationMs: 30_000, status: "passed" }),
    ]);

    const result = await runWithWorker(env, (taskQueue) =>
      withOccupiedRunnerWorkflowIds(env, { runnerSlotId: `${task.id}-checkout-0`, taskQueue }, () =>
        env.client.workflow.execute(startLoadTest, { args: [task], taskQueue, workflowId: task.id }),
      ),
    );

    expect(result.runs).toEqual([
      {
        externalId: "checkout",
        reason: expect.stringMatching(/Runner 0 of run checkout could not be kept running/),
        status: "failed",
      },
      { byStatus: { passed: 2 }, externalId: "search", runnersReplaced: 0, started: 2, status: "completed" },
    ]);
  });

  it("cancels its profiles and runners when it is cancelled", async () => {
    const task = createTask([
      createRun("checkout", { holdForMinutes: 30, overMinutes: 0, to: 2 }, { durationMs: 60_000, status: "passed" }),
    ]);

    const statuses = await runWithWorker(env, async (taskQueue) => {
      const handle = await env.client.workflow.start(startLoadTest, {
        args: [task],
        taskQueue,
        workflowId: task.id,
      });
      await env.sleep("90 seconds");
      await handle.cancel();
      await handle.result().catch(() => undefined);

      const describeStatus = async (workflowId: string) =>
        (await env.client.workflow.getHandle(workflowId).describe()).status.name;
      return Promise.all([
        describeStatus(task.id),
        describeStatus(`startLoadTestProfile-${task.id}-checkout`),
        describeStatus(`startLoadTestRunner-${task.id}-checkout-0-0`),
        describeStatus(`startLoadTestRunner-${task.id}-checkout-1-0`),
      ]);
    });

    expect(statuses).toEqual(["CANCELLED", "CANCELLED", "CANCELLED", "CANCELLED"]);
  });
});
