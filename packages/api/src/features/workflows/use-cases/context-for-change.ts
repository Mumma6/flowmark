import {
  type DeployedArtifactMapping,
  type RuntimeQuestion,
  RuntimeQuestionSchema,
  questionProbeIds,
} from "@flowmarkdev/core"
import { Array, Data, Effect, Option, Result, Schema } from "effect"
import { InvalidInput } from "../../../errors.js"
import type { ProjectReader } from "../models/project-reader.js"
import { rankChangeMappings } from "../models/change-matching.js"
import {
  classifyObservedCase,
  classifyQuestionEvidence,
  revisionClassNote,
} from "../models/revision-class.js"
import { GetProjectWorkflowData } from "./get-project-workflow-data.js"
import {
  ChangeDecisionInputSchema,
  readChangeDecision,
} from "./read-change-decision.js"
import { relateClaim } from "../rules/claim-relation.js"
import { assessReviewedLessons } from "./assess-reviewed-lessons.js"
import {
  sealQuestionCaseCitation,
  sealRuntimeCitation,
} from "./runtime-citations.js"
import {
  selectQuestionEvidence,
  type SelectedQuestionCase,
} from "./select-question-evidence.js"

export class ChangeEvidenceReadError extends Data.TaggedError(
  "ChangeEvidenceReadError",
)<{ readonly reason: string }> {}

const boundedString = (maxLength: number) =>
  Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(maxLength))

export const ContextForChangeSchema = Schema.Struct({
  version: Schema.Literal(1),
  projectId: Schema.String.check(Schema.isUUID()),
  repository: Schema.String.check(
    Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}$/),
  ),
  environment: Schema.optional(boundedString(80)),
  startedAfter: boundedString(40),
  startedBefore: boundedString(40),
  revision: Schema.optional(
    Schema.String.check(Schema.isPattern(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/)),
  ),
  ticket: Schema.optional(boundedString(2000)),
  plan: Schema.optional(boundedString(2000)),
  diff: Schema.optional(boundedString(12000)),
  files: Schema.optional(
    Schema.Array(boundedString(512)).check(Schema.isMaxLength(20)),
  ),
  symbols: Schema.optional(
    Schema.Array(boundedString(256)).check(Schema.isMaxLength(20)),
  ),
  question: Schema.optional(RuntimeQuestionSchema),
}).check(
  Schema.makeFilter(({ ticket, plan, diff, files, symbols }) =>
    Boolean(
      ticket?.trim() ||
      plan?.trim() ||
      diff?.trim() ||
      files?.length ||
      symbols?.length,
    ),
  ),
)

export const ContextForChangeWithDecisionSchema =
  ContextForChangeSchema.mapFields(
    (fields) => ({
      ...fields,
      decision: Schema.optional(ChangeDecisionInputSchema),
    }),
    { unsafePreserveChecks: true },
  )

export type ChangeEvidenceInput = typeof ContextForChangeWithDecisionSchema.Type

type Candidate = ReturnType<typeof rankChangeMappings>["candidates"][number]

const deploymentForQuestion = (
  mappings: ReadonlyArray<DeployedArtifactMapping>,
  question: RuntimeQuestion,
  environment: string | undefined,
) => {
  const scoped = Array.filter(
    mappings,
    (deployment) =>
      deployment.manifest.repository === question.scope.repository &&
      deployment.service === question.scope.service &&
      (!environment || deployment.environment === environment),
  )
  return Option.orElse(
    Array.findFirst(scoped, (deployment) =>
      Array.every(questionProbeIds(question), (probeId) =>
        Array.some(
          deployment.manifest.probes,
          (probe) =>
            probe.probeId === probeId &&
            probe.location.kind === "source" &&
            probe.behaviorId === question.behaviorId &&
            probe.behaviorRevision === question.behaviorRevision,
        ),
      ),
    ),
    () => Array.head(scoped),
  )
}

