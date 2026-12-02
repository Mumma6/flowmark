import { Result } from "effect"
import { describe, expect, it } from "vitest"
import ordered from "../../../../examples/experience/ordered-import.json"
import { reassessRepositoryExperience } from "../../src/features/workflows/rules/reassess-experience.js"

const input = {
  experience: ordered,
  interpretationId: "order-within-account",
  successorRevision: 2,
  retired: false,
  evidence: "repository-test-contradicts",
}
const read = (overrides = {}) => {
  const result = reassessRepositoryExperience({ ...input, ...overrides })
  if (Result.isFailure(result)) {
    throw new Error("Invalid fixture")
  }
  return result.success
}
describe("experience reassessment", () => {
  it("proposes a reviewed successor only for a tested contrary recommendation", () => {
    expect(read()).toMatchObject({
      status: "propose-narrowing",
      rate: null,
      causalClaim: false,
      proposal: {
        previousRevision: 1,
        proposedRevision: 2,
        acceptance: "repository-review-required",
      },
    })
    expect(read({ interpretationId: "revert-motivation" })).toMatchObject({
      status: "investigate",
      proposal: null,
    })
    expect(read({ successorRevision: 1 })).toMatchObject({
      status: "investigate",
      proposal: null,
    })
  })
  it.each(["expired", "unavailable", "different-input"])(
    "keeps %s evidence separate from a violated recommendation",
    (evidence) => {
      expect(read({ evidence })).toMatchObject({
        rate: null,
        causalClaim: false,
        proposal: null,
      })
    },
  )
  it("retains retirement across a replay and reports source-only support honestly", () => {
    expect(read({ retired: true })).toMatchObject({
      status: "retired",
      proposal: null,
    })
    expect(read({ evidence: "repository-test-supports" })).toMatchObject({
      status: "repository-supported",
      source: "repository-reported",
      nextCheck: ordered.verification,
    })
  })
})
