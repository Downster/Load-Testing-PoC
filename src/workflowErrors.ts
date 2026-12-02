import { CancellationScope, ChildWorkflowFailure, isCancellation } from "@temporalio/workflow";

const MAX_BACKOFF_MS = 60_000;

export const INFRASTRUCTURE_ERROR = "InfrastructureError";

export function isCancellationOfThisWorkflow(error: unknown): boolean {
  return isCancellation(error) && CancellationScope.current().consideredCancelled;
}

export function failureReason(error: unknown): string {
  if (error instanceof ChildWorkflowFailure && error.cause) {
    return error.cause.message;
  }
  return error instanceof Error ? error.message : String(error);
}

export function backoffMs(failuresInARow: number): number {
  return Math.min(1000 * 2 ** (failuresInARow - 1), MAX_BACKOFF_MS);
}
