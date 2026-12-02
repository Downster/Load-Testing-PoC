import { randomUUID } from "node:crypto";
import { ApplicationFailure, WorkflowFailedError } from "@temporalio/client";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import type { Ramp } from "../schemas";
import { createDefaults, createRun, runWithWorker, withOccupiedRunnerWorkflowIds } from "../testWorker";
import { startLoadTestProfile } from "./workflow";
import type { StartLoadTestProfileTask } from "./workflow";

interface EventTime {
  nanos?: number | null;
  seconds?: unknown;
}

function toMs(time: EventTime | null | undefined): number {
  return Number(time?.seconds ?? 0) * 1000 + (time?.nanos ?? 0) / 1_000_000;
}

describe("startLoadTestProfile", () => {
  let env: TestWorkflowEnvironment;

  beforeEach(async () => {
    env = await TestWorkflowEnvironment.createTimeSkipping();
  });

  afterEach(async () => {
    await env?.teardown();
  });

  function createTask(ramp: Ramp): StartLoadTestProfileTask {
    return {
      id: randomUUID(),
      name: "startLoadTestProfile",
      payload: {
        defaults: createDefaults(),
        externalRunGroupId: "load-test-1",
        run: createRun("checkout", ramp, { durationMs: 30_000, status: "passed" }),
        runGroupId: "load-test-1",
      },
    };
  }

  it("spaces runner starts evenly over the ramp and keeps every runner going until the hold ends", async () => {
    const task = createTask({ holdForMinutes: 2, overMinutes: 1, to: 3 });

    const { result, runnerStartOffsetsMs } = await runWithWorker(env, async (taskQueue) => {
      const handle = await env.client.workflow.start(startLoadTestProfile, {
        args: [task],
        taskQueue,
        workflowId: task.id,
      });
      const workflowResult = await handle.result();
      const events = (await handle.fetchHistory()).events ?? [];
      const workflowStartedAtMs = toMs(events[0]?.eventTime);
      const offsets = events
        .filter((event) => event.startChildWorkflowExecutionInitiatedEventAttributes)
        .map((event) => toMs(event.eventTime) - workflowStartedAtMs);
      return { result: workflowResult, runnerStartOffsetsMs: offsets };
    });

    expect(runnerStartOffsetsMs).toHaveLength(3);
    expect(runnerStartOffsetsMs[0]).toBeLessThan(2_000);
    expect(Math.abs(runnerStartOffsetsMs[1] - 30_000)).toBeLessThan(2_000);
    expect(Math.abs(runnerStartOffsetsMs[2] - 60_000)).toBeLessThan(2_000);
    expect(result).toEqual({ byStatus: { passed: 15 }, externalId: "checkout", runnersReplaced: 0, started: 15 });
  });

  it("starts every runner immediately when there is no ramp", async () => {
    const task = createTask({ holdForMinutes: 1, overMinutes: 0, to: 4 });

    const result = await runWithWorker(env, (taskQueue) =>
      env.client.workflow.execute(startLoadTestProfile, { args: [task], taskQueue, workflowId: task.id }),
    );

    expect(result).toEqual({ byStatus: { passed: 8 }, externalId: "checkout", runnersReplaced: 0, started: 8 });
  });

  it("cancels its other runners and fails with an infrastructure error when a runner cannot be kept running", async () => {
    const task = createTask({ holdForMinutes: 30, overMinutes: 0, to: 2 });

    const { error, otherRunnerStatus } = await runWithWorker(env, (taskQueue) =>
      withOccupiedRunnerWorkflowIds(env, { runnerSlotId: `${task.id}-0`, taskQueue }, async () => {
        const failure = await env.client.workflow
          .execute(startLoadTestProfile, { args: [task], taskQueue, workflowId: task.id })
          .catch((caught: unknown) => caught);
        const otherRunner = await env.client.workflow.getHandle(`startLoadTestRunner-${task.id}-1-0`).describe();
        return { error: failure, otherRunnerStatus: otherRunner.status.name };
      }),
    );

    expect(error).toBeInstanceOf(WorkflowFailedError);
    const cause = (error as WorkflowFailedError).cause as ApplicationFailure;
    expect(cause.type).toBe("InfrastructureError");
    expect(cause.message).toMatch(/Runner 0 of run checkout could not be kept running after 5 replacements/);
    expect(otherRunnerStatus).toBe("CANCELLED");
  });
});
