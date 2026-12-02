import { executeChild, ParentClosePolicy, proxyActivities } from "@temporalio/workflow";
import type { LoadTestDefaults, LoadTestRun, StartLoadTestTask } from "../schemas";
import { startLoadTestProfile } from "../startLoadTestProfile/workflow";
import type { StartLoadTestProfileResult } from "../startLoadTestProfile/workflow";
import { failureReason, isCancellationOfThisWorkflow } from "../workflowErrors";
import type { StartLoadTestActivities } from "./activities";

const { initLoadTest } = proxyActivities<StartLoadTestActivities>({
  retry: { maximumAttempts: 5 },
  startToCloseTimeout: "10 seconds",
});

export type LoadTestRunResult =
  | (StartLoadTestProfileResult & { status: "completed" })
  | { externalId: string; reason: string; status: "failed" };

export interface StartLoadTestResult {
  runs: LoadTestRunResult[];
}

interface ProfileContext {
  defaults: LoadTestDefaults;
  externalRunGroupId: string;
  runGroupId: string;
  taskId: string;
}

export async function startLoadTest(task: StartLoadTestTask): Promise<StartLoadTestResult> {
  const { payload, runGroupId } = await initLoadTest(task);
  const context = {
    defaults: payload.defaults,
    externalRunGroupId: payload.externalId,
    runGroupId,
    taskId: task.id,
  };

  const runs = await Promise.all(payload.runs.map((run) => executeProfile(run, context)));
  return { runs };
}

async function executeProfile(run: LoadTestRun, context: ProfileContext): Promise<LoadTestRunResult> {
  const { taskId, ...shared } = context;
  const id = `${taskId}-${run.externalId}`;
  try {
    const result = await executeChild(startLoadTestProfile, {
      args: [{ id, name: "startLoadTestProfile", payload: { ...shared, run } }],
      parentClosePolicy: ParentClosePolicy.REQUEST_CANCEL,
      workflowId: `startLoadTestProfile-${id}`,
    });
    return { ...result, status: "completed" };
  } catch (error) {
    if (isCancellationOfThisWorkflow(error)) {
      throw error;
    }
    return { externalId: run.externalId, reason: failureReason(error), status: "failed" };
  }
}