const readCases = Effect.fn("ContextForChange.readCases")(function* (
  reader: ProjectReader,
  window: { readonly startedAfter: string; readonly startedBefore: string },
  { deployment: { bindingId, deploymentId, manifest }, probe }: Candidate,
) {
  const queries = yield* GetProjectWorkflowData
  const page = yield* queries.listRuns(reader, {
    ...window,
    namespace: "application",
    executionSelector: {
      bindingId,
      deploymentId,
      artifactDigest: manifest.artifactDigest,
      probeId: probe.probeId,
    },
    limit: 4,
  })
  const cases = yield* Effect.forEach(
    page.runs,
    (run) =>
      Effect.gen(function* () {
        const observed = yield* queries.runEventPage(reader, {
          runId: run.id,
          observationsOnly: true,
          limit: 12,
        })
        const events = observed.events.filter(
          ({ runtimeObservation }) =>
            runtimeObservation?.binding.status === "bound" &&
            runtimeObservation.observation.probe?.bindingId === bindingId &&
            runtimeObservation.observation.probe?.deploymentId ===
              deploymentId &&
            runtimeObservation.observation.probe?.probeId === probe.probeId,
        )
        const envelopesByChange = new Map<string, Set<string>>()
        Array.forEach(events, ({ runtimeObservation }) => {
          const observation = runtimeObservation?.observation
          if (observation?.kind !== "observation") {
            return
          }
          const changes = observation.references.filter(
            ({ kind }) => kind === "change",
          )
          const envelopes = observation.references.filter(
            ({ kind }) => kind === "envelope",
          )
          if (changes.length !== 1 || envelopes.length !== 1) {
            return
          }
          const [change] = changes
          const [envelope] = envelopes
          if (!change || !envelope) {
            return
          }
          const identity = JSON.stringify([change.namespace, change.digest])
          const deliveries =
            envelopesByChange.get(identity) ?? new Set<string>()
          deliveries.add(JSON.stringify([envelope.namespace, envelope.digest]))
          envelopesByChange.set(identity, deliveries)
        })
        const multipleEnvelopes = Array.some(
          Array.fromIterable(envelopesByChange.values()),
          (envelopes) => envelopes.size > 1,
        )
        return {
          runId: run.id,
          startedAt: run.startedAt,
          status: run.status,
          outcome: run.outcome ?? null,
          eventIds: events.map(({ id }) => id),
          observedShape: multipleEnvelopes
            ? "multiple-envelopes-for-one-change"
            : "sampled-execution",
          evidencePageTruncated: observed.nextCursor !== null,
        }
      }),
    { concurrency: 2 },
  )
  return {
    cases: cases.filter(({ eventIds }) => eventIds.length > 0),
    total: page.total,
  }
})

