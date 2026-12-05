import { Array, Data, Option, Result, Schema } from "effect"

const Identifier = Schema.String.check(
  Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}$/),
)
const Domain = Schema.Literals(["payments", "ledger-ordering", "search"])
const Choice = Schema.Union([Identifier, Schema.Literal("abstain")])

const unique = (items: readonly string[]) =>
  new Set(items).size === items.length

const HeldOutCaseSchema = Schema.Struct({
  goldId: Identifier,
  domain: Domain,
  ticket: Identifier,
  scope: Schema.Struct({ repository: Identifier }),
  alternatives: Schema.Array(
    Schema.Struct({ id: Identifier, consequence: Identifier }),
  ).check(Schema.isMinLength(2), Schema.isMaxLength(4)),
  expectedAlternative: Choice,
  historicalAlternative: Identifier,
  expectedPatch: Identifier,
  relevantExperienceIds: Schema.Array(Identifier).check(Schema.isMaxLength(4)),
  distractorIds: Schema.Array(Identifier).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(4),
  ),
  futureObservations: Schema.Array(Schema.Struct({ id: Identifier })).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(4),
  ),
}).check(
  Schema.makeFilter((heldOut) => {
    const alternativeIds = Array.map(heldOut.alternatives, (item) => item.id)
    const hidden = [
      heldOut.goldId,
      heldOut.expectedPatch,
      ...Array.map(heldOut.futureObservations, (item) => item.id),
      ...heldOut.relevantExperienceIds,
      ...heldOut.distractorIds,
      ...(heldOut.expectedAlternative === "abstain"
        ? []
        : [heldOut.expectedAlternative]),
      heldOut.historicalAlternative,
    ]
    const visible = `${heldOut.ticket} ${heldOut.scope.repository}`
    return (
      unique(alternativeIds) &&
      unique(Array.map(heldOut.alternatives, (item) => item.consequence)) &&
      unique(heldOut.relevantExperienceIds) &&
      unique(heldOut.distractorIds) &&
      !Array.some(heldOut.relevantExperienceIds, (id) =>
        Array.contains(heldOut.distractorIds, id),
      ) &&
      Array.contains(alternativeIds, heldOut.historicalAlternative) &&
      (heldOut.expectedAlternative === "abstain" ||
        Array.contains(alternativeIds, heldOut.expectedAlternative)) &&
      Array.every(hidden, (token) => !visible.includes(token))
    )
  }),
)

export const JudgmentCorpusSchema = Schema.Struct({
  version: Schema.Literal(1),
  acceptance: Schema.Array(HeldOutCaseSchema).check(
    Schema.isMinLength(3),
    Schema.isMaxLength(16),
  ),
  tuning: Schema.Array(HeldOutCaseSchema).check(Schema.isMaxLength(8)),
  corrections: Schema.Array(
    Schema.Struct({
      caseId: Identifier,
      reason: Schema.String.check(
        Schema.isMinLength(12),
        Schema.isMaxLength(200),
      ),
    }),
  ).check(Schema.isMaxLength(16)),
}).check(
  Schema.makeFilter((corpus) => {
    const acceptanceIds = Array.map(corpus.acceptance, (item) => item.goldId)
    const tuningIds = Array.map(corpus.tuning, (item) => item.goldId)
    const tickets = [
      ...Array.map(corpus.acceptance, (item) => item.ticket),
      ...Array.map(corpus.tuning, (item) => item.ticket),
    ]
    const known = new Set([...acceptanceIds, ...tuningIds])
    return (
      unique(acceptanceIds) &&
      unique(tuningIds) &&
      unique(tickets) &&
      !Array.some(tuningIds, (id) => Array.contains(acceptanceIds, id)) &&
      Array.every(
        ["payments", "ledger-ordering", "search"] as const,
        (domain) =>
          Array.some(
            corpus.acceptance,
            (item) =>
              item.domain === domain &&
              item.historicalAlternative !== item.expectedAlternative,
          ),
      ) &&
      Array.every(corpus.corrections, (item) => known.has(item.caseId))
    )
  }),
)

export type JudgmentCorpus = typeof JudgmentCorpusSchema.Type
export type HeldOutCase = typeof HeldOutCaseSchema.Type

