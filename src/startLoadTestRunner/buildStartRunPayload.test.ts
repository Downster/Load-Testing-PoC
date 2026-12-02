import { createDefaults, createRun } from "../testWorker";
import { buildStartRunPayload } from "./buildStartRunPayload";

describe("buildStartRunPayload", () => {
  const ids = {
    attemptId: "attempt-1",
    attemptInitializedAt: 1_700_000_000_000,
    externalRunGroupId: "load-test-1",
    externalRunId: "checkout-0-0",
    runGroupId: "run-group-1",
    runId: "run-1",
  };
  const ramp = { holdForMinutes: 1, overMinutes: 1, to: 1 };

  it("combines the shared defaults with the run and the identifiers of this attempt", () => {
    const run = createRun("checkout", ramp, { durationMs: 1, status: "passed" });

    const payload = buildStartRunPayload({ ...ids, defaults: createDefaults(), run });

    expect(payload).toMatchObject({
      externalRunGroupId: "load-test-1",
      externalRunId: "checkout-0-0",
      id: "attempt-1",
      runDataPrefix: "team-1/run-data/checkout",
      runGroupId: "run-group-1",
      runId: "run-1",
      runnerName: "node24WithPlaywright",
      sourceCode: {
        bucketName: "source",
        commitHash: "0000000",
        globalsPrefix: "team-1/globals",
        relativePath: "flows/checkout.js",
      },
      statusUrl: "https://status.example.test",
      teamId: "team-1",
      timeout: 1800,
      workflowId: "workflow-checkout",
    });
    expect(payload).not.toHaveProperty("ramp");
  });

  it("lets the run override environment variables from the defaults", () => {
    const run = {
      ...createRun("checkout", ramp, { durationMs: 1, status: "passed" }),
      env: { BASE_URL: "https://checkout.example.test" },
    };

    const payload = buildStartRunPayload({ ...ids, defaults: createDefaults(), run });

    expect(payload.env).toEqual({
      BASE_URL: "https://checkout.example.test",
      RUN_ATTEMPT_ID: "attempt-1",
      RUN_ATTEMPT_NUMBER: "1",
      RUN_ID: "checkout-0-0",
      RUN_KIND: "flow-execution",
    });
  });
});
