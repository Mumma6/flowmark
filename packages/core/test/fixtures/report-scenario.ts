import { Result, Schema } from "effect"
import {
  compareAcceptanceCase,
  JudgmentCorpusSchema,
  type ArmDecision,
} from "../../src/judgment-comparison.js"
import corpusJson from "./judgment-corpus.json"

const corpus = Schema.decodeUnknownSync(JudgmentCorpusSchema)(corpusJson)
export const reportScenario = (
  goldId: string,
  baseline: ArmDecision,
  assisted: ArmDecision,
  applicationPassed: boolean,
) => {
  const compared = compareAcceptanceCase(corpus, goldId, { baseline, assisted })
  if (
    Result.isFailure(compared) ||
    compared.success.contract !== "pass" ||
    !applicationPassed
  ) {
    throw new Error(`Scenario acceptance failed: ${goldId}`)
  }
  console.info(
    "FLOWMARK_ACCEPTANCE " +
      JSON.stringify({ ...compared.success, applicationPassed }),
  )
  return compared.success
}
export const scenarioArm = (
  mode: ArmDecision["mode"],
  alternativeId: string,
  recalledIds: readonly string[] = [],
): ArmDecision => ({
  mode,
  alternativeId,
  recalledIds,
  disclosed: [],
  preparation: { reads: mode === "assisted" ? 1 : 0 },
})
