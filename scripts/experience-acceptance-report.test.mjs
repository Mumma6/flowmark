import assert from "node:assert/strict"
import { it } from "node:test"
import { assertScenarioReports } from "./experience-acceptance-report.mjs"

const expected = ["payments", "ordering", "search"]
const reports = ["improved", "parity", "valid-silence"].map(
  (outcome, index) => ({
    goldId: expected[index],
    outcome,
    contract: "pass",
    blind: true,
    applicationPassed: true,
  }),
)
it("requires complete unique successful scenario execution", () => {
  assert.doesNotThrow(() => assertScenarioReports(reports, expected))
  assert.throws(
    () => assertScenarioReports(reports.slice(1), expected),
    /Incomplete/,
  )
  assert.throws(
    () => assertScenarioReports([...reports, reports[0]], expected),
    /duplicate/,
  )
  assert.throws(
    () =>
      assertScenarioReports(
        [{ ...reports[0], applicationPassed: false }, ...reports.slice(1)],
        expected,
      ),
    /failed/,
  )
  assert.throws(
    () =>
      assertScenarioReports(
        [{ ...reports[0], blind: false }, ...reports.slice(1)],
        expected,
      ),
    /failed/,
  )
  assert.throws(
    () =>
      assertScenarioReports(
        reports.map((report) => ({ ...report, outcome: "parity" })),
        expected,
      ),
    /outcomes/,
  )
})
