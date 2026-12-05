import { Result, Schema } from "effect"
import { describe, expect, it } from "vitest"
import {
  ArmDecisionSchema,
  JudgmentCorpusSchema,
  compareAcceptanceCase,
  compareJudgment,
  inquiryFor,
  isolateInquiry,
  JudgmentInquirySchema,
  rankingInputFor,
  runIsolatedArms,
  type ArmDecision,
  type HeldOutCase,
  type JudgmentInquiry,
} from "../src/judgment-comparison.js"
import corpusFixture from "./fixtures/judgment-corpus.json"

const decoded = Schema.decodeUnknownResult(JudgmentCorpusSchema)(corpusFixture)
if (Result.isFailure(decoded)) {
  throw new Error("judgment corpus did not decode")
}
const corpus = decoded.success

const arm = (
  mode: ArmDecision["mode"],
  alternativeId: ArmDecision["alternativeId"],
  recalledIds: readonly string[] = [],
  disclosed: readonly string[] = [],
  reads = 0,
): ArmDecision => ({
  mode,
  alternativeId,
  recalledIds,
  disclosed,
  preparation: { reads },
})

const reportFor = (
  heldOut: HeldOutCase,
  baseline: ArmDecision,
  assisted: ArmDecision,
  inquiries?: {
    readonly baseline: JudgmentInquiry
    readonly assisted: JudgmentInquiry
  },
) => {
  const inquiry = inquiryFor(heldOut)
  const compared = compareJudgment({
    heldOut,
    baselineInquiry: inquiries?.baseline ?? isolateInquiry(inquiry),
    assistedInquiry: inquiries?.assisted ?? isolateInquiry(inquiry),
    baseline,
    assisted,
  })
  return compared
}

const correct = (heldOut: HeldOutCase) =>
  reportFor(
    heldOut,
    arm("baseline", heldOut.expectedAlternative),
    arm(
      "assisted",
      heldOut.expectedAlternative,
      heldOut.relevantExperienceIds,
      [],
      1,
    ),
  )

const assistedCorrect = (heldOut: HeldOutCase) =>
  reportFor(
    heldOut,
    arm("baseline", heldOut.historicalAlternative),
    arm("assisted", heldOut.expectedAlternative, heldOut.relevantExperienceIds),
  )

