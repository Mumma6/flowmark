import assert from "node:assert/strict"
import type { ConfirmationDecision } from "../../src/decision.js"
import type { ProviderAck } from "../../src/provider.js"

type ConfirmationCase = {
  readonly changeId: string
  readonly ack: ProviderAck
}

/** Application intent, independent of telemetry classification or past frequency. */
export function assertConfirmationContract(
  decide: (changeId: string, ack: ProviderAck) => ConfirmationDecision,
  cases: {
    readonly sameChange: ConfirmationCase
    readonly differentChange: ConfirmationCase
  },
) {
  const same = decide(cases.sameChange.changeId, cases.sameChange.ack)
  const other = decide(
    cases.differentChange.changeId,
    cases.differentChange.ack,
  )
  assert.equal(same.status, "confirmed", "The original change can be confirmed")
  assert.equal(
    other.status,
    "pending",
    "Another change cannot confirm the original",
  )
  assert.equal(other.changeId, cases.differentChange.changeId)
}
