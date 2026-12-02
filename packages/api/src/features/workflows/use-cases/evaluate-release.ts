import {
  RuntimeProbeReferenceSchema,
  RuntimeQuestionSchema,
  RuntimeQuestionEvidenceSchema,
  classifyReceiptCohort,
  questionProbeIds,
} from "@flowmarkdev/core"
import { Array, Clock, Effect, Option, Schema, pipe } from "effect"
import { InvalidInput } from "../../../errors.js"
import {
  classifyQuestionEvidence,
  revisionClassNote,
} from "../models/revision-class.js"
import type { ProjectReader } from "../models/project-reader.js"
import { GetProjectWorkflowData } from "./get-project-workflow-data.js"
import {
  RUNTIME_CITATION_MAX_LENGTH,
  readRuntimeCitation,
} from "./runtime-citations.js"
import { relateClaim } from "../rules/claim-relation.js"
import {
  selectQuestionEvidence,
  questionProbeSitesDeclared,
} from "./select-question-evidence.js"

const instant = Schema.String.check(
  Schema.isPattern(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/),
)
const window = {
  startedAfter: instant,
  startedBefore: instant,
}
const deploymentId = RuntimeProbeReferenceSchema.fields.deploymentId
const hour = 60 * 60 * 1000
const sameQuestion = Schema.toEquivalence(RuntimeQuestionEvidenceSchema)

export const StoredReleaseEvaluationSchema = Schema.Struct({
  question: RuntimeQuestionSchema,
  bindingId: RuntimeProbeReferenceSchema.fields.bindingId,
  environment: RuntimeProbeReferenceSchema.fields.probeId,
  before: Schema.optional(Schema.Struct({ ...window, deploymentId })),
  after: Schema.Struct({
    ...window,
    deploymentIds: Schema.Array(deploymentId).check(
      Schema.isMinLength(1),
      Schema.isMaxLength(2),
    ),
  }),
  maturityDelayMs: Schema.Int.check(
    Schema.isBetween({ minimum: 0, maximum: 7 * 24 * hour }),
  ),
  test: Schema.String.check(
    Schema.isPattern(
      /^(?!\/)(?!.*(?:^|\/)\.{1,2}(?:\/|$))[^\\:\p{Cc}]+\.test\.ts$/u,
    ),
  ),
  guarantee: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(200),
  ),
  citationHandle: Schema.optional(
    Schema.String.check(Schema.isMaxLength(RUNTIME_CITATION_MAX_LENGTH)),
  ),
})

const validWindow = ({
  startedAfter,
  startedBefore,
}: {
  startedAfter: string
  startedBefore: string
}) => {
  const duration = Date.parse(startedBefore) - Date.parse(startedAfter)
  return duration > 0 && duration <= 31 * 24 * hour
}

