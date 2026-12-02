import { describe, expect, it } from "vitest"
import { rankExperienceChange } from "../../src/features/workflows/models/change-matching.js"

describe("experience matching against source changes", () => {
  const anchors = {
    repository: "example/ledger",
    cues: ["serialize-globally", "order-within-account"],
    scope: { provider: "ledger", contract: "ordered-v1" },
  }
  const sites = [{ behavior: "ordering", path: "worker/import.ts" }]
  const experience = {
    id: "ledger-order",
    revision: 1,
    repository: anchors.repository,
    scope: { ...anchors.scope, behavior: "ordering" },
    decision: {
      id: "import-concurrency",
      alternatives: [
        { id: "serialize-globally", cue: "serialize-globally" },
        { id: "order-within-account", cue: "order-within-account" },
      ],
    },
  }

  it("finds the same choice at a renamed worker independently of the original case file", () => {
    const diff = "rename from worker/import.ts\nrename to jobs/ingestion.ts\n"
    expect(
      rankExperienceChange({ diff }, anchors, sites, [experience]),
    ).toMatchObject({
      status: "matched",
      candidates: [
        {
          id: "ledger-order",
          reason: "behavior-and-alternatives",
          needs: [],
          status: "candidate",
        },
      ],
    })
  })

  it("keeps cosmetically similar tickets and incompatible adjacent contracts out", () => {
    expect(
      rankExperienceChange(
        { ticket: "order-within-account in worker/import.ts" },
        anchors,
        sites,
        [experience],
      ).status,
    ).toBe("silent")
    expect(
      rankExperienceChange(
        { files: ["worker/import.ts"] },
        { ...anchors, scope: { ...anchors.scope, contract: "commutative-v2" } },
        sites,
        [experience],
      ).status,
    ).toBe("silent")
  })
})
