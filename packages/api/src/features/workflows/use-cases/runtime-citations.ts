import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from "node:crypto"
import {
  ArtifactManifestSchema,
  RuntimeLessonSchema,
  RuntimeQuestionEvidenceSchema,
  RuntimeProbeReferenceSchema,
  questionProbeIds,
  type RuntimeQuestionEvidence,
} from "@flowmarkdev/core"
import { Effect, Schema } from "effect"
import { GetProjectWorkflowData } from "./get-project-workflow-data.js"
import type { ProjectReader } from "../models/project-reader.js"
import {
  revisionClasses,
  type ObservedCaseClass,
} from "../models/revision-class.js"
import type {
  QuestionEvidenceSelection,
  SelectedQuestionCase,
} from "./select-question-evidence.js"

const Uuid = Schema.String.check(Schema.isUUID())
const CitationSelection = Schema.Struct({
  projectId: Uuid,
  question: Schema.optional(
    Schema.Struct({
      version: Schema.Literal(1),
      evidence: RuntimeQuestionEvidenceSchema,
    }),
  ),
  probe: RuntimeProbeReferenceSchema,
  relatedProbeIds: Schema.optional(
    Schema.Array(RuntimeProbeReferenceSchema.fields.probeId).check(
      Schema.isMaxLength(2),
    ),
  ),
  lessonIds: Schema.optional(
    Schema.Array(RuntimeLessonSchema.fields.id).check(Schema.isMaxLength(5)),
  ),
  repository: Schema.optional(ArtifactManifestSchema.fields.repository),
  revisionClasses: Schema.optional(
    Schema.Array(Schema.Literals(revisionClasses)).check(Schema.isMaxLength(4)),
  ),
  revision: Schema.String,
  environment: Schema.String,
  startedAfter: Schema.String,
  startedBefore: Schema.String,
  asOf: Schema.Int,
  matchedRuns: Schema.Int,
  sampleIncomplete: Schema.Boolean,
  examples: Schema.Array(
    Schema.Struct({
      runId: Uuid,
      startedAt: Schema.String,
      status: Schema.String,
      outcome: Schema.NullOr(Schema.String),
      selection: Schema.Literals(["representative", "contrasting"]),
      eventIds: Schema.Array(Uuid).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(25),
      ),
    }),
  ).check(Schema.isMinLength(1), Schema.isMaxLength(2)),
})

type CitationSelection = typeof CitationSelection.Type

export const RUNTIME_CITATION_MAX_LENGTH = 8192
const lifetimeMs = 24 * 60 * 60 * 1000
const version = "v1"
const citationKey = (secret: string) =>
  createHmac("sha256", secret).update("flowmark/runtime-citation/v1").digest()

export function sealRuntimeCitation(
  secret: string,
  selection: CitationSelection,
) {
  const nonce = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", citationKey(secret), nonce)
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(selection), "utf8"),
    cipher.final(),
  ])
  return (
    version +
    "." +
    Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString("base64url")
  )
}

export function sealQuestionCaseCitation(
  secret: string,
  projectId: string,
  question: RuntimeQuestionEvidence,
  selection: Pick<QuestionEvidenceSelection, "deployment" | "selection">,
  window: Pick<CitationSelection, "startedAfter" | "startedBefore">,
  observed: SelectedQuestionCase,
  classification: ObservedCaseClass,
  lessonIds?: readonly string[],
) {
  const { deployment } = selection
  const [firstProbe, secondProbe] = questionProbeIds(question)
  return sealRuntimeCitation(secret, {
    projectId,
    question: {
      version: 1,
      // Seal only classification fields, never question text or caller labels.
      evidence: Schema.decodeUnknownSync(RuntimeQuestionEvidenceSchema)(
        question,
      ),
    },
    probe: {
      bindingId: deployment.bindingId,
      deploymentId: deployment.deploymentId,
      artifactDigest: deployment.manifest.artifactDigest,
      probeId: firstProbe,
    },
    relatedProbeIds: [secondProbe],
    repository: deployment.manifest.repository,
    revisionClasses: classification.revisionClasses,
    ...(lessonIds?.length ? { lessonIds } : {}),
    revision: deployment.manifest.revision,
    environment: deployment.environment,
    startedAfter: window.startedAfter,
    startedBefore: window.startedBefore,
    asOf: Date.now(),
    matchedRuns: selection.selection.eligibleRuns,
    sampleIncomplete: selection.selection.truncated,
    examples: [
      {
        runId: observed.runId,
        startedAt: observed.startedAt,
        status: observed.status,
        outcome: observed.outcome,
        selection:
          observed.distinction === "same-change"
            ? "representative"
            : "contrasting",
        eventIds: observed.eventIds,
      },
    ],
  })
}

