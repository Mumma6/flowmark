import {
  CoverageAssessmentInputSchema,
  assessLiveCoverage,
  RuntimeQuestionSchema,
  RuntimeProbeReferenceSchema,
  questionProbeIds,
} from "@flowmarkdev/core"
import { Array, Clock, Effect, Schema } from "effect"
import { InvalidInput } from "../../../errors.js"
import type { ProjectReader } from "../models/project-reader.js"
import { GetProjectWorkflowData } from "./get-project-workflow-data.js"
import {
  classifyQuestionObservationPage,
  questionProbeSitesDeclared,
} from "./select-question-evidence.js"

export const StoredCoverageInputSchema = Schema.Struct({
  evidenceScope: Schema.optional(
    Schema.Struct({
      question: RuntimeQuestionSchema,
      bindingId: RuntimeProbeReferenceSchema.fields.bindingId,
      deploymentId: RuntimeProbeReferenceSchema.fields.deploymentId,
    }),
  ),
  questionId: CoverageAssessmentInputSchema.fields.questionId,
  questionRevision: CoverageAssessmentInputSchema.fields.questionRevision,
  release: CoverageAssessmentInputSchema.fields.release,
  behaviorRevision: CoverageAssessmentInputSchema.fields.behaviorRevision,
  environment: CoverageAssessmentInputSchema.fields.environment,
  provenance: CoverageAssessmentInputSchema.fields.provenance,
  populationSource: CoverageAssessmentInputSchema.fields.populationSource,
  window: CoverageAssessmentInputSchema.fields.window,
  maturityDelayMs: CoverageAssessmentInputSchema.fields.maturityDelayMs,
  observedAt: CoverageAssessmentInputSchema.fields.observedAt,
  supportExpiresAt: CoverageAssessmentInputSchema.fields.supportExpiresAt,
  sampling: CoverageAssessmentInputSchema.fields.sampling,
  join: CoverageAssessmentInputSchema.fields.join,
  drilldownLimit: CoverageAssessmentInputSchema.fields.drilldownLimit,
  permittedHandles: CoverageAssessmentInputSchema.fields.permittedHandles,
  population: CoverageAssessmentInputSchema.fields.population,
})

