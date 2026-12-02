import { ApplicationFailure, CancellationScope, executeChild, ParentClosePolicy, sleep } from "@temporalio/workflow";
import type { LoadTestDefaults, LoadTestRun } from "../schemas";
import { startLoadTestRunner } from "../startLoadTestRunner/workflow";
import type { StartLoadTestRunnerTask } from "../startLoadTestRunner/workflow";
import { backoffMs, failureReason, INFRASTRUCTURE_ERROR, isCancellationOfThisWorkflow } from "../workflowErrors";
import { now } from "../workflowTime";

const MS_PER_MINUTE = 60_000;
const MAX_REPLACEMENTS_PER_RUNNER = 5;

export interface StartLoadTestProfileTask {
  id: string;
  name: "startLoadTestProfile";
  payload: {
    defaults: LoadTestDefaults;
    externalRunGroupId: string;
    run: LoadTestRun;
    runGroupId: string;
  };
}

export interface StartLoadTestProfileResult {
  byStatus: Record<string, number>;
  externalId: string;
  runnersReplaced: number;
  started: number;
}

interface RunnerSlot {
  index: number;
  startAt: number;
  stopAt: number;
}

interface RunnerSlotResult {
  byStatus: Record<string, number>;
  runnersReplaced: number;
}

export async function startLoadTestProfile(task: StartLoadTestProfileTask): Promise<StartLoadTestProfileResult> {
  const { externalId, ramp } = task.payload.run;
  const startedAt = now();
  const rampMs = ramp.overMinutes * MS_PER_MINUTE;
  const stopAt = startedAt + rampMs + ramp.holdForMinutes * MS_PER_MINUTE;

  const scope = new CancellationScope();
  let slots: Promise<RunnerSlotResult>[] = [];
  try {
    const results = await scope.run(() => {
      slots = Array.from({ length: ramp.to }, (_, index) =>
        keepRunnerAlive(task, { index, startAt: startedAt + runnerStartOffsetMs(index, ramp.to, rampMs), stopAt }),
      );
      return Promise.all(slots);
    });
    const byStatus = sumByStatus(results);
    return {
      byStatus,
      externalId,
      runnersReplaced: results.reduce((total, result) => total + result.runnersReplaced, 0),
      started: Object.values(byStatus).reduce((total, count) => total + count, 0),
    };
  } catch (error) {
    scope.cancel();
    await Promise.allSettled(slots);
    throw error;
  }
}

async function keepRunnerAlive(task: StartLoadTestProfileTask, slot: RunnerSlot): Promise<RunnerSlotResult> {
  const delayMs = slot.startAt - now();
  if (delayMs > 0) {
    await sleep(delayMs);
  }

  for (let replacement = 0; ; replacement++) {
    const runnerTask = buildRunnerTask(task, slot, replacement);
    try {
      const { byStatus } = await executeChild(startLoadTestRunner, {
        args: [runnerTask],
        parentClosePolicy: ParentClosePolicy.REQUEST_CANCEL,
        workflowId: `startLoadTestRunner-${runnerTask.id}`,
      });
      return { byStatus, runnersReplaced: replacement };
    } catch (error) {
      if (isCancellationOfThisWorkflow(error)) {
        throw error;
      }
      if (replacement === MAX_REPLACEMENTS_PER_RUNNER) {
        throw runnerCouldNotBeKeptRunning(task, slot, error);
      }
      await sleep(backoffMs(replacement + 1));
    }
  }
}

function runnerCouldNotBeKeptRunning(task: StartLoadTestProfileTask, slot: RunnerSlot, error: unknown) {
  return ApplicationFailure.nonRetryable(
    `Runner ${slot.index} of run ${task.payload.run.externalId} could not be kept running after ` +
      `${MAX_REPLACEMENTS_PER_RUNNER} replacements: ${failureReason(error)}`,
    INFRASTRUCTURE_ERROR,
  );
}

function buildRunnerTask(task: StartLoadTestProfileTask, slot: RunnerSlot, replacement: number): StartLoadTestRunnerTask {
  const { defaults, externalRunGroupId, run, runGroupId } = task.payload;
  return {
    id: `${task.id}-${slot.index}-${replacement}`,
    name: "startLoadTestRunner",
    payload: {
      byStatusBeforeContinueAsNew: undefined,
      defaults,
      externalRunGroupId,
      replacement,
      run,
      runGroupId,
      runnerIndex: slot.index,
      stopAt: slot.stopAt,
    },
  };
}

function runnerStartOffsetMs(index: number, runnerCount: number, rampMs: number): number {
  return runnerCount === 1 ? 0 : Math.round((rampMs * index) / (runnerCount - 1));
}

function sumByStatus(results: RunnerSlotResult[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const { byStatus } of results) {
    for (const [status, count] of Object.entries(byStatus)) {
      totals[status] = (totals[status] ?? 0) + count;
    }
  }
  return totals;
}
