import { ApplicationFailure } from "@temporalio/common";
import { z } from "zod";
import { StartLoadTestTaskSchema } from "./schemas";
import type { StartLoadTestActivities } from "./startLoadTest/activities";

/**
 * Validates the task and returns the ID of the run group that every run in the load test belongs to.
 *
 * Today this only validates, and it returns the load test's `externalId` as the run group ID.
 *
 * In production, this is where the run group would be created. `startRun` writes its run and
 * attempt rows against the run group, so the row has to exist before the first runner starts.
 * The work that belongs here is:
 *
 * - create the run group row with an `ensure` write, and return its ID as `runGroupId`;
 * - set the workflow's search attributes, so a load test can be found by its `externalId`;
 * - read any feature flags the workflow needs, and return their values.
 *
 * Idempotency key: the load test's `externalId`. Temporal can run this activity more than once,
 * on a retry or after a worker restart, so every write must be safe to repeat. `ensure` inserts
 * the row only when no run group has that `externalId`, and otherwise returns the existing row,
 * so a second attempt returns the same `runGroupId` and creates nothing new. Any write added
 * here later must be keyed the same way.
 */
export const initLoadTest: StartLoadTestActivities["initLoadTest"] = async (task) => {
  const parsed = StartLoadTestTaskSchema.safeParse(task);
  if (!parsed.success) {
    throw ApplicationFailure.nonRetryable(`Invalid startLoadTest task: ${z.prettifyError(parsed.error)}`);
  }
  return { payload: parsed.data.payload, runGroupId: parsed.data.payload.externalId };
};