export const assessCoverage = Effect.fn("assessCoverage")(function* (
  reader: ProjectReader,
  raw: unknown,
  receipt?: { readonly bindingId: string; readonly deploymentId: string },
) {
  const decoded = yield* Schema.decodeUnknownEffect(StoredCoverageInputSchema, {
    onExcessProperty: "error",
  })(raw).pipe(
    Effect.mapError(
      () =>
        new InvalidInput({
          cause:
            "Coverage requires an independent population and rejects caller verdicts.",
        }),
    ),
  )
  const now = yield* Clock.currentTimeMillis
  const input = { ...decoded, observedAt: new Date(now).toISOString() }
  const reads = yield* GetProjectWorkflowData
  const scope = input.evidenceScope
  // Authenticate legacy requests before returning their explicit scope limitation.
  if (!scope) {
    yield* reads.coverageObservations(reader, {
      ...receipt,
      environment: input.environment,
      artifactDigest: input.release,
      behaviorRevision: input.behaviorRevision,
      startedAt: input.window.start,
      endedAt: input.window.end,
    })
    return assessLiveCoverage({
      ...input,
      join: "unsupported",
      discovery: "unknown",
      readiness: "unknown",
      deliveries: [],
      stored: [],
    })
  }
  const { question, bindingId, deploymentId } = scope
  if (
    question.id !== input.questionId ||
    question.revision !== input.questionRevision ||
    question.behaviorRevision !== input.behaviorRevision ||
    question.excludedReason ||
    (receipt &&
      (receipt.bindingId !== bindingId ||
        receipt.deploymentId !== deploymentId))
  ) {
    return yield* new InvalidInput({
      cause: "Coverage question and deployment scope disagree.",
    })
  }
  const { mappings } = yield* reads.artifactMappings(reader, {
    repository: question.scope.repository,
    environment: input.environment,
    receipt: { bindingId, deploymentId },
  })
  const mapping = mappings.find(
    (item) =>
      item.bindingId === bindingId &&
      item.deploymentId === deploymentId &&
      item.environment === input.environment &&
      item.service === question.scope.service &&
      item.manifest.repository === question.scope.repository &&
      item.manifest.artifactDigest === input.release,
  )
  if (
    !mapping ||
    !questionProbeSitesDeclared(mapping, question) ||
    mapping.manifest.questionRevisions?.some(
      (entry) =>
        entry.id === question.id && entry.revision !== question.revision,
    )
  ) {
    return assessLiveCoverage({
      ...input,
      join: "unsupported",
      discovery: "unknown",
      readiness: "unknown",
      deliveries: [],
      stored: [],
    })
  }
  const page = yield* reads.listRuns(reader, {
    namespace: "application",
    workflow: question.scope.workflow,
    startedAfter: input.window.start,
    startedBefore: input.window.end,
    executionSelector: {
      bindingId,
      deploymentId,
      artifactDigest: input.release,
      behaviorId: question.behaviorId,
    },
    limit: 25,
  })
  const cases = yield* Effect.forEach(
    page.runs,
    (run) =>
      Effect.gen(function* () {
        const events = yield* reads.runEventPage(reader, {
          runId: run.id,
          observationsOnly: true,
          limit: 25,
        })
        const scopedEvents = events.events.filter((event) => {
          const stored = event.runtimeObservation
          return (
            stored?.binding.status === "bound" &&
            stored.binding.behaviorId === question.behaviorId &&
            stored.observation.probe?.bindingId === bindingId &&
            stored.observation.probe.deploymentId === deploymentId &&
            stored.observation.probe.artifactDigest === input.release
          )
        })
        const inWindow = scopedEvents.every(
          (event) =>
            Date.parse(event.timestamp) >= Date.parse(input.window.start) &&
            Date.parse(event.timestamp) < Date.parse(input.window.end),
        )
        const classification = classifyQuestionObservationPage(
          inWindow ? events : { ...events, events: [] },
          mapping,
          question,
        )
        const firstProbe = questionProbeIds(question)[0]
        const first = scopedEvents.find(
          (event) =>
            event.runtimeObservation?.observation.probe?.probeId === firstProbe,
        )
        const observation = first?.runtimeObservation?.observation
        const reference =
          observation?.kind === "observation"
            ? observation.references.find(
                (ref) =>
                  ref.kind === "change" &&
                  ref.namespace === question.changeNamespace,
              )
            : undefined
        const loss = scopedEvents.find(
          (event) => event.runtimeObservation?.observation.kind === "loss",
        )
        return {
          truncated:
            events.nextCursor !== null ||
            events.totalEvents !== events.events.length,
          stored: [
            ...(classification.kind === "observed" && reference && first
              ? [
                  {
                    eventId: first.id,
                    handle: reference.digest,
                    kind: "observation" as const,
                    artifactDigest: input.release,
                    environment: input.environment,
                    behaviorRevision: input.behaviorRevision,
                    occurredAt: first.timestamp,
                  },
                ]
              : []),
            ...(loss
              ? [
                  {
                    eventId: loss.id,
                    handle: null,
                    kind: "loss" as const,
                    artifactDigest: input.release,
                    environment: input.environment,
                    behaviorRevision: input.behaviorRevision,
                    occurredAt: loss.timestamp,
                  },
                ]
              : []),
          ],
        }
      }),
    { concurrency: 2 },
  )
  const stored = {
    events: Array.flatMap(cases, (item) => item.stored),
    truncated:
      page.nextCursor !== null ||
      page.total > page.runs.length ||
      cases.some((item) => item.truncated),
  }
  // Discovery reconciliation and fixture checks currently have no persisted result.
  // Their absence cannot establish matched discovery or verified readiness.
  return assessLiveCoverage({
    ...input,
    discovery: "unknown",
    readiness: "unknown",
    deliveries: [],
    stored: stored.events,
    storedTruncated: stored.truncated,
  })
})
