import { Array, Match } from "effect"
import type { EngineeringExperience } from "./engineering-experience.js"

type DecisionScope = {
  readonly provider?: string
  readonly behavior?: string
  readonly contract?: string
}

type ExperienceRevision = {
  readonly declaration: EngineeringExperience
  readonly contentDigest: string
  readonly scope: DecisionScope
  readonly transition:
    | { readonly kind: "original" }
    | {
        readonly kind: "narrowed" | "superseded" | "retired"
        readonly previous: number
      }
}

type Support = "verified" | "no-fresh-traffic" | "expired" | "unavailable"

export type ExperienceApplicabilityInput = {
  readonly revisions: readonly ExperienceRevision[]
  /** Revisions carried by the exact selected artifacts or reviewed checkout. */
  readonly selectedRevisions: readonly number[]
  readonly scope: DecisionScope
  readonly presentConditions: readonly string[]
  readonly absentConditions: readonly string[]
  /** Current results from the supporting test, fixture, or authorized evidence read. */
  readonly supportByRevision: Readonly<Partial<Record<number, Support>>>
  readonly challenges?: readonly {
    readonly revision: number
    readonly condition: string
    readonly interpretationId?: string
    readonly finding: "assumption-challenged" | "recommendation-contradicted"
  }[]
}

const scopeKeys = ["provider", "behavior", "contract"] as const

const requiredConditions = (entry: ExperienceRevision) => {
  const { applicability, advice } = entry.declaration
  return Array.dedupe([
    ...applicability.includes,
    ...(advice && entry.transition.kind !== "retired" ? [advice.scope] : []),
  ])
}

const narrows = (previous: ExperienceRevision, next: ExperienceRevision) => {
  const before = previous.declaration.applicability
  const after = next.declaration.applicability
  const requiredBefore = requiredConditions(previous)
  const requiredAfter = requiredConditions(next)
  return (
    scopeKeys.every(
      (key) =>
        previous.scope[key] === undefined ||
        previous.scope[key] === next.scope[key],
    ) &&
    requiredBefore.every((cue) => requiredAfter.includes(cue)) &&
    before.excludes.every((cue) => after.excludes.includes(cue)) &&
    (requiredAfter.length > requiredBefore.length ||
      after.excludes.length > before.excludes.length ||
      scopeKeys.some(
        (key) =>
          previous.scope[key] === undefined && next.scope[key] !== undefined,
      ))
  )
}

const evaluateRevision = (
  entry: ExperienceRevision,
  input: ExperienceApplicabilityInput,
) => {
  const { revision, applicability, advice, challenge } = entry.declaration
  const required = requiredConditions(entry)
  const present = new Set(input.presentConditions)
  const absent = new Set(input.absentConditions)
  const known = (cue: string) => present.has(cue) !== absent.has(cue)
  const mismatchedScope = scopeKeys.some(
    (key) =>
      entry.scope[key] !== undefined &&
      input.scope[key] !== undefined &&
      entry.scope[key] !== input.scope[key],
  )
  const excluded =
    mismatchedScope ||
    required.some((cue) => known(cue) && absent.has(cue)) ||
    applicability.excludes.some((cue) => known(cue) && present.has(cue))
  const unknown = [
    ...Array.filter(
      scopeKeys,
      (key) => entry.scope[key] !== undefined && input.scope[key] === undefined,
    ),
    ...Array.filter(
      [...required, ...applicability.excludes],
      (cue) => !known(cue),
    ),
  ]
  const challenges = Array.filter(
    input.challenges ?? [],
    (item) =>
      item.revision === revision && item.condition === challenge.condition,
  )
  const assumptionChallenged = challenges.some(
    (item) => item.finding === "assumption-challenged",
  )
  const contradicted =
    advice !== undefined &&
    challenges.some(
      (item) =>
        item.finding === "recommendation-contradicted" &&
        item.interpretationId === advice.interpretationId,
    )
  const support = input.supportByRevision[revision] ?? "unavailable"
  const reason = Match.value({
    excluded,
    unknown: unknown.length > 0,
    retired: entry.transition.kind === "retired",
    contradicted,
    hasAdvice: advice !== undefined,
    support,
  }).pipe(
    Match.when({ excluded: true }, () => "out-of-scope" as const),
    Match.when({ unknown: true }, () => "unknown-scope" as const),
    Match.when({ retired: true }, () => "retired" as const),
    Match.when(
      { contradicted: true },
      () => "recommendation-contradicted" as const,
    ),
    Match.when({ hasAdvice: false }, () => "no-advice" as const),
    Match.when({ support: "verified" }, () => "eligible" as const),
    Match.orElse(({ support }) => support),
  )
  return {
    candidate: { revision, reason, unknown, assumptionChallenged, support },
    advice,
  }
}

