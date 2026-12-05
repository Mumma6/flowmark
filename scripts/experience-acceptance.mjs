import { assertScenarioReports } from "./experience-acceptance-report.mjs"
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"

const corpus = JSON.parse(
  readFileSync(
    new URL(
      "../packages/core/test/fixtures/judgment-corpus.json",
      import.meta.url,
    ),
    "utf8",
  ),
)
const expected = new Set(corpus.acceptance.map(({ goldId }) => goldId))
const reports = []
for (const args of [
  [
    "--filter",
    "@flowmarkdev/core",
    "test",
    "test/ordering-session.test.ts",
    "test/search-session.test.ts",
  ],
  ["test:integration"],
]) {
  const run = spawnSync("pnpm", args, {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  })
  process.stdout.write(run.stdout ?? "")
  process.stderr.write(run.stderr ?? "")
  if (run.status !== 0) throw new Error("Scenario command failed")
  for (const line of (run.stdout ?? "").split("\n")) {
    const marker = line.indexOf("FLOWMARK_ACCEPTANCE ")
    if (marker >= 0)
      reports.push(
        JSON.parse(line.slice(marker + "FLOWMARK_ACCEPTANCE ".length)),
      )
  }
}
assertScenarioReports(reports, [...expected])
const revision = spawnSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8",
}).stdout.trim()
console.log(
  JSON.stringify(
    { revision, acceptance: "pass", measurement: "interface-only", reports },
    null,
    2,
  ),
)
