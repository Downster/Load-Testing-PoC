import { z } from "zod";

export const MAX_RUNNERS_PER_RUN = 1000;
export const MAX_RAMP_MINUTES = 240;

export const RampSchema = z
  .object({
    holdForMinutes: z.number().min(0),
    overMinutes: z.number().min(0),
    to: z.number().int().min(1).max(MAX_RUNNERS_PER_RUN),
  })
  .refine((ramp) => ramp.overMinutes + ramp.holdForMinutes <= MAX_RAMP_MINUTES, {
    message: `overMinutes plus holdForMinutes must be at most ${MAX_RAMP_MINUTES}`,
  });

const SourceCodeKindSchema = z.literal(["gcs", "s3-compatible"]);

const SourceCodeDefaultsSchema = z.object({
  bucketName: z.string().optional(),
  bucketPrefix: z.string().optional(),
  globalsPrefix: z.string(),
  kind: SourceCodeKindSchema,
});

const RunSourceCodeSchema = z.object({
  commitHash: z.string(),
  kind: SourceCodeKindSchema,
  relativePath: z.string(),
});

const ResourcesSchema = z.object({
  limits: z.record(z.string(), z.string()),
  requests: z.record(z.string(), z.string()),
});

const RunDefaultsSchema = z.object({
  env: z.record(z.string(), z.string()).optional(),
  resources: ResourcesSchema.optional(),
});

export const LoadTestDefaultsSchema = RunDefaultsSchema.extend({
  clusterRequirements: z.record(z.string(), z.unknown()).optional(),
  poolRequirements: z.record(z.string(), z.unknown()).optional(),
  sourceCode: SourceCodeDefaultsSchema,
  statusToken: z.string(),
  statusUrl: z.string(),
  tags: z.record(z.string(), z.string()),
  teamId: z.string(),
});

export const LoadTestRunSchema = RunDefaultsSchema.extend({
  externalId: z.string().min(1),
  externalWorkflowId: z.string(),
  meta: z.record(z.string(), z.string()).optional(),
  platform: z.string(),
  ramp: RampSchema,
  runDataPathPrefix: z.string(),
  runner: z.string(),
  sourceCode: RunSourceCodeSchema,
  timeout: z.number().optional(),
});

export const StartLoadTestSchema = z.object({
  defaults: LoadTestDefaultsSchema,
  externalId: z.string().min(1),
  runs: z
    .array(LoadTestRunSchema)
    .min(1)
    .refine((runs) => new Set(runs.map((run) => run.externalId)).size === runs.length, {
      message: "every run must have a unique externalId",
    }),
});

export const StartLoadTestTaskSchema = z.object({
  id: z.string().min(1),
  name: z.literal("startLoadTest"),
  payload: StartLoadTestSchema,
});

export type Ramp = z.infer<typeof RampSchema>;
export type LoadTestDefaults = z.infer<typeof LoadTestDefaultsSchema>;
export type LoadTestRun = z.infer<typeof LoadTestRunSchema>;
export type StartLoadTestPayload = z.infer<typeof StartLoadTestSchema>;
export type StartLoadTestTask = z.input<typeof StartLoadTestTaskSchema>;
