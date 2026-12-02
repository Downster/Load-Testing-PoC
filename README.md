# Load-Testing-PoC

A proof of concept for a Temporal workflow that load tests a website by running many runners at once.

## How it works

The diagram shows a load test with three runs, each with its own ramp.

```mermaid
flowchart LR
    input{"Input payload<br/>defaults and three runs,<br/>each with a ramp"}
    input --> parent["startLoadTest"]

    parent --> p1["startLoadTestProfile<br/>to = 10, overMinutes = 0.5"]
    parent --> p2["startLoadTestProfile<br/>to = 25, overMinutes = 1"]
    parent --> p3["startLoadTestProfile<br/>to = 50, overMinutes = 2"]

    p1 -- "Ramp up over 30 seconds" --> r1["10 x startLoadTestRunner"]
    p2 -- "Ramp up over 60 seconds" --> r2["25 x startLoadTestRunner"]
    p3 -- "Ramp up over 120 seconds" --> r3["50 x startLoadTestRunner"]

    r1 --> h1["Hold 10 runners<br/>for holdForMinutes"]
    r2 --> h2["Hold 25 runners<br/>for holdForMinutes"]
    r3 --> h3["Hold 50 runners<br/>for holdForMinutes"]

    h1 --> d1(["Run 1 complete"])
    h2 --> d2(["Run 2 complete"])
    h3 --> d3(["Run 3 complete"])

    r1 -. "each runner repeats" .-> s1["startRun<br/>one Playwright run on one runner"]
    r2 -. "each runner repeats" .-> s2["startRun<br/>one Playwright run on one runner"]
    r3 -. "each runner repeats" .-> s3["startRun<br/>one Playwright run on one runner"]
```

| Workflow | What it does |
|---|---|
| `startLoadTest` | Validates the input, starts one `startLoadTestProfile` per run, all at the same time, and returns their totals. |
| `startLoadTestProfile` | Starts `ramp.to` runners spaced evenly over `ramp.overMinutes`, with the first at time zero and the last at the end of the ramp. Every runner gets the same stop time, which is the end of the ramp plus `ramp.holdForMinutes`. |
| `startLoadTestRunner` | Runs `startRun`, and starts another run each time one finishes, until the stop time passes. A run that is in flight at the stop time is left to finish. |

A runner counts its runs by final status. It waits before the next run after an `aborted` run, starting at one second and doubling up to one minute, so that a cluster with no free capacity is not asked again immediately. It continues as new between runs once the Temporal server suggests it, which the server does when the history grows large. A workflow that continues as new starts again with only its input, so the runner passes its counts so far to itself in the `byStatusBeforeContinueAsNew` field of its task. The profile leaves that field empty when it first starts a runner.

Cancelling `startLoadTest` cancels every profile, runner and run below it.

## When something fails

| What fails | What happens |
|---|---|
| A run fails, is aborted, or its `startRun` workflow fails or is cancelled from outside | The runner counts it under its status and starts the next run. A `startRun` workflow that fails, is cancelled from outside, or returns no status is counted as `aborted`, because the stand-in `startRun` defines no failure types of its own. |
| A runner workflow fails, is terminated or is cancelled from outside | The profile starts a replacement for it, so the number of runners stays at the target. The result reports how many runners were replaced in `runnersReplaced`. The runs counted by the runner that died are not in the totals. |
| A runner has been replaced 5 times and its replacement fails too | The profile cancels its other runners, waits for them to finish cancelling, and fails with an error of type `InfrastructureError`. The limit of 5 replacements applies to each runner over the whole load test and never resets, so a profile of 50 runners can start at most 300 runner workflows. The profile waits before each replacement, starting at one second and doubling to 16 seconds. |
| A profile fails | The other profiles carry on. `startLoadTest` still completes, and the result marks that run as `failed` with the reason. |

Every child workflow is started with the parent close policy `REQUEST_CANCEL`. If a parent closes for a reason this code does not handle, its children are asked to cancel and are not terminated, so `startRun` gets the chance to release its runner.

A cancellation only counts as a cancellation of the load test when the workflow itself was asked to cancel. A child that was cancelled on its own is treated as a failure of that child.

## Input and output

