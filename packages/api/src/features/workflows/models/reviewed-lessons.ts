import { Array, Match, Option, Result, pipe } from "effect"
import {
  diffTouchesPaths,
  type ChangeContext,
  type rankChangeMappings,
} from "./change-matching.js"

type Candidate = ReturnType<typeof rankChangeMappings>["candidates"][number]
const lessonLimit = 5

export function reviewedLessons(
  change: ChangeContext,
  candidates: readonly Candidate[],
) {
  const matches = Array.flatMap(candidates, (candidate) => {
    const { deployment, probe, strength, otherRevision } = candidate
    return Array.filterMap(deployment.manifest.lessons ?? [], (lesson) => {
      if (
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
          const status = Match.value({
            revisionMatches:
              lesson.behaviorRevision === probe.behaviorRevision &&
              !otherRevision,
            strength,
          }).pipe(
            Match.when(
              { revisionMatches: false },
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
            id: lesson.id,
            revision: lesson.revision,
            status,
            statement:
              status === "reviewed-constraint" ? lesson.statement : null,
            test: lesson.test,
            questionId: lesson.questionId,
            questionRevision: lesson.questionRevision,
            evidence: lesson.evidence,
            sourceRevision: lesson.sourceRevision,
            manifestRevision: deployment.manifest.revision,
            bindingId: deployment.bindingId,
            deploymentId: deployment.deploymentId,
            probeId: probe.probeId,
            matchReason,
          })
        },
      })
    })
  })
  const selected = Array.dedupeWith(
    matches,
    (left, right) => left.bindingId === right.bindingId && left.id === right.id,
  )
  return {
    items: Array.take(selected, lessonLimit),
    truncated: selected.length > lessonLimit,
  }
}
