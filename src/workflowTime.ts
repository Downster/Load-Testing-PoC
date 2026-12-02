/**
 * Returns the current workflow time, in milliseconds since the Unix epoch.
 *
 * Call this only from workflow code. Temporal's TypeScript SDK has no `workflow.now()`.
 * Inside the workflow sandbox it replaces `Date.now` with a version that returns the time
 * of the workflow task being processed, which is recorded in the workflow's history. The
 * value is therefore the same on a replay as it was on the first execution, and it moves
 * forward only when the workflow makes progress, not while code is running.
 *
 * Outside a workflow, for example in an activity or a test, this is the ordinary system clock.
 */
export function now(): number {
  return Date.now();
}
