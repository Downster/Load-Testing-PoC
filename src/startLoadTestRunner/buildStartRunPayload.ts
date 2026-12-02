import type { LoadTestDefaults, LoadTestRun } from "../schemas";
import type { StartRunPayload } from "../startRun";

const DEFAULT_ATTEMPT_TIMEOUT_SECONDS = 30 * 60;

export interface BuildStartRunPayloadArgs {
  attemptId: string;
  attemptInitializedAt: number;
  defaults: LoadTestDefaults;
  externalRunGroupId: string;
  externalRunId: string;
  run: LoadTestRun;
  runGroupId: string;
  runId: string;
}

export function buildStartRunPayload(args: BuildStartRunPayloadArgs): StartRunPayload {
  const { attemptId, defaults, externalRunId, run } = args;
  return {
    clusterRequirements: defaults.clusterRequirements,
    env: {
      ...defaults.env,
      ...run.env,
      RUN_ATTEMPT_ID: attemptId,
      RUN_ATTEMPT_NUMBER: "1",
      RUN_ID: externalRunId,
      RUN_KIND: "flow-execution",
    },
    externalRunGroupId: args.externalRunGroupId,
    externalRunId,
    id: attemptId,
    meta: run.meta,
    platform: run.platform,
    poolRequirements: defaults.poolRequirements,
    resources: run.resources ?? defaults.resources,
    runAttemptIdsForWorkflowInput: [],
    runAttemptInitializedAt: args.attemptInitializedAt,
    runDataPrefix: run.runDataPathPrefix,
    runGroupId: args.runGroupId,
    runId: args.runId,
    runnerName: run.runner,
    sourceCode: { ...run.sourceCode, ...defaults.sourceCode },
    statusToken: defaults.statusToken,
    statusUrl: defaults.statusUrl,
    tags: {
      "example.com/podType": "runner",
      "example.com/runnerName": run.runner.toLowerCase(),
      "example.com/workflowId": externalRunId,
      ...defaults.tags,
    },
    teamId: defaults.teamId,
    teamStoragePrefix: defaults.teamId,
    timeout: run.timeout ?? DEFAULT_ATTEMPT_TIMEOUT_SECONDS,
    workflowId: run.externalWorkflowId,
  };
}
