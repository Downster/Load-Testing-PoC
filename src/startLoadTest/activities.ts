import type { StartLoadTestPayload, StartLoadTestTask } from "../schemas";

export interface InitLoadTestResult {
  payload: StartLoadTestPayload;
  runGroupId: string;
}

export type StartLoadTestActivities = {
  initLoadTest: (task: StartLoadTestTask) => Promise<InitLoadTestResult>;
};
