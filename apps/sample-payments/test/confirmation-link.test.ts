import assert from "node:assert/strict"
import { it } from "node:test"
import { decideLinked } from "../src/confirm-linked.js"
import { decideUnlinked } from "../src/confirm-unlinked.js"
import { assertConfirmationContract } from "./fixtures/confirmation-contract.js"

it("confirms only the original change and rejects the happy-path-only alternative", () => {
  const cases = {
    sameChange: {
      changeId: "request-1",
      ack: { kind: "acknowledged" as const, changeId: "request-1" },
    },
    differentChange: {
      changeId: "request-1",
      ack: { kind: "acknowledged" as const, changeId: "request-2" },
    },
  }
  assert.equal(
    decideUnlinked(cases.sameChange.changeId, cases.sameChange.ack).status,
    "confirmed",
  )
  assertConfirmationContract(decideLinked, cases)
  assert.throws(
    () => assertConfirmationContract(decideUnlinked, cases),
    /Another change cannot confirm the original/,
  )
})
