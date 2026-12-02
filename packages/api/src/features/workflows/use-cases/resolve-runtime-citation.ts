import { Array, Effect, Option, Result, Struct } from "effect"
import { User } from "../models/project-reader.js"
import { classifyQuestionDistinction } from "../rules/assess-question-fixture.js"
import {
  questionCitationExplanation,
  unresolvedPinnedCitation,
} from "../rules/question-citation-explanation.js"
import { assessReviewedLessons } from "./assess-reviewed-lessons.js"
import { GetProjectWorkflowData } from "./get-project-workflow-data.js"
import { readRuntimeCitation } from "./runtime-citations.js"

export const resolveRuntimeCitation = Effect.fn("resolveRuntimeCitation")(
  function* (userId: string, secret: string, handle: string, now = Date.now()) {
    const opened = yield* readRuntimeCitation(
      secret,
      handle,
      (projectId) => User({ userId, projectId }),
      now,
    )
    if (opened.status !== "exact") {
      return opened
    }
    const { projectId, repository, examples, ...selection } = Struct.omit(
      opened,
      ["question"],
    )
    const lessons = yield* Effect.gen(function* () {
      if (!repository || !selection.lessonIds?.length) {
        return []
      }
      const reader = User({ userId, projectId })
      const reads = yield* GetProjectWorkflowData
      const scope = { repository, environment: selection.environment }
      const { bindingId, deploymentId, artifactDigest, probeId } =
        selection.probe
      const receipt = { bindingId, deploymentId }
      const { mappings, truncated } = yield* reads.artifactMappings(
        reader,
        scope,
      )
      const sameReceipt = (mapping: (typeof mappings)[number]) =>
        mapping.bindingId === bindingId &&
        mapping.deploymentId === deploymentId &&
        mapping.manifest.artifactDigest === artifactDigest &&
        mapping.manifest.revision === selection.revision
      const deployment =
        mappings.find(sameReceipt) ??
        (yield* reads.artifactMappings(reader, {
          ...scope,
          receipt,
        })).mappings.find(sameReceipt)
      if (!deployment) {
        return []
      }
      const candidates = Array.filterMap(
        deployment.manifest.probes,
        (probe) => {
          if (
            probe.location.kind !== "source" ||
            (probe.probeId !== probeId &&
              !selection.relatedProbeIds?.includes(probe.probeId))
          ) {
            return Result.fail(undefined)
          }
          return Result.succeed({
            deployment,
            probe: { ...probe, location: probe.location },
            strength:
              selection.revisionClasses?.includes("mapping-uncertain") ||
              (truncated &&
                !mappings.some(({ bindingId: peer }) => peer === bindingId))
                ? ("ambiguous" as const)
                : ("exact" as const),
            otherRevision: false,
          })
        },
      )
      const assessed = yield* assessReviewedLessons({
        reader,
        projectId,
        citationSecret: secret,
        candidates,
        mappings,
        lessonIds: selection.lessonIds,
        change: {
          files: candidates.map(({ probe }) => probe.location.path),
          symbols: candidates.map(({ probe }) => probe.location.symbol),
        },
      })
      return Array.map(
        assessed.items,
        ({ id, status, staleReason, statement, test, claim }) => ({
          id,
          status,
          staleReason,
          statement,
          test,
          challengedAssumption: claim?.challengedAssumption ?? null,
        }),
      )
    })
    const relationshipFor = (example: (typeof examples)[number]) => {
      const evidence = opened.question?.evidence
      if (!evidence) {
        return null
      }
      const observations = Array.map(
        example.events,
        (event) => event.runtimeObservation,
      )
      const bound = Array.findFirst(
        observations,
        (observation) => observation.binding.status === "bound",
      )
      if (Option.isNone(bound) || bound.value.binding.status !== "bound") {
        return unresolvedPinnedCitation(evidence.predicate)
      }
      const classified = classifyQuestionDistinction(
        observations,
        evidence,
        {
          bindingId: selection.probe.bindingId,
          deploymentId: selection.probe.deploymentId,
          artifactDigest: selection.probe.artifactDigest,
          sourceRevision: selection.revision,
          allowedChangeNamespaces: [evidence.changeNamespace],
          environment: selection.environment,
        },
        {
          manifestDigest: bound.value.binding.manifestDigest,
          environment: selection.environment,
        },
      )
      return classified.status === "observed"
        ? questionCitationExplanation({
            predicate: evidence.predicate,
            distinction: classified.distinction,
          })
        : unresolvedPinnedCitation(evidence.predicate)
    }
    return {
      ...selection,
      ...(opened.question
        ? {
            limitations: [
              "This is the original pinned selection, not a fresh sample.",
              ...(selection.sampleIncomplete
                ? ["The original sample was incomplete."]
                : []),
            ],
          }
        : {}),
      ...(lessons.length > 0 ? { lessons } : {}),
      examples: examples.map(({ events, ...example }) => ({
        ...example,
        relationship: relationshipFor({ ...example, events }),
        events: events.map(
          ({ runtimeObservation: { observation }, ...event }) => ({
            ...event,
            runtimeObservation: {
              observation:
                observation.kind === "loss"
                  ? { kind: "loss" as const, count: observation.count }
                  : { kind: "observation" as const },
            },
          }),
        ),
      })),
    }
  },
)
