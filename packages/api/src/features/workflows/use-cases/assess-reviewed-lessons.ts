import type {
  DeployedArtifactMapping,
  RuntimeQuestionEvidence,
} from "@flowmarkdev/core"
import { questionProbeIds } from "@flowmarkdev/core"
import { Cache, Effect, Option, Result } from "effect"
import type { ProjectReader } from "../models/project-reader.js"
import { reviewedLessons } from "../models/reviewed-lessons.js"
import { classifyQuestionEvidence } from "../models/revision-class.js"
import { relateClaim } from "../rules/claim-relation.js"
import { sealQuestionCaseCitation } from "./runtime-citations.js"
import { retainSupportedLessons } from "./retain-supported-lessons.js"
import { selectQuestionEvidence } from "./select-question-evidence.js"

export const assessReviewedLessons = Effect.fn("assessReviewedLessons")(
  function* (input: {
    readonly reader: ProjectReader
    readonly projectId: string
    readonly citationSecret: string
    readonly change: Parameters<typeof reviewedLessons>[0]
    readonly candidates: Parameters<typeof reviewedLessons>[1]
    readonly mappings: Parameters<typeof reviewedLessons>[2]
    readonly lessonIds?: readonly string[]
  }) {
    const supportedMappings = yield* retainSupportedLessons(
      input.reader,
      input.projectId,
      input.citationSecret,
      input.mappings,
    )
    const supportedCandidates = input.candidates.map((candidate) => ({
      ...candidate,
      deployment:
        supportedMappings.find(
          (mapping) =>
            mapping.bindingId === candidate.deployment.bindingId &&
            mapping.deploymentId === candidate.deployment.deploymentId,
        ) ?? candidate.deployment,
    }))
    const { items, truncated } = reviewedLessons(
      input.change,
      supportedCandidates,
      supportedMappings,
      input.lessonIds,
    )
    // Changing the examples window cannot make a retained contrary case disappear.
    const evidenceWindow = {
      startedAfter: "1970-01-01T00:00:00.000Z",
      startedBefore: new Date().toISOString(),
    }
    const scans = yield* Cache.make({
      capacity: 60,
      lookup: ({
        deployment,
        question,
      }: {
        readonly deployment: DeployedArtifactMapping
        readonly question: RuntimeQuestionEvidence
      }) =>
        selectQuestionEvidence(
          input.reader,
          evidenceWindow,
          deployment,
          question,
          "contrary-only",
        ),
    })
    const assessed = yield* Effect.forEach(
      items,
      Effect.fn("assessReviewedLesson")(function* (item) {
        const { lesson, deployment, laterReceipts } = item
        const question =
          lesson.question?.scope.service === deployment.service
            ? lesson.question
            : undefined
        const contradiction =
          question && laterReceipts.length > 0
            ? yield* Effect.findFirstFilter(laterReceipts, (receipt) =>
                Cache.get(scans, { deployment: receipt, question }).pipe(
                  Effect.map((selection) =>
                    selection.differentChange === null
                      ? Result.fail(undefined)
                      : Result.succeed({
                          selection,
                          observed: selection.differentChange,
                        }),
                  ),
                ),
              )
            : Option.none()
        const illustrated = Option.match(contradiction, {
          onNone: () => null,
          onSome: ({ selection, observed }) => ({ selection, observed }),
        })
        const claim =
          question && illustrated
            ? relateClaim({
                predicate: question.predicate,
                distinction: illustrated.observed.distinction,
                runCompleted: illustrated.observed.status === "Completed",
                prohibitedHandlingObserved: false,
              })
            : null
        const illustratedCitation =
          question && illustrated
            ? {
                kind: "citation" as const,
                handle: sealQuestionCaseCitation(
                  input.citationSecret,
                  input.projectId,
                  question,
                  illustrated.selection,
                  evidenceWindow,
                  illustrated.observed,
                  classifyQuestionEvidence({
                    deployment: illustrated.selection.deployment,
                    mappings: input.mappings,
                    probeIds: questionProbeIds(question),
                  }),
                ),
              }
            : null
        const relatedEvidence =
          claim?.verdict === "no-violation" ? illustratedCitation : null
        const contradictingEvidence =
          claim?.verdict === "violated" ? illustratedCitation : null
        const staleReason = item.staleReason
        const status = staleReason
          ? ("stale" as const)
          : item.status === "reviewed-constraint" &&
              !question &&
              laterReceipts.length > 0
            ? ("question-unavailable" as const)
            : item.status
        return {
          id: lesson.id,
          revision: lesson.revision,
          status,
          statement: status === "reviewed-constraint" ? lesson.statement : null,
          staleReason,
          claim,
          relatedEvidence,
          contradictingEvidence,
          test: lesson.test,
          questionId: lesson.questionId,
          questionRevision: lesson.questionRevision,
          evidence: lesson.evidence,
          sourceRevision: lesson.sourceRevision,
          manifestRevision: deployment.manifest.revision,
          bindingId: deployment.bindingId,
          deploymentId: deployment.deploymentId,
          probeId: lesson.probeId,
          matchReason: item.matchReason,
        }
      }),
    )
    return { items: assessed, truncated }
  },
)
