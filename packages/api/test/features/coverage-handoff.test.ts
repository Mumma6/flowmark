import { Effect } from "effect"
import { describe, expect, it } from "vitest"
import {
  openCoverageHandoff,
  sealCoverageHandoff,
  type CoverageHandoffSelection,
} from "../../src/features/workflows/use-cases/coverage-handoff.js"

const secret = "coverage-handoff-test-secret"
const populationHandle = "population-handle-should-stay-out"
const selection = {
  version: 1 as const,
  projectId: "11111111-1111-4111-8111-111111111111",
  questionId: "booking.receipt-link",
  questionRevision: 2,
  environment: "production",
  window: {
    start: "2026-11-01T00:00:00.000Z",
    end: "2026-11-02T00:00:00.000Z",
  },
  bindingId: "22222222-2222-4222-8222-222222222222",
  deploymentId: "deployment-1",
  asOf: Date.now(),
} satisfies CoverageHandoffSelection

describe("coverage handoff", () => {
  it("seals scope and time without the population handle", async () => {
    const handle = sealCoverageHandoff(secret, selection)
    expect(handle.startsWith("v1.")).toBe(true)
    expect(handle).not.toContain(populationHandle)
    expect(handle).not.toContain(selection.questionId)
    const opened = await Effect.runPromise(openCoverageHandoff(secret, handle))
    expect(opened).toMatchObject({
      status: "open",
      selection: { questionId: selection.questionId, asOf: selection.asOf },
    })
  })

  it("explains an expired selection without a rate or population", async () => {
    const handle = sealCoverageHandoff(secret, {
      ...selection,
      asOf: Date.now() - 25 * 60 * 60 * 1000,
    })
    const opened = await Effect.runPromise(openCoverageHandoff(secret, handle))
    expect(opened.status).toBe("expired")
    expect(JSON.stringify(opened)).not.toContain(populationHandle)
    expect(JSON.stringify(opened)).not.toContain("observed")
    if (opened.status === "expired") {
      expect(opened.recoverable.questionId).toBe(selection.questionId)
    }
  })

  it("returns no selection for a tampered or foreign handle", async () => {
    const handle = sealCoverageHandoff(secret, selection)
    const chars = handle.split("")
    chars[8] = chars[8] === "A" ? "B" : "A"
    const tampered = await Effect.runPromise(
      openCoverageHandoff(secret, chars.join("")),
    )
    const foreign = await Effect.runPromise(
      openCoverageHandoff("other-secret", handle),
    )
    expect(tampered).toEqual({ status: "unavailable" })
    expect(foreign).toEqual({ status: "unavailable" })
  })
})
