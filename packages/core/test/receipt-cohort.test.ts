import { describe, expect, it } from "vitest"
import {
  classifyReceiptCohort,
  receiptCohortStatement,
} from "../src/receipt-cohort.js"
describe("receipt cohort", () => {
  it("labels the latest receipt and an older receipt without a serving claim", () => {
    const latest = classifyReceiptCohort({
      deploymentIds: ["newer"],
      latestDeploymentIds: ["newer"],
      scanTruncated: false,
    })
    const historical = classifyReceiptCohort({
      deploymentIds: ["older"],
      latestDeploymentIds: ["newer"],
      scanTruncated: false,
    })
    expect(latest.receiptClass).toBe("reported-current")
    expect(historical.receiptClass).toBe("historical")
    expect(latest.statement).toBe(receiptCohortStatement)
    expect(latest.statement).not.toContain("was serving")
    expect(historical.rateWithheld).toBe(false)
  })

  it("withholds a rate for mixed receipts and an incomplete scan", () => {
    const mixed = classifyReceiptCohort({
      deploymentIds: ["older", "newer"],
      latestDeploymentIds: ["newer"],
      scanTruncated: false,
    })
    const unknown = classifyReceiptCohort({
      deploymentIds: ["older"],
      latestDeploymentIds: ["newer"],
      scanTruncated: true,
    })
    expect(mixed).toMatchObject({
      receiptClass: "mixed-receipts",
      receiptIds: ["older", "newer"],
      rateWithheld: true,
    })
    expect(unknown).toMatchObject({
      receiptClass: "unknown",
      classMayBeIncomplete: true,
      rateWithheld: true,
    })
    expect(unknown.statement).toContain("not an interval")
  })
})
