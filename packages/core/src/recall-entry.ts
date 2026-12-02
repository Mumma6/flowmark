import {
  rankDecisionMatches,
  type DecisionChangeAnchors,
  type DecisionMatchCandidate,
} from "./decision-matching.js"

export const prepareRecallEntry = (input: {
  readonly change: "consequential" | "formatting-only"
  readonly anchors: DecisionChangeAnchors
  readonly reviewedCandidates: readonly DecisionMatchCandidate[]
  readonly remote: "authorized" | "denied" | "unavailable"
  readonly decisionContract: boolean
}) => {
  if (input.change === "formatting-only") {
    return { status: "skipped" as const, local: null, request: null }
  }
  const local = rankDecisionMatches(input.anchors, input.reviewedCandidates)
  const request =
    input.remote === "authorized"
      ? {
          tool: "context_for_change" as const,
          repository: input.anchors.repository,
          ...(input.decisionContract
            ? {
                decision: {
                  decisionId: input.anchors.decisionId,
                  cues: input.anchors.cues?.slice(0, 8),
                },
              }
            : {}),
        }
      : null
  return { status: input.remote, local, request }
}
