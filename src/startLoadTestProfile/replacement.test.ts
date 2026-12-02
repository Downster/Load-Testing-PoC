import { randomUUID } from "node:crypto";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { createDefaults, createRun, runWithWorker } from "../testWorker";
import { startLoadTestProfile } from "./workflow";
import type { StartLoadTestProfileTask } from "./workflow";

describe("startLoadTestProfile on a real Temporal server", () => {
  let env: TestWorkflowEnvironment;

  beforeAll(async () => {
    env = await TestWorkflowEnvironment.createLocal();
  }, 120_000);

  afterAll(async () => {
    await env?.teardown();
  });

  it("replaces a runner that is terminated and still completes", async () => {
    const task: StartLoadTestProfileTask = {
      id: randomUUID(),
      name: "startLoadTestProfile",
      payload: {
        defaults: createDefaults(),
        externalRunGroupId: "load-test-1",
        run: createRun(
          "checkout",
          { holdForMinutes: 0.2, overMinutes: 0, to: 2 },
          { durationMs: 1_000, status: "passed" },
        ),
        runGroupId: "load-test-1",
      },
    };

    const { replacementStatus, result } = await runWithWorker(env, async (taskQueue) => {
      const handle = await env.client.workflow.start(startLoadTestProfile, {
        args: [task],
        taskQueue,
        workflowId: task.id,
      });
      await env.sleep("2 seconds");
      await env.client.workflow.getHandle(`startLoadTestRunner-${task.id}-0-0`).terminate("test");
      const workflowResult = await handle.result();
      const replacement = await env.client.workflow.getHandle(`startLoadTestRunner-${task.id}-0-1`).describe();
      return { replacementStatus: replacement.status.name, result: workflowResult };
    });

    expect(result.runnersReplaced).toBe(1);
    expect(replacementStatus).toBe("COMPLETED");
    expect(result.byStatus.passed).toBeGreaterThanOrEqual(15);
  }, 60_000);
});
