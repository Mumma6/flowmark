export function assertScenarioReports(reports, expectedIds) {
  const expected = new Set(expectedIds)
  const seen = new Set()
  for (const report of reports) {
    if (
      !expected.has(report.goldId) ||
      seen.has(report.goldId) ||
      report.contract !== "pass" ||
      report.measurement !== "interface-only" ||
      report.inaccurateRecall !== 0 ||
      report.missedRelevant !== 0 ||
      report.addedDisclosure !== 0 ||
      !report.blind ||
      !report.applicationPassed
    ) {
      throw new Error("Invalid, duplicate or failed scenario report")
    }
    seen.add(report.goldId)
  }
  if (seen.size !== expected.size)
    throw new Error("Incomplete scenario reports")
  if (
    !reports.some(({ outcome }) => outcome === "improved") ||
    !reports.some(({ outcome }) => outcome === "parity") ||
    !reports.some(({ outcome }) => outcome === "valid-silence")
  )
    throw new Error("Required outcomes missing")
}
