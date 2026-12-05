import { Array } from "effect"
import type { EngineeringExperience } from "./engineering-experience.js"

type DecisionScope = {
  readonly provider?: string
  readonly behavior?: string
  readonly contract?: string
}

export type DecisionMatchCandidate = Pick<
  EngineeringExperience,
  "id" | "revision" | "repository" | "decision"
> & {
  readonly scope: DecisionScope
}

export type DecisionChangeAnchors = {
  readonly repository: string
  readonly decisionId?: string
  readonly cues?: readonly string[]
  readonly scope: DecisionScope
  readonly affectedBehaviors?: readonly string[]
}

const scopeKeys = ["provider", "behavior", "contract"] as const
const resultLimit = 5

const matchCandidate = (
  candidate: DecisionMatchCandidate,
  change: DecisionChangeAnchors,
  cues: ReadonlySet<string>,
) => {
  const { scope } = candidate
  const behaviorMatches =
    scope.behavior !== undefined &&
    (scope.behavior === change.scope.behavior ||
      change.affectedBehaviors?.includes(scope.behavior) === true)
  const incompatible = scopeKeys.some(
    (key) =>
      scope[key] !== undefined &&
      change.scope[key] !== undefined &&
      scope[key] !== change.scope[key],
  )
  const sameDecision = candidate.decision.id === change.decisionId
  if (
    candidate.repository !== change.repository ||
    incompatible ||
    (change.decisionId !== undefined && !sameDecision)
  ) {
    return []
  }
  const alternatives = Array.filter(
    candidate.decision.alternatives,
    ({ id, cue }) => cues.has(id) || cues.has(cue),
  )
  const matchedCues = new Set(
    Array.flatMap(alternatives, ({ id, cue }) =>
      [id, cue].filter((value) => cues.has(value)),
    ),
  )
  const sharedChoice = alternatives.length >= 2 && matchedCues.size >= 2
  if (!sameDecision && !(behaviorMatches && alternatives.length > 0)) {
    return []
  }
  const unknownScope = Array.filter(
    scopeKeys,
    (key) =>
      scope[key] !== undefined &&
      change.scope[key] === undefined &&
      !(key === "behavior" && behaviorMatches),
  )
  const needs = [
    ...unknownScope,
    ...(!sharedChoice && !(sameDecision && behaviorMatches)
      ? ["decision-alternatives" as const]
      : []),
  ]
  const reason = sameDecision
    ? ("decision-id" as const)
    : sharedChoice
      ? ("behavior-and-alternatives" as const)
      : ("behavior-and-one-alternative" as const)
  return [
    {
      id: candidate.id,
      revision: candidate.revision,
      reason,
      alternatives: Array.map(alternatives, ({ id }) => id).sort(),
      needs,
      score: sameDecision
        ? behaviorMatches || sharedChoice
          ? 3
          : 1
        : sharedChoice
          ? 2
          : 1,
    },
  ]
}

/** Rank safe, already-authorized cues. A match requests an applicability check. */
export const rankDecisionMatches = (
  change: DecisionChangeAnchors,
  candidates: readonly DecisionMatchCandidate[],
) => {
  const cues = new Set(change.cues)
  const matches = Array.flatMap(candidates, (candidate) =>
    matchCandidate(candidate, change, cues),
  )
  const groups = Object.values(
    Array.groupBy(matches, ({ id, revision }) => `${id}:${revision}`),
  )
  const consistent = Array.filter(groups, ([first, ...others]) =>
    others.every((entry) => JSON.stringify(entry) === JSON.stringify(first)),
  )
  const ranked = Array.map(consistent, ([entry]) => entry).sort(
    (left, right) =>
      Number(left.needs.length > 0) - Number(right.needs.length > 0) ||
      right.score - left.score ||
      (left.id < right.id
        ? -1
        : left.id > right.id
          ? 1
          : left.revision - right.revision),
  )
  const [first, second] = ranked
  const ambiguous =
    groups.length !== consistent.length ||
    (first !== undefined &&
      second !== undefined &&
      first.needs.length > 0 === second.needs.length > 0 &&
      first.score === second.score)
  return {
    status: ambiguous
      ? ("ambiguous" as const)
      : first
        ? ("matched" as const)
        : ("silent" as const),
    truncated: ranked.length > resultLimit,
    candidates: Array.map(
      ranked.slice(0, resultLimit),
      ({ id, revision, reason, alternatives, needs }) => ({
        id,
        revision,
        reason,
        alternatives,
        needs: ambiguous ? [...needs, "resolve-match-tie" as const] : needs,
        status:
          ambiguous || needs.length > 0
            ? ("lead" as const)
            : ("candidate" as const),
      }),
    ),
  }
}