```json
{
  "id": "load-test-1",
  "name": "startLoadTest",
  "payload": {
    "externalId": "load-test-1",
    "defaults": {
      "teamId": "team-1",
      "statusUrl": "https://status.example.test",
      "statusToken": "status-token",
      "tags": {},
      "sourceCode": { "kind": "gcs", "bucketName": "source", "bucketPrefix": "team-1/repo/", "globalsPrefix": "team-1/globals" }
    },
    "runs": [
      {
        "externalId": "checkout",
        "externalWorkflowId": "workflow-checkout",
        "platform": "web",
        "runner": "node24WithPlaywright",
        "runDataPathPrefix": "team-1/run-data/checkout",
        "sourceCode": { "commitHash": "abc123", "kind": "gcs", "relativePath": "flows/checkout.js" },
        "ramp": { "to": 50, "overMinutes": 2, "holdForMinutes": 10 }
      }
    ]
  }
}
```

| Field | Meaning |
|---|---|
| `externalId` | The ID of the load test. It is passed to every run as its run group ID. |
| `defaults` | The run group defaults: `teamId`, `statusUrl`, `statusToken`, `tags`, `sourceCode`, and optionally `env`, `resources`, `clusterRequirements` and `poolRequirements`. |
| `runs[].externalId` | The ID of the run. It must be unique within the load test. Each execution gets the run ID `<externalId>-<runner number>-<replacement number>-<run number>`. |
| `runs[].ramp` | `to` is the number of runners to reach, `overMinutes` is how long to take to reach it, and `holdForMinutes` is how long to stay there. With `to` at 10 and `overMinutes` at 0.5, a runner starts about every 3.3 seconds. `to` can be at most 1,000, and `overMinutes` plus `holdForMinutes` can be at most 240.

The output has one entry per run. A run that has completed has its totals, and a run whose profile has failed has the reason.

```json
{
  "runs": [
    {
      "status": "completed",
      "externalId": "checkout",
      "started": 1200,
      "byStatus": { "passed": 1180, "failed": 20 },
      "runnersReplaced": 0
    },
    {
      "status": "failed",
      "externalId": "search",
      "reason": "Runner 3 of run search could not be kept running after 5 replacements: ..."
    }
  ]
}
```

## The `startRun` stub

This repository generalizes `startRun` without going into implementation details, so `startLoadTestRunner` starts a child workflow by the name `startRun`. `src/fakeStartRun.ts` is a stand-in with that name, used by the tests and the local worker. It waits for the number of milliseconds in the run's `meta.fakeDurationMs` and finishes with the status in `meta.fakeStatus`. It throws when the status is `throw`, and returns nothing when the status is `none`. It starts no runner and no browser.

## Layout

| File | Contents |
|---|---|
| `src/schemas.ts` | The Zod schemas and types for the input. |
| `src/startLoadTest/` | The parent workflow and the type of its activity. |
| `src/startLoadTestProfile/` | The workflow that ramps and holds one run. |
| `src/startLoadTestRunner/` | The workflow that keeps one runner busy. |
| `src/activities.ts` | `initLoadTest`, which validates the input. In production it would also create the run group, keyed by the load test's `externalId` so that a retry creates nothing new. |
| `src/workflowErrors.ts` | Helpers for telling a cancellation from a failure, describing a failure, and backing off. |
| `src/workflowTime.ts` | `now`, the deterministic clock that the workflows use. |
| `src/startRun.ts` | The types this repository assumes for `startRun`. |
| `src/workflows.ts` | The three load test workflows. |
| `src/localWorkflows.ts` | Those three workflows plus the stand-in `startRun`. |
| `src/worker.ts`, `src/client.ts` | A local worker, and a script that starts one load test. |

## Set up

You need Node.js 22 or later.

```sh
npm install
```

## Run the tests

```sh
npm test
```

The tests use [Jest](https://jestjs.io) and Temporal's time-skipping test server, so a ramp of several minutes finishes in about a second. The first run downloads the test server, which takes a few seconds.

One test, in `src/startLoadTestProfile/replacement.test.ts`, terminates a runner, and the time-skipping server does not report a terminated child to its parent. That test runs against a real local Temporal server, which the test starts itself, and it takes about 15 seconds.

## Run a load test locally

You need the [Temporal CLI](https://docs.temporal.io/cli) for a local server. Run each command in its own terminal.

1. Start a local Temporal server.

   ```sh
   temporal server start-dev
   ```

2. Start the worker.

   ```sh
   npm run worker
   ```

3. Start a load test. The argument is the path to a JSON file holding the `payload` part of the task, and it defaults to `examples/load-test.json`, which takes about 45 seconds.

   ```sh
   npm start
   ```

The result is printed to the terminal, and the workflows appear in the Temporal UI at http://localhost:8233.

To use a server other than `localhost:7233`, set `TEMPORAL_ADDRESS` for the worker and the client.