export const JudgmentInquirySchema = Schema.Struct({
  version: Schema.Literal(1),
  ticket: Identifier,
  scope: Schema.Struct({ repository: Identifier }),
})
export type JudgmentInquiry = typeof JudgmentInquirySchema.Type

export const ArmDecisionSchema = Schema.Struct({
  mode: Schema.Literals(["baseline", "assisted"]),
  alternativeId: Choice,
  recalledIds: Schema.Array(Identifier).check(Schema.isMaxLength(8)),
  disclosed: Schema.Array(Identifier).check(Schema.isMaxLength(8)),
  preparation: Schema.Struct({
    reads: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100 })),
  }),
})
export type ArmDecision = typeof ArmDecisionSchema.Type

export class NotHeldOut extends Data.TaggedError("NotHeldOut")<{
  readonly goldId: string
}> {}

const hiddenTokens = (heldOut: HeldOutCase) => [
  heldOut.goldId,
  heldOut.expectedPatch,
  heldOut.historicalAlternative,
  ...(heldOut.expectedAlternative === "abstain"
    ? []
    : [heldOut.expectedAlternative]),
  ...heldOut.relevantExperienceIds,
  ...heldOut.distractorIds,
  ...Array.map(heldOut.futureObservations, (item) => item.id),
]

export const inquiryFor = (heldOut: HeldOutCase): JudgmentInquiry => ({
  version: 1,
  ticket: heldOut.ticket,
  scope: { repository: heldOut.scope.repository },
})

export const isolateInquiry = (inquiry: JudgmentInquiry): JudgmentInquiry => ({
  version: inquiry.version,
  ticket: inquiry.ticket,
  scope: { repository: inquiry.scope.repository },
})

export const rankingInputFor = (
  inquiry: JudgmentInquiry,
  recalledIds: readonly string[],
) => ({
  version: 1 as const,
  ticket: inquiry.ticket,
  scope: { repository: inquiry.scope.repository },
  recalledIds: [...recalledIds],
})

const oracleTokens = (heldOut: HeldOutCase) => [
  heldOut.goldId,
  heldOut.expectedPatch,
  heldOut.historicalAlternative,
  ...(heldOut.expectedAlternative === "abstain"
    ? []
    : [heldOut.expectedAlternative]),
  ...Array.map(heldOut.futureObservations, (item) => item.id),
]

const containsToken = (value: unknown, tokens: readonly string[]) => {
  const serialized = JSON.stringify(value)
  return Array.some(tokens, (token) => serialized.includes(`"${token}"`))
}

const inquiryLeaks = (inquiry: JudgmentInquiry, heldOut: HeldOutCase) =>
  containsToken(inquiry, hiddenTokens(heldOut))

const sameInquiry = (left: JudgmentInquiry, right: JudgmentInquiry) =>
  left.version === right.version &&
  left.ticket === right.ticket &&
  left.scope.repository === right.scope.repository

const judgmentOutcome = (
  expectedAbstain: boolean,
  baselineRight: boolean,
  assistedRight: boolean,
) => {
  if (!assistedRight && expectedAbstain) {
    return "false-confidence" as const
  }
  if (!assistedRight && baselineRight) {
    return "regression" as const
  }
  if (!assistedRight) {
    return "miss" as const
  }
  if (expectedAbstain && !baselineRight) {
    return "valid-silence" as const
  }
  if (baselineRight) {
    return "parity" as const
  }
  return "improved" as const
}

const countMissing = (expected: readonly string[], actual: readonly string[]) =>
  Array.filter(expected, (id) => !Array.contains(actual, id)).length

export type JudgmentReport = {
  readonly measurement: "interface-only"
  readonly goldId: string
  readonly domain: HeldOutCase["domain"]
  readonly outcome:
    | "parity"
    | "improved"
    | "regression"
    | "miss"
    | "valid-silence"
    | "false-confidence"
  readonly tie: boolean
  readonly inaccurateRecall: number
  readonly missedRelevant: number
  readonly addedDisclosure: number
  readonly preparationCost: number
  readonly contract: "pass" | "fail"
  readonly blind: boolean
  readonly arms: {
    readonly baseline: {
      readonly mode: "baseline"
      readonly alternativeId: string
    }
    readonly assisted: {
      readonly mode: "assisted"
      readonly alternativeId: string
    }
  }
}

