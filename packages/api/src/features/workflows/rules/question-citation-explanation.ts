import type { RuntimeQuestionEvidence } from "@flowmarkdev/core"
import { Match } from "effect"

export type CitationProbeRole =
  "request" | "committed-receipt" | "attempt" | "confirmation"

const rolesFor = (
  predicate: RuntimeQuestionEvidence["predicate"],
): readonly [CitationProbeRole, CitationProbeRole] =>
  Match.value(predicate).pipe(
    Match.when(
      "receipt-for-same-change",
      () => ["request", "committed-receipt"] as const,
    ),
    Match.when(
      "confirmation-for-same-change",
      () => ["attempt", "confirmation"] as const,
    ),
    Match.exhaustive,
  )

const sameChange = (roles: readonly [CitationProbeRole, CitationProbeRole]) =>
  `The pinned ${roles[0].replace("-", " ")} and ${roles[1].replace("-", " ")} refer to the same change. This is the original pinned selection, not a fresh sample.`

const differentChange = (
  roles: readonly [CitationProbeRole, CitationProbeRole],
) =>
  `The pinned ${roles[1].replace("-", " ")} refers to a different change than the ${roles[0].replace("-", " ")}. This is the original pinned selection, not a fresh sample.`

/** Safe citation copy. It names the relationship and probe roles, never values or question text. */
export const questionCitationExplanation = (input: {
  readonly predicate: RuntimeQuestionEvidence["predicate"]
  readonly distinction: "same-change" | "different-change"
}) => {
  const roles = rolesFor(input.predicate)
  return {
    basis: "pinned" as const,
    distinction: input.distinction,
    roles,
    explanation: Match.value(input.distinction).pipe(
      Match.when("same-change", () => sameChange(roles)),
      Match.when("different-change", () => differentChange(roles)),
      Match.exhaustive,
    ),
  }
}

export const unresolvedPinnedCitation = (
  predicate: RuntimeQuestionEvidence["predicate"],
) => ({
  basis: "pinned" as const,
  distinction: null,
  roles: rolesFor(predicate),
  explanation:
    "The pinned events do not establish whether the changes match. This is the original pinned selection, not a fresh sample.",
})
