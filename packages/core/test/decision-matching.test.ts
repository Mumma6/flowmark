import { Array, Schema } from "effect"
import orderedImport from "../../../examples/experience/ordered-import.json"
import {
  EngineeringExperienceSchema,
  projectEngineeringExperience,
} from "../src/engineering-experience.js"
import { describe, expect, it } from "vitest"
import {
  rankDecisionMatches,
  type DecisionMatchCandidate,
} from "../src/decision-matching.js"

const cases = [
  [
    "payments",
    "provider-a",
    "receipt-lookup",
    "retry-on-timeout",
    "investigate-logical-identity",
    "compatible-lookup",
    "no-lookup",
  ],
  [
    "ledger",
    "ledger-a",
    "ordered-import",
    "serialize-globally",
    "order-within-account",
    "per-account",
    "commutative",
  ],
  [
    "search",
    "search-a",
    "query-normalization",
    "codepoint-fold",
    "locale-sensitive",
    "legacy-index",
    "rebuilt-index",
  ],
] as const

const candidateFor = ([
  domain,
  provider,
  behavior,
  left,
  right,
  contract,
]: readonly [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
]): DecisionMatchCandidate => ({
  id: domain,
  revision: 1,
  repository: `example/${domain}`,
  decision: {
    id: behavior,
    alternatives: [
      { id: left, cue: left },
      { id: right, cue: right },
    ],
  },
  scope: { provider, behavior, contract },
})

describe("decision matching", () => {
  it.each(cases)(
    "recognizes %s by scope and exact cues",
    (domain, provider, behavior, left, right, contract, incompatible) => {
      const candidate = candidateFor([
        domain,
        provider,
        behavior,
        left,
        right,
        contract,
        incompatible,
      ])
      const change = {
        repository: candidate.repository,
        scope: { provider, contract },
        affectedBehaviors: [behavior],
        cues: [left, right],
      }
      const foreign = { ...candidate, repository: "foreign/repo" }
      const nearby = {
        ...candidate,
        id: "nearby",
        scope: { ...candidate.scope, contract: incompatible },
      }
      expect(
        rankDecisionMatches(change, [foreign, nearby, candidate]),
      ).toMatchObject({
        candidates: [
          {
            id: domain,
            reason: "behavior-and-alternatives",
            status: "candidate",
            needs: [],
          },
        ],
      })
      expect(
        rankDecisionMatches(
          { ...change, scope: { provider, contract: incompatible } },
          [candidate],
        ).status,
      ).toBe("silent")
      expect(
        rankDecisionMatches({ ...change, affectedBehaviors: [] }, [candidate])
          .status,
      ).toBe("silent")
      expect(
        rankDecisionMatches({ ...change, scope: { provider }, cues: [left] }, [
          candidate,
        ]),
      ).toMatchObject({
        candidates: [
          { status: "lead", needs: ["contract", "decision-alternatives"] },
        ],
      })
    },
  )

  it("ranks repository and hosted projections with the same rule", () => {
    const experience = Schema.decodeUnknownSync(EngineeringExperienceSchema)(
      orderedImport,
    )
    const scope = { behavior: "ordered-import" }
    const change = {
      repository: experience.repository,
      scope,
      cues: experience.decision.alternatives.map(({ cue }) => cue),
    }
    const local = {
      ...projectEngineeringExperience(experience, "repository"),
      scope,
    }
    const hosted = {
      ...projectEngineeringExperience(experience, "hosted"),
      scope,
    }
    const ranked = rankDecisionMatches(change, [local])
    expect(ranked).toMatchObject({
      status: "matched",
      candidates: [{ id: experience.id }],
    })
    expect(rankDecisionMatches(change, [hosted, local])).toEqual(ranked)
  })

  it("bounds and discloses ties independently of candidate order", () => {
    const candidate = candidateFor(cases[0])
    const change = {
      repository: candidate.repository,
      scope: candidate.scope,
      decisionId: candidate.decision.id,
    }
    const candidates = Array.makeBy(7, (index) => ({
      ...candidate,
      id: `choice-${index}`,
    }))
    const ranked = rankDecisionMatches(change, [candidates[0]!, ...candidates])
    expect(ranked).toEqual(
      rankDecisionMatches(change, [...candidates].reverse()),
    )
    expect(ranked).toMatchObject({ status: "ambiguous", truncated: true })
    expect(ranked.candidates).toHaveLength(5)
    expect(
      ranked.candidates.every(
        (entry) =>
          entry.status === "lead" && entry.needs.includes("resolve-match-tie"),
      ),
    ).toBe(true)
  })
})
