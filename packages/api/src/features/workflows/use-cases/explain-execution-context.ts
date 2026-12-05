import {
  questionProbeIds,
  type ArtifactMappingScope,
  type DeployedArtifactMapping,
  type RuntimeProbeReference,
  type RuntimeQuestion,
} from "@flowmarkdev/core"
import { Array, Cache, Effect, Match, Option } from "effect"
import {
  rankChangeMappings,
  type ChangeContext,
} from "../models/change-matching.js"
import type { ProjectReader } from "../models/project-reader.js"
import {
  classifyObservedCase,
  classifyQuestionEvidence,
  type ObservedCaseClass,
} from "../models/revision-class.js"
import type { RunInvestigationSummary } from "../models/runs.js"
import { relateClaim } from "../rules/claim-relation.js"
import { assessReviewedLessons } from "./assess-reviewed-lessons.js"
import { GetProjectWorkflowData } from "./get-project-workflow-data.js"
import {
  QUESTION_EVENT_LIMIT,
  classifyQuestionObservationPage,
  questionProbeSitesDeclared,
} from "./select-question-evidence.js"

const sameReceipt = (
  left: Pick<RuntimeProbeReference, "bindingId" | "deploymentId">,
  right: Pick<RuntimeProbeReference, "bindingId" | "deploymentId">,
) =>
  left.bindingId === right.bindingId && left.deploymentId === right.deploymentId

const unknownMapping: ObservedCaseClass = {
  revisionClasses: ["mapping-uncertain"],
  behaviorClaim: null,
}

