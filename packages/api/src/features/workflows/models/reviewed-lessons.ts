import type { DeployedArtifactMapping, RuntimeLesson } from "@flowmarkdev/core"
import { Array, Match, Option, Result, pipe } from "effect"
import {
  diffTouchesPaths,
  type ChangeContext,
  type rankChangeMappings,
} from "./change-matching.js"

type Candidate = Pick<
  ReturnType<typeof rankChangeMappings>["candidates"][number],
  "deployment" | "probe" | "strength" | "otherRevision"
>
const lessonLimit = 5

const sameLessonRevision = (left: RuntimeLesson, right: RuntimeLesson) =>
  left.id === right.id &&
  left.revision === right.revision &&
  left.sourceRevision === right.sourceRevision &&
  left.questionRevision === right.questionRevision

export function reviewedLessons(
  change: ChangeContext,
  candidates: readonly Candidate[],
  mappings: readonly DeployedArtifactMapping[],
  lessonIds?: readonly string[],
) {
  const matches = Array.flatMap(candidates, (candidate) => {
    const { deployment, probe, strength, otherRevision } = candidate
    return Array.filterMap(deployment.manifest.lessons ?? [], (lesson) => {
      if (
        (lessonIds !== undefined && !lessonIds.includes(lesson.id)) ||
        lesson.repository !== deployment.manifest.repository ||
        lesson.behaviorId !== probe.behaviorId ||
        lesson.probeId !== probe.probeId
      ) {
        return Result.fail(undefined)
      }
      const match = pipe(
        Option.liftPredicate(
          "file" as const,
          () => change.files?.includes(lesson.path) === true,
        ),
        Option.orElse(() =>
          Option.liftPredicate(
            "symbol" as const,
            () => change.symbols?.includes(lesson.symbol) === true,
          ),
        ),
        Option.orElse(() =>
          Option.liftPredicate(
            "diff" as const,
            () => !!change.diff && diffTouchesPaths(change.diff, [lesson.path]),
          ),
        ),
      )
      return Option.match(match, {
        onNone: () => Result.fail(undefined),
        onSome: (matchReason) => {
          const peers = Array.filter(
            mappings,
            (receipt) =>
              receipt.bindingId === deployment.bindingId &&
              receipt.environment === deployment.environment,
          )
          const firstReview = Array.reduce(
            peers,
            deployment.receivedAt,
            (first, receipt) =>
              receipt.receivedAt < first &&
              receipt.manifest.lessons?.some((entry) =>
                sameLessonRevision(entry, lesson),
              )
                ? receipt.receivedAt
                : first,
          )
          const laterReceipts = Array.filter(
            peers,
            (receipt) => receipt.receivedAt > firstReview,
          )
          if (
            laterReceipts.some(({ manifest }) =>
              manifest.retiredLessonIds?.includes(lesson.id),
            )
          ) {
            return Result.fail(undefined)
          }
          const newest = peers[0] ?? deployment
          const historical = newest.receivedAt > deployment.receivedAt
          const requestedHistorical =
            historical && change.revision === deployment.manifest.revision
          const latestProbe = newest.manifest.probes.find(
            ({ probeId }) => probeId === lesson.probeId,
          )
          const changedBehavior =
            lesson.behaviorRevision !== probe.behaviorRevision ||
            (!requestedHistorical &&
              latestProbe !== undefined &&
              (latestProbe.behaviorId !== lesson.behaviorId ||
                latestProbe.behaviorRevision !== lesson.behaviorRevision))
          const changedQuestion =
            !requestedHistorical &&
            [deployment, ...laterReceipts].some(
              ({ manifest }) =>
                manifest.questionRevisions?.some(
                  ({ id, revision }) =>
                    id === lesson.questionId &&
                    revision > lesson.questionRevision,
                ) ||
                manifest.lessons?.some(
                  (entry) =>
                    entry.questionId === lesson.questionId &&
                    entry.questionRevision > lesson.questionRevision,
                ),
            )
          const staleReason = changedBehavior
            ? ("behavior-revision-changed" as const)
            : changedQuestion
              ? ("question-revision-changed" as const)
              : null
          const status = Match.value({
            stale: staleReason !== null,
            historical,
            otherRevision,
            strength,
          }).pipe(
            Match.when({ stale: true }, () => "stale" as const),
            Match.when({ historical: true }, () => "historical" as const),
            Match.when(
              { otherRevision: true },
              () => "unmatched-revision" as const,
            ),
            Match.whenOr(
              { strength: "exact" },
              { strength: "linked" },
              () => "reviewed-constraint" as const,
            ),
            Match.orElse(() => "uncertain-mapping" as const),
          )
          return Result.succeed({
            lesson,
            deployment,
            status,
            staleReason,
            laterReceipts:
              staleReason || requestedHistorical ? [] : laterReceipts,
            matchReason,
          })
        },
      })
    })
  })
  const selected = Array.dedupeWith(
    matches,
    (left, right) =>
      left.deployment.bindingId === right.deployment.bindingId &&
      left.lesson.id === right.lesson.id,
  )
  return {
    items: Array.take(selected, lessonLimit),
    truncated: selected.length > lessonLimit,
  }
}
