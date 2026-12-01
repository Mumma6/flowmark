import { Array, Effect, Result, Struct } from "effect"
import { User } from "../models/project-reader.js"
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
    return {
      ...selection,
      ...(lessons.length > 0 ? { lessons } : {}),
      examples: examples.map(({ events, ...example }) => ({
        ...example,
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