/** Transport-neutral assembly; authorized reads remain the authority for every case. */
export const contextForChange = Effect.fn("ContextForChange.assemble")(
  function* (
    reader: ProjectReader,
    input: ChangeEvidenceInput,
    dependencies: {
      readonly citationSecret: Effect.Effect<string, ChangeEvidenceReadError>
      readonly citationHref: (handle: string) => string
    },
  ) {
    if (!("projectId" in reader) || reader.projectId !== input.projectId) {
      return yield* new InvalidInput({
        cause: "The reader must be scoped to the requested project.",
      })
    }
    if (
      input.question &&
      input.question.scope.repository !== input.repository
    ) {
      return yield* new InvalidInput({
        cause:
          "The supplied question repository must match the authorized repository.",
      })
    }
    const queries = yield* GetProjectWorkflowData
    const scope = {
      repository: input.repository,
      environment: input.environment,
    }
    const { mappings, truncated } = yield* queries.artifactMappings(
      reader,
      scope,
    )
    const ranked = rankChangeMappings(input, mappings)
    const citationSecret = yield* dependencies.citationSecret
    const window = {
      startedAfter: input.startedAfter,
      startedBefore: input.startedBefore,
    }
    const lessons = yield* assessReviewedLessons({
      reader,
      projectId: input.projectId,
      citationSecret,
      change: input,
      candidates: ranked.candidates,
      mappings,
    }).pipe(
      Effect.mapError(
        () =>
          new ChangeEvidenceReadError({
            reason: "Reviewed lessons could not be read.",
          }),
      ),
    )
    const candidates = yield* Effect.forEach(ranked.candidates, (candidate) =>
      Effect.gen(function* () {
        const { deployment, probe, strength, reason, terms, otherRevision } =
          candidate
        const sampled =
          probe.location.kind === "source"
            ? yield* readCases(
                reader,
                {
                  startedAfter: input.startedAfter,
                  startedBefore: input.startedBefore,
                },
                candidate,
              )
            : { cases: [], total: 0 }
        const ordinary = sampled.cases.find(
          ({ observedShape }) => observedShape === "sampled-execution",
        )
        const contrast = sampled.cases.find(
          (item) =>
            item.observedShape === "multiple-envelopes-for-one-change" ||
            (ordinary !== undefined &&
              (item.outcome !== ordinary.outcome ||
                item.status !== ordinary.status)),
        )
        const observedClass = classifyObservedCase({
          deployment,
          probe,
          mappings,
          diff: input.diff,
          matchReason: reason,
          strength,
          otherRevision,
        })
        const examples = [
          ...(ordinary
            ? [
                {
                  ...ordinary,
                  selection: "representative" as const,
                  ...observedClass,
                },
              ]
            : []),
          ...(contrast
            ? [
                {
                  ...contrast,
                  selection: "contrasting" as const,
                  ...observedClass,
                },
              ]
            : []),
        ]
        const sampleIncomplete =
          sampled.total > sampled.cases.length ||
          sampled.cases.some(
            ({ evidencePageTruncated }) => evidencePageTruncated,
          )
        const lessonIds = Array.filterMap(lessons.items, (lesson) =>
          lesson.bindingId === deployment.bindingId &&
          lesson.deploymentId === deployment.deploymentId &&
          lesson.probeId === probe.probeId
            ? Result.succeed(lesson.id)
            : Result.fail(undefined),
        )
        const citation =
          examples.length === 0
            ? null
            : dependencies.citationHref(
                sealRuntimeCitation(citationSecret, {
                  projectId: input.projectId,
                  repository: deployment.manifest.repository,
                  revisionClasses: observedClass.revisionClasses,
                  probe: {
                    bindingId: deployment.bindingId,
                    deploymentId: deployment.deploymentId,
                    artifactDigest: deployment.manifest.artifactDigest,
                    probeId: probe.probeId,
                  },
                  revision: deployment.manifest.revision,
                  environment: deployment.environment,
                  startedAfter: input.startedAfter,
                  startedBefore: input.startedBefore,
                  asOf: Date.now(),
                  matchedRuns: sampled.total,
                  sampleIncomplete,
                  ...(lessonIds.length > 0 ? { lessonIds } : {}),
                  examples: examples.map(
                    ({
                      runId,
                      startedAt,
                      status,
                      outcome,
                      selection,
                      eventIds,
                    }) => ({
                      runId,
                      startedAt,
                      status,
                      outcome,
                      selection,
                      eventIds,
                    }),
                  ),
                }),
              )
        return {
          citation,
          behaviorId: probe.behaviorId,
          behaviorRevision: probe.behaviorRevision,
          probeId: probe.probeId,
          source:
            probe.location.kind === "ambiguous"
              ? {
                  kind: "ambiguous",
                  candidateCount: probe.location.candidates.length,
                  examples: probe.location.candidates.slice(0, 2),
                }
              : probe.location,
          match: { strength, reason, terms, otherRevision },
          deployment: {
            environment: deployment.environment,
            service: deployment.service,
            revision: deployment.manifest.revision,
            artifactDigest: deployment.manifest.artifactDigest,
            bindingId: deployment.bindingId,
            deploymentId: deployment.deploymentId,
          },
          matchedRuns: sampled.total,
          sampleIncomplete,
          lessonIds,
          examples,
        }
      }),
    )
    const observedArtifacts = new Set(
      Array.map(
        Array.filter(candidates, ({ matchedRuns }) => matchedRuns > 0),
        ({ deployment }) => deployment.artifactDigest,
      ),
    )
    let resolvedQuestionEvidence: Record<string, unknown> | null = null
    if (input.question) {
      const question = input.question
      if (question.excludedReason) {
        resolvedQuestionEvidence = {
          questionId: question.id,
          questionRevision: question.revision,
          predicate: question.predicate,
          status: "unavailable",
          choices: question.choices,
          sameChange: null,
          differentChange: null,
          gap: {
            reason: question.excludedReason,
            recommendedAction: "reuse-or-investigate",
          },
          selection: null,
        }
      } else {
        const deployment = deploymentForQuestion(
          mappings,
          question,
          input.environment,
        ).pipe(Option.getOrNull)
        if (!deployment) {
          resolvedQuestionEvidence = {
            questionId: question.id,
            questionRevision: question.revision,
            predicate: question.predicate,
            status: "unavailable",
            choices: question.choices,
            sameChange: null,
            differentChange: null,
            gap: {
              reason: "deployment-receipt-missing",
              recommendedAction: "wait-or-add-observation",
            },
            selection: null,
          }
        } else {
          const selected = yield* selectQuestionEvidence(
            reader,
            {
              startedAfter: input.startedAfter,
              startedBefore: input.startedBefore,
            },
            deployment,
            question,
          ).pipe(
            Effect.catchTags({
              PersistenceError: () =>
                Effect.fail(
                  new ChangeEvidenceReadError({
                    reason: "Runtime context could not be read.",
                  }),
                ),
              Unauthorized: () =>
                Effect.fail(
                  new ChangeEvidenceReadError({
                    reason: "Runtime context could not be read.",
                  }),
                ),
              InvalidInput: () =>
                Effect.fail(
                  new InvalidInput({
                    cause: "Runtime context could not be read.",
                  }),
                ),
            }),
          )
          const questionClass = classifyQuestionEvidence({
            deployment,
            mappings,
            probeIds: questionProbeIds(question),
            diff: input.diff,
            requestedRevision: input.revision,
          })
          const attachCitation = (item: SelectedQuestionCase | null) =>
            item === null
              ? null
              : {
                  ...item,
                  ...questionClass,
                  claim: relateClaim({
                    predicate: question.predicate,
                    distinction: item.distinction,
                    runCompleted: item.status === "Completed",
                    prohibitedHandlingObserved: false,
                  }),
                  selection:
                    item.distinction === "same-change"
                      ? ("supporting" as const)
                      : ("contrary" as const),
                  citation: dependencies.citationHref(
                    sealQuestionCaseCitation(
                      citationSecret,
                      input.projectId,
                      question,
                      selected,
                      window,
                      item,
                      questionClass,
                      Array.map(
                        Array.filter(
                          lessons.items,
                          (lesson) =>
                            lesson.bindingId ===
                              selected.deployment.bindingId &&
                            lesson.deploymentId ===
                              selected.deployment.deploymentId &&
                            questionProbeIds(question).includes(lesson.probeId),
                        ),
                        ({ id }) => id,
                      ),
                    ),
                  ),
                }
          resolvedQuestionEvidence = {
            questionId: question.id,
            questionRevision: question.revision,
            predicate: question.predicate,
            status:
              selected.sameChange !== null && selected.differentChange !== null
                ? "answered"
                : selected.sameChange !== null ||
                    selected.differentChange !== null
                  ? "partial"
                  : "unavailable",
            choices: question.choices,
            sameChange: attachCitation(selected.sameChange),
            differentChange: attachCitation(selected.differentChange),
            gap: selected.gap,
            selection: {
              ...selected.selection,
              description: `Counts and examples stop at ${selected.selection.scanLimit} examined runs. They do not establish prevalence, and a missing confirmation inside that scan does not establish that no confirmation exists beyond it.`,
            },
          }
        }
      }
    }
    const decision =
      input.decision &&
      (yield* readChangeDecision({
        reader,
        projectId: input.projectId,
        repository: input.repository,
        environment: input.environment,
        change: input,
        request: input.decision,
        mappings,
        truncated,
        citationSecret,
        citationHref: dependencies.citationHref,
      }))
    return {
      tool: "context_for_change",
      version: input.version,
      projectId: input.projectId,
      scope: {
        ...scope,
        startedAfter: input.startedAfter,
        startedBefore: input.startedBefore,
        revision: input.revision,
      },
      status:
        observedArtifacts.size > 1
          ? "mixed-artifacts"
          : observedArtifacts.size === 1
            ? "observed"
            : "no-observed-cases",
      candidates,
      lessons: lessons.items,
      lessonsTruncated: lessons.truncated,
      questionEvidence: resolvedQuestionEvidence,
      ...(decision && { decision }),
      uncertainty: {
        deploymentScanTruncated: truncated,
        candidateListTruncated: ranked.truncated,
        requestedRevisionSeen:
          input.revision === undefined
            ? null
            : mappings.some(
                ({ manifest }) => manifest.revision === input.revision,
              ),
        description: [
          "Mappings identify candidates. Examples are a bounded sample of observed events and do not establish current traffic or the intended behavior.",
          revisionClassNote(truncated),
          "A different-change case names the assumption it challenges and stays citable. It does not retire applicable lesson advice. The check samples retained evidence within receipt and execution scan limits, independently of the requested examples window.",
        ].join(" "),
      },
    }
  },
)

export type ChangeEvidenceResult = Effect.Success<
  ReturnType<typeof contextForChange>
>
