import type { LoadTestDefaults, LoadTestRun } from "./schemas";

export interface StartRunPayload {
  clusterRequirements: LoadTestDefaults["clusterRequirements"];
  env: Record<string, string>;
  externalRunGroupId: string;
  externalRunId: string;
  id: string;
  meta: LoadTestRun["meta"];
  platform: string;
  poolRequirements: LoadTestDefaults["poolRequirements"];
  resources: LoadTestRun["resources"];
  runAttemptIdsForWorkflowInput: string[];
  runAttemptInitializedAt: number;
  runDataPrefix: string;
  runGroupId: string;
  runId: string;
  runnerName: string;
  sourceCode: LoadTestRun["sourceCode"] & LoadTestDefaults["sourceCode"];
  statusToken: string;
  statusUrl: string;
  tags: Record<string, string>;
  teamId: string;
  teamStoragePrefix: string;
  timeout: number;
  workflowId: string;
}

export interface StartRunTask {
  id: string;
  name: "startRun";
  payload: StartRunPayload;
}

export interface StartRunResult {
  id: string;
  statusTransitions: Array<{ status: string }>;
}

export type StartRunWorkflow = (task: StartRunTask) => Promise<StartRunResult | void>;