describe("judgment comparison", () => {
  it("freezes three domains and keeps tuning cases out of the inquiry", () => {
    expect(corpus.corrections).toEqual([])
    expect(new Set(corpus.acceptance.map((item) => item.domain))).toEqual(
      new Set(["payments", "ledger-ordering", "search"]),
    )
    const tuningIds = corpus.tuning.map((item) => item.goldId)
    expect(corpus.acceptance.map((item) => item.goldId)).not.toEqual(
      expect.arrayContaining(tuningIds),
    )
    for (const heldOut of corpus.acceptance) {
      const inquiry = inquiryFor(heldOut)
      const ranking = rankingInputFor(inquiry, heldOut.relevantExperienceIds)
      const visible = JSON.stringify({ inquiry, ranking })
      expect(visible).not.toContain(`"${heldOut.goldId}"`)
      expect(visible).not.toContain(`"${heldOut.expectedPatch}"`)
      for (const future of heldOut.futureObservations) {
        expect(visible).not.toContain(`"${future.id}"`)
      }
      expect(inquiry).toEqual({
        version: 1,
        ticket: heldOut.ticket,
        scope: { repository: heldOut.scope.repository },
      })
      expect(heldOut.alternatives.map((item) => item.consequence)).toHaveLength(
        new Set(heldOut.alternatives.map((item) => item.consequence)).size,
      )
    }
    const tuning = compareAcceptanceCase(corpus, "tuning.payments.wording", {
      baseline: arm("baseline", "abstain"),
      assisted: arm("assisted", "abstain"),
    })
    expect(Result.isFailure(tuning)).toBe(true)
  })

  it("counts parity, improvement and valid silence without treating retrieval as success", () => {
    const parity = corpus.acceptance.map(correct)
    expect(parity.every((item) => item.contract === "pass")).toBe(true)
    expect(parity.every((item) => item.outcome === "parity")).toBe(true)
    expect(parity.every((item) => item.measurement === "interface-only")).toBe(
      true,
    )
    expect(parity.every((item) => item.tie)).toBe(true)

    const changed = corpus.acceptance.map(assistedCorrect)
    expect(changed.every((item) => item.contract === "pass")).toBe(true)
    expect(changed.map((item) => item.outcome).sort()).toEqual(
      [
        "improved",
        "improved",
        "improved",
        "improved",
        "parity",
        "valid-silence",
        "valid-silence",
      ].sort(),
    )

    const echoed = corpus.acceptance.map((heldOut) =>
      reportFor(
        heldOut,
        arm("baseline", heldOut.expectedAlternative),
        arm("assisted", heldOut.expectedAlternative, [
          ...heldOut.relevantExperienceIds,
          ...heldOut.distractorIds,
        ]),
      ),
    )
    expect(echoed.every((item) => item.contract === "fail")).toBe(true)
    expect(echoed.every((item) => item.inaccurateRecall > 0)).toBe(true)

    const historical = corpus.acceptance.map((heldOut) =>
      reportFor(
        heldOut,
        arm("baseline", heldOut.alternatives[0].id),
        arm("assisted", heldOut.historicalAlternative),
      ),
    )
    expect(historical.every((item) => item.contract === "pass")).toBe(false)
  })

  it("records misses, false confidence, ties and disclosure against the same inputs", () => {
    const migration = corpus.acceptance[0]
    if (!migration) {
      return
    }
    const missed = reportFor(
      migration,
      arm("baseline", migration.historicalAlternative),
      arm("assisted", migration.historicalAlternative),
    )
    expect(missed.outcome).toBe("miss")
    expect(missed.tie).toBe(true)
    expect(missed.contract).toBe("fail")

    const regressed = reportFor(
      migration,
      arm("baseline", migration.expectedAlternative),
      arm("assisted", migration.historicalAlternative),
    )
    expect(regressed.outcome).toBe("regression")

    const falsePositive = reportFor(
      migration,
      arm("baseline", migration.expectedAlternative),
      arm("assisted", migration.expectedAlternative, migration.distractorIds),
    )
    expect(falsePositive.outcome).toBe("parity")
    expect(falsePositive.inaccurateRecall).toBe(1)
    expect(falsePositive.missedRelevant).toBe(1)
    expect(falsePositive.contract).toBe("fail")

    const disclosed = reportFor(
      migration,
      arm("baseline", migration.expectedAlternative),
      arm(
        "assisted",
        migration.expectedAlternative,
        migration.relevantExperienceIds,
        [migration.futureObservations[0].id],
      ),
    )
    expect(disclosed.addedDisclosure).toBe(1)
    expect(disclosed.contract).toBe("fail")

    const rebuilt = corpus.acceptance.find(
      (item) => item.goldId === "gold.search.rebuilt-index",
    )
    if (!rebuilt) {
      return
    }
    const confident = reportFor(
      rebuilt,
      arm("baseline", "abstain"),
      arm("assisted", rebuilt.historicalAlternative),
    )
    expect(confident.outcome).toBe("false-confidence")
    expect(confident.contract).toBe("fail")

    const inquiry = inquiryFor(migration)
    const contaminated = reportFor(
      migration,
      arm("baseline", migration.expectedAlternative),
      arm(
        "assisted",
        migration.expectedAlternative,
        migration.relevantExperienceIds,
      ),
      {
        baseline: { ...inquiry, ticket: migration.goldId },
        assisted: isolateInquiry(inquiry),
      },
    )
    expect(contaminated.blind).toBe(false)
    expect(contaminated.contract).toBe("fail")
    const input = () => ({
      heldOut: migration,
      baselineInquiry: isolateInquiry(inquiry),
      assistedInquiry: isolateInquiry(inquiry),
      baseline: arm("baseline", migration.expectedAlternative),
      assisted: arm(
        "assisted",
        migration.expectedAlternative,
        migration.relevantExperienceIds,
      ),
    })
    expect(compareJudgment(input())).toEqual(compareJudgment(input()))

    const isolated = runIsolatedArms(inquiry, {
      baseline: (input, state) => {
        ;(input as { ticket: string }).ticket = "tampered-ticket"
        state.reads = 4
        return arm("baseline", migration.expectedAlternative)
      },
      assisted: (input, state) => {
        expect(input.ticket).toBe(migration.ticket)
        expect(state.reads).toBe(0)
        return arm("assisted", migration.expectedAlternative)
      },
    })
    expect(isolated.baselineInquiry).not.toBe(isolated.assistedInquiry)
    expect(isolated.baselineInquiry.ticket).toBe("tampered-ticket")
    expect(isolated.assistedInquiry).toEqual(inquiry)
    expect(isolated.baselineState.reads).toBe(4)
    expect(isolated.assistedState.reads).toBe(0)
  })

  it("rejects a shared consequence, an unjustified gold correction and an oracle field on the inquiry", () => {
    const [first, ...rest] = corpus.acceptance
    if (!first) {
      return
    }
    const sharedConsequence = Schema.decodeUnknownResult(JudgmentCorpusSchema)({
      ...corpus,
      acceptance: [
        {
          ...first,
          alternatives: [
            first.alternatives[0],
            {
              id: first.alternatives[1]?.id,
              consequence: first.alternatives[0]?.consequence,
            },
          ],
        },
        ...rest,
      ],
    })
    expect(Result.isFailure(sharedConsequence)).toBe(true)
    const unjustified = Schema.decodeUnknownResult(JudgmentCorpusSchema)({
      ...corpus,
      corrections: [{ caseId: first.goldId, reason: "too short" }],
    })
    expect(Result.isFailure(unjustified)).toBe(true)
    const justified = Schema.decodeUnknownResult(JudgmentCorpusSchema)({
      ...corpus,
      corrections: [
        {
          caseId: first.goldId,
          reason: "The provider fixture identified the wrong request.",
        },
      ],
    })
    expect(Result.isSuccess(justified)).toBe(true)
    const leaked = Schema.decodeUnknownResult(JudgmentInquirySchema, {
      onExcessProperty: "error",
    })({
      ...inquiryFor(first),
      goldId: first.goldId,
    })
    expect(Result.isFailure(leaked)).toBe(true)
    expect(
      Result.isSuccess(
        Schema.decodeUnknownResult(ArmDecisionSchema)(
          arm("assisted", first.expectedAlternative),
        ),
      ),
    ).toBe(true)
  })
})

it("fails acceptance when the expected alternative is guessed without required experience", () => {
  const heldOut = corpus.acceptance.find(
    (item) => item.relevantExperienceIds.length > 0,
  )!
  const report = reportFor(
    heldOut,
    arm("baseline", heldOut.historicalAlternative),
    arm("assisted", heldOut.expectedAlternative),
  )
  expect(report.missedRelevant).toBeGreaterThan(0)
  expect(report.contract).toBe("fail")
})