export const evaluateReleaseChange = Effect.fn("evaluateReleaseChange")(
  function* (
    reader: ProjectReader,
    projectId: string,
    citationSecret: string,
    raw: unknown,
  ) {
    const input = yield* Schema.decodeUnknownEffect(
      StoredReleaseEvaluationSchema,
      {
        onExcessProperty: "error",
      },
    )(raw).pipe(
      Effect.mapError(
        () => new InvalidInput({ cause: "Invalid stored release request." }),
      ),
    )
    const { question, before, after, bindingId, environment } = input
    const ids = before
      ? [before.deploymentId, ...after.deploymentIds]
      : after.deploymentIds
    if (
      !validWindow(after) ||
      (before &&
        (!validWindow(before) ||
          Date.parse(before.startedBefore) > Date.parse(after.startedAfter))) ||
      Array.dedupe(ids).length !== ids.length
    ) {
      return yield* new InvalidInput({
        cause:
          "Use distinct deployment receipts and ordered, non-overlapping windows of up to 31 days.",
      })
    }

    const scope = { repository: question.scope.repository, environment }
    const queries = yield* GetProjectWorkflowData
    const recent = yield* queries.artifactMappings(reader, scope)
    const now = yield* Clock.currentTimeMillis
    const follow = {
      questionId: question.id,
      questionRevision: question.revision,
      test: input.test,
      guarantee: input.guarantee,
    }
    const empty = {
      status: "inconclusive" as const,
      supporting: [],
      contrary: [],
      counterexample: null,
      claim: null,
      rate: null,
      causalClaim: false as const,
      experienceReassessment: {
        status: "unsupported" as "unsupported" | "look-alike" | "investigate",
        claim: question.predicate,
        proposal: null,
        missingEvidence:
          "Observed prohibited handling or an independent application test is required to challenge the recommendation.",
      },
      follow,
    }
    if (!input.citationHandle) {
      return { ...empty, reason: "missing-citation" as const }
    }
    const citation = yield* readRuntimeCitation(
      citationSecret,
      input.citationHandle,
      (citedProject) => (citedProject === projectId ? reader : undefined),
      now,
    )
    const probeIds = questionProbeIds(question)
    if (
      citation.status !== "exact" ||
      citation.probe.bindingId !== bindingId ||
      citation.environment !== environment ||
      !citation.question ||
      !sameQuestion(citation.question.evidence, question) ||
      citation.repository !== question.scope.repository ||
      citation.probe.probeId !== probeIds[0] ||
      citation.relatedProbeIds?.length !== 1 ||
      citation.relatedProbeIds[0] !== probeIds[1]
    ) {
      return { ...empty, reason: "citation-unavailable" as const }
    }
    if (question.excludedReason) {
      return { ...empty, reason: "question-excluded" as const }
    }

    const { mappings: citedMappings } = yield* queries.artifactMappings(
      reader,
      {
        ...scope,
        receipt: { bindingId, deploymentId: citation.probe.deploymentId },
      },
    )
    const citedArtifact = Array.findFirst(
      citedMappings,
      (mapping) =>
        mapping.bindingId === bindingId &&
        mapping.deploymentId === citation.probe.deploymentId &&
        mapping.environment === environment &&
        mapping.service === question.scope.service &&
        mapping.manifest.repository === question.scope.repository &&
        mapping.manifest.artifactDigest === citation.probe.artifactDigest &&
        mapping.manifest.revision === citation.revision &&
        questionProbeSitesDeclared(mapping, question),
    )
    if (Option.isNone(citedArtifact)) {
      return { ...empty, reason: "citation-unavailable" as const }
    }
    const deployments = yield* Effect.forEach(ids, (id) =>
      queries
        .artifactMappings(reader, {
          ...scope,
          receipt: { bindingId, deploymentId: id },
        })
        .pipe(Effect.map(({ mappings }) => mappings[0])),
    )
    const mappings = Array.filter(
      deployments,
      (deployment) => deployment !== undefined,
    )
    if (
      mappings.length !== ids.length ||
      mappings.some(
        (deployment) => deployment.service !== question.scope.service,
      )
    ) {
      return { ...empty, reason: "deployment-unavailable" as const }
    }
    const compatible = mappings.every((deployment) =>
      probeIds.every((id) =>
        deployment.manifest.probes.some(
          (probe) =>
            probe.probeId === id &&
            probe.behaviorId === question.behaviorId &&
            probe.behaviorRevision === question.behaviorRevision &&
            probe.location.kind === "source",
        ),
      ),
    )
    if (!compatible) {
      return { ...empty, reason: "incompatible-meaning" as const }
    }
    const latest = recent.mappings.find((item) => item.bindingId === bindingId)
    const latestIds = pipe(
      recent.mappings,
      Array.filter(
        (item) =>
          item.bindingId === bindingId &&
          item.receivedAt === latest?.receivedAt,
      ),
      Array.map((item) => item.deploymentId),
    )
    const assessed = yield* Effect.forEach(mappings, (deployment) =>
      Effect.gen(function* () {
        const baseline = before?.deploymentId === deployment.deploymentId
        const selected = yield* selectQuestionEvidence(
          reader,
          baseline ? before : after,
          deployment,
          question,
        )
        const revision = classifyQuestionEvidence({
          deployment,
          mappings: recent.mappings,
          probeIds,
        })
        const describe = (item: typeof selected.sameChange) =>
          item && {
            runId: item.runId,
            distinction: item.distinction,
            executionStatus: item.status,
            deploymentId: deployment.deploymentId,
            artifactDigest: deployment.manifest.artifactDigest,
            cohort: baseline ? ("before" as const) : ("after" as const),
            claim: relateClaim({
              predicate: question.predicate,
              distinction: item.distinction,
              runCompleted: item.status === "Completed",
              prohibitedHandlingObserved: false,
            }),
            ...revision,
          }
        return {
          deploymentId: deployment.deploymentId,
          baseline,
          supporting: describe(selected.sameChange),
          contrary: describe(selected.differentChange),
          selection: selected.selection,
        }
      }),
    )
    const observedAfter = pipe(
      assessed,
      Array.filter((item) => !item.baseline && item.selection.eligibleRuns > 0),
      Array.map((item) => item.deploymentId),
    )
    const selectionTruncated = assessed.some((item) => item.selection.truncated)
    const receiptCohort =
      observedAfter.length === 0
        ? null
        : classifyReceiptCohort({
            deploymentIds: observedAfter,
            latestDeploymentIds: latestIds,
            scanTruncated: recent.truncated || selectionTruncated,
          })
    const supporting = assessed.flatMap((item) =>
      item.supporting ? [item.supporting] : [],
    )
    const contrary = assessed.flatMap((item) =>
      item.contrary ? [item.contrary] : [],
    )
    const violated = Array.findFirst(
      contrary,
      (item) => item.claim.verdict === "violated" && item.cohort === "after",
    )
    const challenged = Array.findFirst(
      contrary,
      (item) => item.claim.reason === "different-change",
    )
    const counterexample = Option.getOrNull(violated)
    const claim = Option.match(violated, {
      onSome: (item) => item.claim,
      onNone: () =>
        Option.match(challenged, {
          onSome: (item) => item.claim,
          onNone: () => null,
        }),
    })
    const waiting =
      now < Date.parse(after.startedBefore) + input.maturityDelayMs
    return {
      ...empty,
      status: waiting ? ("waiting" as const) : ("inconclusive" as const),
      reason: waiting
        ? ("waiting-for-mature-traffic" as const)
        : ("missing-compatible-population" as const),
      supporting,
      contrary,
      counterexample,
      claim,
      nextAction:
        Option.isSome(violated) || Option.isSome(challenged)
          ? ("investigate" as const)
          : ("none" as const),
      experienceReassessment: {
        ...empty.experienceReassessment,
        status: Option.isSome(violated)
          ? ("investigate" as const)
          : Option.isSome(challenged)
            ? ("look-alike" as const)
            : ("unsupported" as const),
      },
      receiptCohort,
      revisionClassNote: revisionClassNote(recent.truncated),
      selectionTruncated,
    }
  },
)
