import assert from "node:assert/strict"
import { decideLinked } from "../../src/confirm-linked.js"
import type { ProviderAck } from "../../src/provider.js"

export type LookupContract = "same-change" | "envelope-only" | "unknown"

/** Synthetic application policy. No provider operation is performed. */
export const planRetry = (
  contract: LookupContract,
  changeId: string,
  ack: ProviderAck,
) => {
  if (contract !== "same-change") {
    return "investigate"
  }
  const decision = decideLinked(changeId, ack)
  return decision.status === "confirmed"
    ? "confirmed"
    : decision.outcome === "other-change"
      ? "other-request"
      : "unresolved"
}

export const assertRetryContract = (
  plan: typeof planRetry,
  original: string,
  unrelated: string,
) => {
  assert.equal(
    plan("same-change", original, { kind: "acknowledged", changeId: original }),
    "confirmed",
  )
  assert.equal(
    plan("same-change", original, {
      kind: "acknowledged",
      changeId: unrelated,
    }),
    "other-request",
  )
  assert.equal(plan("same-change", original, { kind: "timeout" }), "unresolved")
  assert.equal(
    plan("envelope-only", original, {
      kind: "acknowledged",
      changeId: original,
    }),
    "investigate",
    "An envelope lookup cannot establish logical identity",
  )
  assert.equal(plan("unknown", original, { kind: "timeout" }), "investigate")
}