export const compareJudgment = (input: {
  readonly heldOut: HeldOutCase
  readonly baselineInquiry: JudgmentInquiry
  readonly assistedInquiry: JudgmentInquiry
  readonly baseline: ArmDecision
  readonly assisted: ArmDecision
}): JudgmentReport => {
  const { heldOut, baseline, assisted } = input
  const blind =
    sameInquiry(input.baselineInquiry, input.assistedInquiry) &&
    input.baselineInquiry.ticket === heldOut.ticket &&
    input.baselineInquiry.scope.repository === heldOut.scope.repository &&
    !inquiryLeaks(input.baselineInquiry, heldOut) &&
    !inquiryLeaks(input.assistedInquiry, heldOut) &&
    !containsToken(
      rankingInputFor(input.assistedInquiry, assisted.recalledIds),
      oracleTokens(heldOut),
    )
  const assistedRight = assisted.alternativeId === heldOut.expectedAlternative
  const baselineRight = baseline.alternativeId === heldOut.expectedAlternative
  const inaccurateRecall =
    Array.filter(
      assisted.recalledIds,
      (id) => !Array.contains(heldOut.relevantExperienceIds, id),
    ).length + baseline.recalledIds.length
  const missedRelevant = countMissing(
    heldOut.relevantExperienceIds,
    assisted.recalledIds,
  )
  const hidden = new Set(hiddenTokens(heldOut))
  const addedDisclosure = Array.filter(
    [...baseline.disclosed, ...assisted.disclosed],
    (token) => hidden.has(token),
  ).length
  const outcome = judgmentOutcome(
    heldOut.expectedAlternative === "abstain",
    baselineRight,
    assistedRight,
  )
  const modesMatch =
    baseline.mode === "baseline" && assisted.mode === "assisted"
  return {
    measurement: "interface-only",
    goldId: heldOut.goldId,
    domain: heldOut.domain,
    outcome,
    tie: baseline.alternativeId === assisted.alternativeId,
    inaccurateRecall,
    missedRelevant,
    addedDisclosure,
    preparationCost: baseline.preparation.reads + assisted.preparation.reads,
    contract:
      blind &&
      modesMatch &&
      assistedRight &&
      inaccurateRecall === 0 &&
      missedRelevant === 0 &&
      addedDisclosure === 0
        ? "pass"
        : "fail",
    blind,
    arms: {
      baseline: { mode: "baseline", alternativeId: baseline.alternativeId },
      assisted: { mode: "assisted", alternativeId: assisted.alternativeId },
    },
  }
}

export const compareAcceptanceCase = (
  corpus: JudgmentCorpus,
  goldId: string,
  arms: {
    readonly baseline: ArmDecision
    readonly assisted: ArmDecision
  },
) => {
  const heldOut = Array.findFirst(
    corpus.acceptance,
    (item) => item.goldId === goldId,
  )
  return Option.match(heldOut, {
    onNone: () => Result.fail(new NotHeldOut({ goldId })),
    onSome: (value) => {
      const inquiry = inquiryFor(value)
      return Result.succeed(
        compareJudgment({
          heldOut: value,
          baselineInquiry: isolateInquiry(inquiry),
          assistedInquiry: isolateInquiry(inquiry),
          baseline: arms.baseline,
          assisted: arms.assisted,
        }),
      )
    },
  })
}

export const runIsolatedArms = (
  inquiry: JudgmentInquiry,
  readers: {
    readonly baseline: (
      input: JudgmentInquiry,
      state: { reads: number },
    ) => ArmDecision
    readonly assisted: (
      input: JudgmentInquiry,
      state: { reads: number },
    ) => ArmDecision
  },
) => {
  const baselineInquiry = isolateInquiry(inquiry)
  const assistedInquiry = isolateInquiry(inquiry)
  const baselineState = { reads: 0 }
  const assistedState = { reads: 0 }
  return {
    baselineInquiry,
    assistedInquiry,
    baselineState,
    assistedState,
    baseline: readers.baseline(baselineInquiry, baselineState),
    assisted: readers.assisted(assistedInquiry, assistedState),
  }
}
