import type { RuntimeQuestionEvidence } from "@flowmarkdev/core"
import { Match } from "effect"

/**
 * What an existing probe pair can attest. Request/attempt and
 * receipt/confirmation probes identify two changes. They do not record
 * whether the application retried or settled.
 */
export type ObservedClaim = {
  readonly predicate: RuntimeQuestionEvidence["predicate"]
  readonly distinction: "same-change" | "different-change" | null
  readonly runCompleted: boolean
  /** True only when a separate observation shows the prohibited handling. */
  readonly prohibitedHandlingObserved: boolean
}

export type ClaimAssessment = {
  readonly verdict: "no-violation" | "violated"
  readonly reason:
    | "same-change"
    | "different-change"
    | "completed-run"
    | "missing-handling"
    | "prohibited-handling"
  readonly challengedAssumption: string | null
  readonly next: "none" | "investigate"
}

const identityAssumption = {
  "receipt-for-same-change": "A later receipt identifies the original change.",
  "confirmation-for-same-change":
    "A later confirmation identifies the original change.",
} as const

const handlingAssumption = {
  "receipt-for-same-change":
    "A retry happened without a committed receipt for the original change.",
  "confirmation-for-same-change":
    "A later confirmation was treated as settlement without a matching change.",
} as const

const noViolation = (
  reason: Exclude<ClaimAssessment["reason"], "prohibited-handling">,
  challengedAssumption: string | null,
  next: ClaimAssessment["next"],
): ClaimAssessment => ({
  verdict: "no-violation",
  reason,
  challengedAssumption,
  next,
})

/**
 * Relate a stored observation to the claim the predicate can support.
 * A different change illustrates the assumption. It is not evidence that
 * the application performed the prohibited handling.
 */
export const relateClaim = (input: ObservedClaim): ClaimAssessment =>
  Match.value(input).pipe(
    Match.when({ prohibitedHandlingObserved: true }, ({ predicate }) => ({
      verdict: "violated" as const,
      reason: "prohibited-handling" as const,
      challengedAssumption: handlingAssumption[predicate],
      next: "investigate" as const,
    })),
    Match.when({ distinction: "different-change" }, ({ predicate }) =>
      noViolation(
        "different-change",
        identityAssumption[predicate],
        "investigate",
      ),
    ),
    Match.when({ runCompleted: true }, () =>
      noViolation("completed-run", null, "none"),
    ),
    Match.when({ distinction: "same-change" }, () =>
      noViolation("same-change", null, "none"),
    ),
    Match.orElse(() => noViolation("missing-handling", null, "none")),
  )
