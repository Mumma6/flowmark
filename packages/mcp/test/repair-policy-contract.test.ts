import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import confirmation from "../../../examples/questions/later-confirmation.json"
import {
  ProposeObservationRepairSchema,
  proposeObservationRepairDescription,
} from "../src/features/workflows/propose-observation-repair.js"

const question = confirmation

const request = {
  version: 2,
  projectId: "00000000-0000-4000-8000-000000000001",
  question,
  repository: "example/payments",
  branch: "feature/confirm-link",
  access: "authorized",
  traffic: "fixture-ready",
  approvedNamespaces: ["payment.request"],
  reportingSites: ["src/confirm.ts"],
  maxOverheadMs: 10,
  attempt: 1,
  startedAfter: "2026-11-01T00:00:00.000Z",
  startedBefore: "2026-11-02T00:00:00.000Z",
}

describe("observation repair advertisement", () => {
  it("keeps version 1 hints decodable and refuses a caller diagnosis", () => {
    expect(proposeObservationRepairDescription).toContain(
      "approvedNamespaces and maxOverheadMs are hints",
    )
    expect(proposeObservationRepairDescription).toContain(
      "installation policy for the selected receipt",
    )
    expect(proposeObservationRepairDescription).toContain(
      "Overhead is an estimate",
    )
    const decode = Schema.decodeUnknownSync(ProposeObservationRepairSchema, {
      onExcessProperty: "error",
    })
    expect(decode({ ...request, version: 1 }).approvedNamespaces).toEqual([
      "payment.request",
    ])
    expect(() =>
      decode({ ...request, version: 1, gap: "missing-change-link" }),
    ).toThrow()
  })
})