function openRuntimeCitation(secret: string, handle: string) {
  if (
    handle.length > RUNTIME_CITATION_MAX_LENGTH ||
    !/^v1\.[A-Za-z0-9_-]+$/.test(handle)
  ) {
    return undefined
  }
  const encoded = handle.slice(version.length + 1)
  const data = Buffer.from(encoded, "base64url")
  if (data.length <= 28 || data.toString("base64url") !== encoded) {
    return undefined
  }
  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      citationKey(secret),
      data.subarray(0, 12),
    )
    decipher.setAuthTag(data.subarray(12, 28))
    const decoded: unknown = JSON.parse(
      Buffer.concat([
        decipher.update(data.subarray(28)),
        decipher.final(),
      ]).toString("utf8"),
    )
    return Schema.decodeUnknownSync(CitationSelection)(decoded)
  } catch {
    return undefined
  }
}

export const readRuntimeCitation = Effect.fn("readRuntimeCitation")(function* (
  secret: string,
  handle: string,
  readerForProject: (projectId: string) => ProjectReader | undefined,
  now = Date.now(),
) {
  const selection = openRuntimeCitation(secret, handle)
  if (!selection || selection.asOf + lifetimeMs <= now) {
    return { status: "expired-or-invalid" as const }
  }
  const reader = readerForProject(selection.projectId)
  if (!reader) {
    return { status: "evidence-unavailable" as const }
  }
  const queries = yield* GetProjectWorkflowData
  const pages = yield* Effect.forEach(selection.examples, (example) =>
    queries
      .runEventPage(reader, {
        runId: example.runId,
        eventIds: example.eventIds,
        limit: example.eventIds.length,
        observationsOnly: true,
      })
      .pipe(Effect.catchTag("InvalidInput", () => Effect.succeed(null))),
  )
  const examples = selection.examples.map(({ eventIds, ...example }, index) => {
    const events = pages[index]?.events.flatMap((event) => {
      const runtime = event.runtimeObservation
      const probe = runtime?.observation.probe
      if (
        runtime?.binding.status !== "bound" ||
        probe?.bindingId !== selection.probe.bindingId ||
        probe.deploymentId !== selection.probe.deploymentId ||
        probe.artifactDigest !== selection.probe.artifactDigest ||
        (probe.probeId !== selection.probe.probeId &&
          !selection.relatedProbeIds?.includes(probe.probeId))
      ) {
        return []
      }
      return [
        {
          id: event.id,
          type: event.type,
          step: event.step,
          timestamp: event.timestamp,
          runtimeObservation: runtime,
        },
      ]
    })
    const ordered = eventIds.map((id) =>
      events?.find((event) => event.id === id),
    )
    return {
      ...example,
      events: ordered.filter((event) => event !== undefined),
    }
  })
  if (
    examples.some(
      ({ events }, index) =>
        events.length !== selection.examples[index]?.eventIds.length,
    )
  ) {
    return { status: "evidence-unavailable" as const }
  }
  return {
    status: "exact" as const,
    projectId: selection.projectId,
    ...(selection.question ? { question: selection.question } : {}),
    asOf: new Date(selection.asOf).toISOString(),
    revision: selection.revision,
    environment: selection.environment,
    probe: selection.probe,
    startedAfter: selection.startedAfter,
    startedBefore: selection.startedBefore,
    ...(selection.lessonIds ? { lessonIds: selection.lessonIds } : {}),
    ...(selection.relatedProbeIds
      ? { relatedProbeIds: selection.relatedProbeIds }
      : {}),
    ...(selection.repository ? { repository: selection.repository } : {}),
    ...(selection.revisionClasses
      ? { revisionClasses: selection.revisionClasses }
      : {}),
    matchedRuns: selection.matchedRuns,
    sampleIncomplete: selection.sampleIncomplete,
    examples,
  }
})
