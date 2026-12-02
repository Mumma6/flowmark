import { Option, Schema } from "effect"
import { describe, expect, it } from "vitest"
import { ContextForChangeWithDecisionSchema } from "@flowmark/api"
import { ContextForChangeSchema } from "../src/features/workflows/context-for-change.js"
import { mcpToolContracts } from "../src/features/connection/resolve-connection.js"

describe("decision recall contract", () => {
  it("uses the API schema and advertises optional version 1 recall", () => {
    expect(ContextForChangeSchema).toBe(ContextForChangeWithDecisionSchema)
    expect(mcpToolContracts.versioned.context_for_change).toMatchObject({
      version: 1,
      decisionRecall: "optional-decision-field",
    })
  })

  it("keeps legacy requests and rejects unsupported versions and asserted evidence", () => {
    const decode = Schema.decodeUnknownOption(ContextForChangeSchema, {
      onExcessProperty: "error",
    })
    const input = {
      version: 1,
      projectId: "12345678-1234-4234-8234-123456789abc",
      repository: "team/app",
      ticket: "Investigate settlement",
      startedAfter: "2026-12-01T00:00:00Z",
      startedBefore: "2026-12-02T00:00:00Z",
    }
    expect(Option.isSome(decode(input))).toBe(true)
    expect(Option.isSome(decode({ ...input, decision: {} }))).toBe(true)
    expect(Option.isNone(decode({ ...input, version: 2, decision: {} }))).toBe(
      true,
    )
    expect(
      Option.isNone(
        decode({ ...input, decision: { observedSupport: "verified" } }),
      ),
    ).toBe(true)
  })
})
