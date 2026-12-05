import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import {
  evaluateExperienceApplicability,
  type ExperienceApplicabilityInput,
} from "../src/experience-applicability.js"
import { EngineeringExperienceSchema } from "../src/engineering-experience.js"
import orderedImport from "../../../examples/experience/ordered-import.json"

const declaration = Schema.decodeUnknownSync(EngineeringExperienceSchema)(
  orderedImport,
)
type Revision = ExperienceApplicabilityInput["revisions"][number]
const original: Revision = {
  declaration,
  contentDigest: "sha256:" + "a".repeat(64),
  scope: { provider: "ledger", behavior: "ordered-import", contract: "v1" },
  transition: { kind: "original" },
}
const successor: Revision = {
  ...original,
  declaration: {
    ...declaration,
    revision: 2,
    verification: { _tag: "Test", path: "test/moved/order.test.ts" },
    applicability: {
      ...declaration.applicability,
      includes: [...declaration.applicability.includes, "account-ordered"],
    },
  },
  contentDigest: "sha256:" + "b".repeat(64),
  transition: { kind: "narrowed", previous: 1 },
}
const input: ExperienceApplicabilityInput = {
  revisions: [original, successor],
  selectedRevisions: [2],
  scope: original.scope,
  presentConditions: ["shared-account-ledger", "account-ordered"],
  absentConditions: ["unrelated-copy"],
  supportByRevision: { 1: "verified", 2: "verified" },
}

describe("experience applicability", () => {
  it("keeps moved test guidance and history, ignores ordering, and evaluates rollback separately", () => {
    const active = evaluateExperienceApplicability(input)
    expect(active).toMatchObject({
      status: "active",
      advice: { revision: 2, alternativeId: "order-within-account" },
      history: [1],
    })
    expect(
      evaluateExperienceApplicability({
        ...input,
        revisions: [successor, original, original],
        selectedRevisions: [2, 2],
      }),
    ).toEqual(active)
    expect(
      evaluateExperienceApplicability({ ...input, selectedRevisions: [1] }),
    ).toMatchObject({
      status: "active",
      advice: { revision: 1 },
      history: [2],
    })
  })

  it.each([
    [{ scope: { ...input.scope, contract: "v2" } }, "out-of-scope"],
    [{ scope: { contract: "v1" } }, "unknown-scope"],
    [
      { absentConditions: ["unrelated-copy", "account-ordered"] },
      "unknown-scope",
    ],
    [{ supportByRevision: { 2: "expired" } }, "expired"],
    [{ supportByRevision: { 2: "no-fresh-traffic" } }, "no-fresh-traffic"],
    [{ supportByRevision: {} }, "unavailable"],
  ] satisfies readonly [Partial<ExperienceApplicabilityInput>, string][])(
    "withholds advice with limited scope or evidence %#",
    (override, reason) => {
      expect(
        evaluateExperienceApplicability({ ...input, ...override }),
      ).toMatchObject({
        status: "withheld",
        advice: null,
        candidates: [{ reason }],
      })
    },
  )

  it("relates counterexamples to the challenged assumption or exact recommendation", () => {
    const challenge = {
      revision: 2,
      condition: declaration.challenge.condition,
    }
    const result = evaluateExperienceApplicability({
      ...input,
      challenges: [
        { ...challenge, finding: "assumption-challenged" },
        {
          ...challenge,
          finding: "recommendation-contradicted",
          interpretationId: "revert-motivation",
        },
      ],
    })
    expect(result).toMatchObject({
      status: "active",
      candidates: [{ assumptionChallenged: true }],
    })
    expect(
      evaluateExperienceApplicability({
        ...input,
        challenges: [
          {
            ...challenge,
            finding: "recommendation-contradicted",
            interpretationId: "order-within-account",
          },
        ],
      }),
    ).toMatchObject({
      status: "withheld",
      advice: null,
      candidates: [{ reason: "recommendation-contradicted" }],
    })
  })

  it("retains history when a selected revision explicitly retires guidance", () => {
    const retired: Revision = {
      ...successor,
      transition: { kind: "retired", previous: 1 },
    }
    expect(
      evaluateExperienceApplicability({
        ...input,
        revisions: [original, retired],
      }),
    ).toMatchObject({
      status: "withheld",
      advice: null,
      history: [1],
      candidates: [{ reason: "retired" }],
    })
  })

  it("abstains when successors overlap and selects one when actual scope distinguishes them", () => {
    const parallel: Revision = {
      ...successor,
      declaration: { ...successor.declaration, revision: 3 },
    }
    expect(
      evaluateExperienceApplicability({
        ...input,
        revisions: [parallel, successor, original],
        selectedRevisions: [3, 2],
      }),
    ).toMatchObject({
      status: "ambiguous-scope",
      advice: null,
      candidates: [{ revision: 2 }, { revision: 3 }],
    })
    expect(
      evaluateExperienceApplicability({
        ...input,
        revisions: [
          original,
          successor,
          {
            ...parallel,
            scope: { ...original.scope, provider: "other-ledger" },
            transition: { kind: "superseded", previous: 1 },
          },
        ],
        selectedRevisions: [3, 2],
      }),
    ).toMatchObject({ status: "active", advice: { revision: 2 } })
  })

  it.each([
    [original, successor, { ...successor, contentDigest: "different" }],
    [
      successor,
      { ...original, transition: { kind: "superseded", previous: 2 } },
    ],
    [original, { ...successor, transition: { kind: "narrowed", previous: 8 } }],
    [
      original,
      {
        ...successor,
        declaration: { ...declaration, revision: 2 },
        transition: { kind: "narrowed", previous: 1 },
      },
    ],
  ] satisfies readonly Revision[][])(
    "rejects unresolved lineage %#",
    (...revisions) => {
      expect(
        evaluateExperienceApplicability({ ...input, revisions }),
      ).toMatchObject({
        status: "unresolved-lineage",
        advice: null,
        candidates: [],
      })
    },
  )
})