export const explainExecutionContext = Effect.fn("explainExecutionContext")(
  function* (input: {
    readonly reader: ProjectReader
    readonly projectId: string
    readonly citationSecret: string
    readonly summary: RunInvestigationSummary
    readonly change: ChangeContext
    readonly environment?: string
    readonly question?: RuntimeQuestion
  }) {
    const { reader, summary, change, question } = input
    const reads = yield* GetProjectWorkflowData
    const { probes, truncated: bindingScanTruncated } =
      yield* reads.runArtifactProbes(reader, summary.id)
    const hasChangeSource = Boolean(
      change.diff ||
      change.files?.length ||
      change.symbols?.length ||
      change.ticket?.trim() ||
      change.plan?.trim(),
    )
    const histories = yield* Cache.make({
      capacity: 50,
      lookup: (scope: ArtifactMappingScope) =>
        reads.artifactMappings(reader, scope).pipe(
          Effect.map((history) => ({
            ...history,
            candidates:
              hasChangeSource && !scope.receipt
                ? rankChangeMappings(change, history.mappings).candidates
                : [],
          })),
        ),
    })
    const resolved = yield* Effect.forEach(
      probes,
      Effect.fn("explainExecutionContext.resolveProbe")(function* ({
        reference,
        repository,
        environment,
        manifestDigest,
      }) {
        const identity = { ...reference, repository, environment }
        if (
          repository === null ||
          (input.environment !== undefined && input.environment !== environment)
        ) {
          return { binding: { ...identity, ...unknownMapping }, match: null }
        }
        const { mappings, truncated, candidates } = yield* Cache.get(
          histories,
          {
            repository,
            environment: input.environment,
          },
        )
        const sameArtifact = (mapping: DeployedArtifactMapping) =>
          sameReceipt(mapping, reference) &&
          mapping.environment === environment &&
          mapping.manifestDigest === manifestDigest &&
          mapping.manifest.artifactDigest === reference.artifactDigest
        const recent = mappings.find(sameArtifact)
        const deployment =
          recent ??
          (yield* Cache.get(histories, {
            repository,
            environment,
            receipt: {
              bindingId: reference.bindingId,
              deploymentId: reference.deploymentId,
            },
          })).mappings.find(sameArtifact)
        const probe = deployment?.manifest.probes.find(
          ({ probeId }) => probeId === reference.probeId,
        )
        if (!deployment || !probe || probe.location.kind !== "source") {
          return { binding: { ...identity, ...unknownMapping }, match: null }
        }
        const ranked = candidates.find(
          (candidate) =>
            sameReceipt(candidate.deployment, deployment) &&
            candidate.probe.probeId === probe.probeId,
        )
        const strength = hasChangeSource
          ? (ranked?.strength ?? "ambiguous")
          : "exact"
        const otherRevision =
          change.revision !== undefined &&
          change.revision !== deployment.manifest.revision
        const missingReceiptHistory =
          truncated &&
          !mappings.some(({ bindingId }) => bindingId === deployment.bindingId)
        const classification = missingReceiptHistory
          ? unknownMapping
          : classifyObservedCase({
              deployment,
              probe,
              mappings,
              diff: change.diff,
              matchReason:
                ranked?.reason ??
                (hasChangeSource ? "lexical" : "file-and-symbol"),
              strength,
              otherRevision,
            })
        return {
          binding: {
            ...identity,
            revision: deployment.manifest.revision,
            behaviorId: probe.behaviorId,
            ...classification,
          },
          match: {
            deployment,
            probe: { ...probe, location: probe.location },
            mappings,
            truncated,
            missingReceiptHistory,
            strength: missingReceiptHistory ? ("ambiguous" as const) : strength,
            otherRevision,
          },
        }
      }),
    )
    const matches = Array.getSomes(
      Array.map(resolved, ({ match }) => Option.fromNullOr(match)),
    )
    const mappings = Array.dedupeWith<DeployedArtifactMapping>(
      Array.flatMap(matches, ({ mappings }) => mappings),
      sameReceipt,
    ).sort((left, right) => right.receivedAt.localeCompare(left.receivedAt))
    const lessons = yield* assessReviewedLessons({
      reader,
      projectId: input.projectId,
      citationSecret: input.citationSecret,
      change: hasChangeSource
        ? change
        : {
            ...change,
            files: Array.map(matches, ({ probe }) => probe.location.path),
            symbols: Array.map(matches, ({ probe }) => probe.location.symbol),
          },
      candidates: matches,
      mappings,
    })
    const questionMatches =
      question &&
      !question.excludedReason &&
      question.scope.workflow === summary.workflow
        ? Array.dedupeWith<(typeof matches)[number]>(
            Array.filter(
              matches,
              ({ deployment, probe }) =>
                deployment.manifest.repository === question.scope.repository &&
                deployment.service === question.scope.service &&
                questionProbeIds(question).includes(probe.probeId) &&
                questionProbeSitesDeclared(deployment, question),
            ),
            (left, right) => sameReceipt(left.deployment, right.deployment),
          )
        : []
    const questionPage =
      questionMatches.length > 0
        ? yield* reads.runEventPage(reader, {
            runId: summary.id,
            observationsOnly: true,
            limit: QUESTION_EVENT_LIMIT,
          })
        : null
    const questionCases =
      question && questionPage
        ? Array.map(
            questionMatches,
            ({ deployment, mappings, missingReceiptHistory }) => {
              const classification = classifyQuestionObservationPage(
                questionPage,
                deployment,
                question,
              )
              return {
                bindingId: deployment.bindingId,
                deploymentId: deployment.deploymentId,
                ...(missingReceiptHistory
                  ? unknownMapping
                  : classifyQuestionEvidence({
                      deployment,
                      mappings,
                      probeIds: questionProbeIds(question),
                      diff: change.diff,
                      requestedRevision: change.revision,
                    })),
                ...Match.value(classification).pipe(
                  Match.when(
                    { kind: "observed" },
                    ({ distinction, reason, eventIds }) => ({
                      status: "observed" as const,
                      distinction,
                      reason,
                      eventIds,
                      claim: relateClaim({
                        predicate: question.predicate,
                        distinction,
                        runCompleted: summary.status === "Completed",
                        prohibitedHandlingObserved: false,
                      }),
                      selection:
                        distinction === "same-change"
                          ? ("supporting" as const)
                          : ("contrary" as const),
                    }),
                  ),
                  Match.when({ kind: "inconclusive" }, ({ reason }) => ({
                    status: "unavailable" as const,
                    reason,
                  })),
                  Match.when({ kind: "truncated-event-page" }, () => ({
                    status: "unavailable" as const,
                    reason: "observation-scan-truncated",
                  })),
                  Match.when({ kind: "skip" }, () => ({
                    status: "unavailable" as const,
                    reason: "missing-observation",
                  })),
                  Match.exhaustive,
                ),
              }
            },
          )
        : []
    return {
      status: probes.length === 0 ? ("unbound" as const) : ("bound" as const),
      diffSupplied: change.diff !== undefined,
      questionSupplied: question !== undefined,
      bindings: Array.map(resolved, ({ binding }) => binding),
      bindingScanTruncated,
      deploymentScanTruncated: matches.some(({ truncated }) => truncated),
      lessons: lessons.items,
      lessonsTruncated: lessons.truncated,
      questionEvidence: question
        ? {
            questionId: question.id,
            questionRevision: question.revision,
            status: questionCases.some(({ status }) => status === "observed")
              ? "observed"
              : "unavailable",
            cases: questionCases,
          }
        : null,
    }
  },
)
