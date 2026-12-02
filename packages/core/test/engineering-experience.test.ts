import { Result, Schema } from "effect"
import { describe, expect, it } from "vitest"
import localeSearch from "../../../examples/experience/locale-search.json"
import orderedImport from "../../../examples/experience/ordered-import.json"
import receiptQuestion from "../../../examples/questions/committed-receipt.json"
import {
  EngineeringExperienceSchema,
  experienceFromRuntimeLesson,
  projectEngineeringExperience,
} from "../src/engineering-experience.js"
import { lessonConstraints } from "../src/runtime-lesson.js"
import { RuntimeQuestionSchema } from "../src/runtime-question.js"

const decode = Schema.decodeUnknownResult(EngineeringExperienceSchema, {
  onExcessProperty: "error",
})
const citation = `v1.${"b".repeat(40)}`
const lesson = {
  version: 1 as const,
  id: "original-change",
  revision: 1,
  statement: lessonConstraints.committedReceipt,
  repository: "example/payments",
  behaviorId: "payment.receipt",
  behaviorRevision: "1",
  probeId: "payment.request",
  path: "examples/booking.ts",
  symbol: "record",
  questionId: "payments.receipt-before-retry",
  questionRevision: 1,
  test: "test/booking.test.ts",
  sourceRevision: "a".repeat(40),
  evidence: { kind: "citation" as const, handle: citation },
}

const opened = (value: unknown) => {
  const decoded = decode(value)
  if (Result.isFailure(decoded)) {
    throw new Error("experience example did not decode")
  }
  return decoded.success
}

describe("engineering experience", () => {
  it("represents a receipt lesson, ordered import and locale search without a new predicate", () => {
    const receipt = Schema.decodeUnknownResult(RuntimeQuestionSchema)(
      receiptQuestion,
    )
    const foreignPredicate = Schema.decodeUnknownResult(RuntimeQuestionSchema)({
      ...receiptQuestion,
      predicate: "ordered-import",
    })
    expect(Result.isSuccess(receipt)).toBe(true)
    if (Result.isSuccess(receipt)) {
      expect(receipt.success.predicate).toBe("receipt-for-same-change")
    }
    expect(Result.isFailure(foreignPredicate)).toBe(true)

    const ordering = opened(orderedImport)
    const search = opened(localeSearch)
    const mapped = experienceFromRuntimeLesson(lesson)
    expect(Result.isSuccess(mapped)).toBe(true)
    if (Result.isFailure(mapped)) {
      return
    }
    expect(mapped.success.decision.id).toBe("retry-after-receipt")
    expect(JSON.stringify(mapped.success)).not.toContain("predicate")
    expect(JSON.stringify(mapped.success)).not.toContain(lesson.statement)

    const sameObservation = ordering.interpretations.filter(
      (item) => item.observationId === "same-account-reversal",
    )
    expect(sameObservation.map((item) => item.status).sort()).toEqual([
      "established",
      "hypothesis",
    ])
    expect(search.advice?.interpretationId).toBe("legacy-locale-rules")
    expect(
      search.interpretations.some((item) => item.account.includes("incident")),
    ).toBe(true)
  })

  it("keeps a hypothesis from acting as advice and strips undisclosed bodies", () => {
    const ordering = opened(orderedImport)
    const { advice, ...withoutAdvice } = ordering
    expect(advice?.alternativeId).toBe("order-within-account")
    const hypothesis = opened({
      ...withoutAdvice,
      interpretations: ordering.interpretations.map((item) => ({
        ...item,
        status: "hypothesis" as const,
      })),
    })
    expect(hypothesis.advice).toBeUndefined()
    expect(projectEngineeringExperience(hypothesis, "hosted").advice).toBeNull()

    const hosted = JSON.stringify(
      projectEngineeringExperience(ordering, "hosted"),
    )
    const searchExperience = opened(localeSearch)
    const search = JSON.stringify(
      projectEngineeringExperience(searchExperience, "hosted"),
    )
    const localSearch = JSON.stringify(
      projectEngineeringExperience(searchExperience, "repository"),
    )
    const mapped = experienceFromRuntimeLesson(lesson)
    if (Result.isFailure(mapped)) {
      return
    }
    const receipt = JSON.stringify(
      projectEngineeringExperience(mapped.success, "hosted"),
    )
    expect(hosted).not.toContain("account-order.test.ts")
    expect(hosted).not.toContain("history-does-not-explain-why")
    expect(search).not.toContain("locale-normalization.test.ts")
    expect(search).not.toContain("v1.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
    expect(localSearch).not.toContain(
      "v1.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    )
    expect(search).not.toContain("copied-incident-is-not-support")
    expect(receipt).not.toContain(citation)
    expect(receipt).not.toContain(lesson.test)
    expect(receipt).not.toContain(lesson.path)
    expect(receipt).toContain("require-committed-receipt")
  })

  it("rejects an invalid role, ambiguous scope, unsafe path, contradictory revision and unsupported finding", () => {
    const ordering = opened(orderedImport)
    expect(
      Result.isFailure(
        decode({
          ...ordering,
          observations: ordering.observations.map((item) => ({
            ...item,
            _tag: "Advice",
          })),
        }),
      ),
    ).toBe(true)
    expect(
      Result.isFailure(
        decode({
          ...ordering,
          applicability: {
            includes: ["shared-account-ledger"],
            excludes: ["shared-account-ledger"],
          },
        }),
      ),
    ).toBe(true)
    expect(
      Result.isFailure(
        decode({
          ...ordering,
          verification: { _tag: "Test", path: "../secret.test.ts" },
        }),
      ),
    ).toBe(true)
    expect(
      Result.isFailure(
        decode({
          ...ordering,
          verification: { _tag: "Test", path: "incidents/outage.test.ts" },
        }),
      ),
    ).toBe(true)
    expect(
      Result.isFailure(
        decode({
          ...ordering,
          revisionIdentity: { revision: 2 },
        }),
      ),
    ).toBe(true)
    expect(
      Result.isFailure(
        decode({
          ...ordering,
          interpretations: ordering.interpretations.map((item) =>
            item.id === "revert-motivation"
              ? { ...item, status: "established" }
              : item,
          ),
        }),
      ),
    ).toBe(true)
    expect(
      Result.isFailure(
        decode({
          ...ordering,
          advice: {
            ...ordering.advice,
            interpretationId: "serialize-every-account",
          },
        }),
      ),
    ).toBe(true)
    expect(
      Result.isFailure(
        decode({
          ...orderedImport,
          observations: [
            {
              ...orderedImport.observations[0],
              note: "raw incident transcript",
            },
          ],
        }),
      ),
    ).toBe(true)
  })
})
