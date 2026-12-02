import { ApplicationFailure, sleep } from "@temporalio/workflow";
import type { StartRunResult, StartRunTask } from "./startRun";

export async function startRun(task: StartRunTask): Promise<StartRunResult | void> {
  const { fakeDurationMs = "1000", fakeStatus = "passed" } = task.payload.meta ?? {};
  await sleep(Number(fakeDurationMs));
  if (fakeStatus === "throw") {
    throw ApplicationFailure.nonRetryable("fake startRun failure");
  }
  if (fakeStatus === "none") {
    return;
  }
  return { id: task.id, statusTransitions: [{ status: "running" }, { status: fakeStatus }] };
}