/** Evaluate one reviewed lineage against a selected artifact or checkout scope. */
export const evaluateExperienceApplicability = (
  input: ExperienceApplicabilityInput,
) => {
  const groups = Object.values(
    Array.groupBy(input.revisions, ({ declaration }) =>
      String(declaration.revision),
    ),
  )
  const revisions = new Map(
    Array.map(groups, ([entry]) => [entry.declaration.revision, entry]),
  )
  const [first] = input.revisions
  const conflicting = groups.some(([primary, ...others]) =>
    others.some(
      (entry) =>
        entry.contentDigest !== primary.contentDigest ||
        entry.transition.kind !== primary.transition.kind ||
        ("previous" in entry.transition ? entry.transition.previous : null) !==
          ("previous" in primary.transition
            ? primary.transition.previous
            : null) ||
        scopeKeys.some((key) => entry.scope[key] !== primary.scope[key]),
    ),
  )
  const invalid =
    !first ||
    input.revisions.some(
      ({ declaration }) =>
        declaration.id !== first.declaration.id ||
        declaration.repository !== first.declaration.repository ||
        declaration.decision.id !== first.declaration.decision.id,
    ) ||
    Array.filter(
      [...revisions.values()],
      ({ transition }) => transition.kind === "original",
    ).length !== 1 ||
    [...revisions.values()].some((entry) => {
      const { transition, declaration } = entry
      if (transition.kind === "original") {
        return false
      }
      const previous = revisions.get(transition.previous)
      return (
        previous === undefined ||
        transition.previous >= declaration.revision ||
        previous.transition.kind === "retired" ||
        (transition.kind === "narrowed" && !narrows(previous, entry))
      )
    })
  const selected = Array.dedupe(input.selectedRevisions).sort(
    (left, right) => left - right,
  )
  const history = Array.filter(
    [...revisions.keys()],
    (revision) => !selected.includes(revision),
  ).sort((left, right) => left - right)
  if (
    conflicting ||
    invalid ||
    selected.length === 0 ||
    !selected.every((revision) => revisions.has(revision))
  ) {
    return {
      status: "unresolved-lineage" as const,
      advice: null,
      history: [],
      candidates: [],
    }
  }
  const evaluated = Array.flatMap(selected, (revision) => {
    const entry = revisions.get(revision)
    return entry ? [evaluateRevision(entry, input)] : []
  })
  const candidates = Array.map(evaluated, ({ candidate }) => candidate)
  const inScope = Array.filter(
    evaluated,
    ({ candidate }) => candidate.reason !== "out-of-scope",
  )
  const [current] = inScope
  if (inScope.length > 1) {
    return {
      status: "ambiguous-scope" as const,
      advice: null,
      history,
      candidates,
    }
  }
  if (current?.candidate.reason === "eligible" && current.advice) {
    const { alternativeId, scope } = current.advice
    return {
      status: "active" as const,
      advice: { revision: current.candidate.revision, alternativeId, scope },
      history,
      candidates,
    }
  }
  return { status: "withheld" as const, advice: null, history, candidates }
}
