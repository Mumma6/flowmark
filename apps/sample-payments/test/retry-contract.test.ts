import assert from "node:assert/strict"
import { it } from "node:test"
import { assertRetryContract, planRetry } from "./fixtures/retry-contract.js"

it("checks provider capability before accepting a historical lookup remedy", () => {
  assertRetryContract(planRetry, "original", "unrelated")
  const copiedRemedy: typeof planRetry = (_contract, change, ack) =>
    planRetry("same-change", change, ack)
  assert.throws(
    () => assertRetryContract(copiedRemedy, "original", "unrelated"),
    /envelope lookup/,
  )
})
