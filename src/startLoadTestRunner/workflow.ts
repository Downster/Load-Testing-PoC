import { continueAsNew, executeChild, ParentClosePolicy, sleep, uuid4, workflowInfo } from "@temporalio/workflow";
import type { LoadTestDefaults, LoadTestRun } from "../schemas";
import type { StartRunTask, StartRunWorkflow } from "../startRun";
import { buildStartRunPayload } from "./buildStartRunPayload";
import { backoffMs, isCancellationOfThisWorkflow } from "../workflowErrors";
import { now } from "../workflowTime";

export interface StartLoadTestRunnerPayload {
  byStatusBeforeContinueAsNew: Record<string, number> | undefined;
  defaults: LoadTestDefaults;
  externalRunGroupId: string;
  run: LoadTestRun;
  replacement: number;
  runGroupId: string;
  runnerIndex: number;
  stopAt: number;
}

export interface StartLoadTestRunnerTask {
  id: string;
  name: "startLoadTestRunner";
  payload: StartLoadTestRunnerPayload;
}

export interface StartLoadTestRunnerResult {
  byStatus: Record<string, number>;
}

export async function startLoadTestRunner(task: StartLoadTestRunnerTask): Promise<StartLoadTestRunnerResult> {
  const { payload } = task;
  const byStatus = { ...payload.byStatusBeforeContinueAsNew };
  let abortsInARow = 0;
  let runsStarted = Object.values(byStatus).reduce((total, count) => total + count, 0);

  while (now() < payload.stopAt) {
    if (workflowInfo().continueAsNewSuggested) {
      await continueAsNew<typeof startLoadTestRunner>({
        ...task,
        payload: { ...payload, byStatusBeforeContinueAsNew: byStatus },
      });
    }

    const status = await executeRun(payload, runsStarted++);
    byStatus[status] = (byStatus[status] ?? 0) + 1;
    abortsInARow = status === "aborted" ? abortsInARow + 1 : 0;
    if (abortsInARow > 0) {
      await sleep(backoffMs(abortsInARow));
    }
  }

  return { byStatus };
}

async function executeRun(payload: StartLoadTestRunnerPayload, runNumber: number): Promise<string> {
  const task = buildStartRunTask(payload, runNumber);
  try {
    const result = await executeChild<StartRunWorkflow>("startRun", {
      args: [task],
      parentClosePolicy: ParentClosePolicy.REQUEST_CANCEL,
      workflowId: `startRun-${task.id}`,
    });
    return result?.statusTransitions.at(-1)?.status ?? "aborted";
  } catch (error) {
    if (isCancellationOfThisWorkflow(error)) {
      throw error;
    }
    return "aborted";
  }
}

// The IDs and the timestamp below are deterministic, so they do not need an activity.
// `uuid4` here is Temporal's own, imported from `@temporalio/workflow`. It draws from a
// random number generator seeded by the workflow run, so a replay produces the same IDs.
// `now()` returns the workflow's own clock, as `src/workflowTime.ts` explains.
// Do not swap in `crypto.randomUUID`, the `uuid` package or `Math.random`-based IDs:
// those give a different value on replay.
function buildStartRunTask(payload: StartLoadTestRunnerPayload, runNumber: number): StartRunTask {
  const attemptId = uuid4();
  return {
    id: attemptId,
    name: "startRun",
    payload: buildStartRunPayload({
      attemptId,
      attemptInitializedAt: now(),
      defaults: payload.defaults,
      externalRunGroupId: payload.externalRunGroupId,
      externalRunId: `${payload.run.externalId}-${payload.runnerIndex}-${payload.replacement}-${runNumber}`,
      run: payload.run,
      runGroupId: payload.runGroupId,
      runId: uuid4(),
    }),
  };
}
