import { basename } from "node:path"
import { Array, Effect, Option, Schema } from "effect"
import { CommandConfigurationError } from "../environment/error.js"

export const expectedDatabaseCases = [
  "created projects return the stored timestamp with a timezone offset",
  "compact facts preserve raw historical populations, ordering, ownership and repair",
  "only accepted inserts change facts, including continuation and late terminal decisions",
  "delegated grant reads intersect membership, reject non-members and stale rows, and survive concurrent consent",
] as const

export const expectedServerFiles = [
  "authenticated-ingestion",
  "ingestion",
  "browser-ingestion",
  "attempts",
  "business-insights",
  "peer-comparison",
  "safe-operation-errors",
  "runtime-question",
  "expectations",
  "auth-perimeter",
  "durable-auth-limits",
  "storage-failure",
  "public-run-read",
  "reference-journey",
  "reference-journey-edge-cases",
  "two-session-loop",
  "repository-installation",
  "native-installation-webhook",
  "mcp-agent-access",
] as const

/** Stable semantic gates: renaming or removing one requires an explicit coverage decision. */
export const expectedServerCases = {
  "two-session-loop": [
    "persisted fixture loop across two sessions lets a second reader use the stored distinction and hides it after revocation",
    "persisted fixture loop across two sessions connects and reads back both synthetic sample payment revisions",
  ],
  "repository-installation": [
    "repository installation disposable readback and webhook boundary verifies one permitted observation with separate deploy, write and read identities",
    "repository installation bootstrap preparation reconciles a provider PR after an actual final persistence failure",
    "repository installation bootstrap preparation rejects a paused provider write after persisted revoke",
    "repository installation bootstrap preparation rejects a paused provider write after persisted reconnect",
  ],
  "native-installation-webhook": [
    "native GitHub webhook HTTP and stored lifecycle authenticates provider payloads, updates both environments, and confines removal before app-wide uninstall",
  ],
  "mcp-agent-access": [
    "protected MCP HTTP adapter returns only the granted project scope from get_connection",
    "protected MCP HTTP adapter accepts reference investigation and denies adjacent authority",
    "protected MCP HTTP adapter binds real signed provider consent to the selected account and projects before code exchange",
  ],
  "runtime-question": [
    "committed receipt question through SDK, transaction and scoped reads distinguishes the original request, a different request and a genuine rollback",
    "committed receipt question through SDK, transaction and scoped reads requires the linked, other-change and unlinked confirmation fixtures",
  ],
} as const

const invalid = () =>
  new CommandConfigurationError({
    reason:
      "Integration report is malformed, failed, skipped, or missing required coverage. Inspect the saved test reports.",
  })

export const verifyDatabaseReport = Effect.fn("verifyDatabaseReport")(
  function* (tap: string) {
    const summary = (name: string) => {
      const matches = [...tap.matchAll(new RegExp(`^# ${name} (\\d+)$`, "gm"))]
      return matches.length === 1 ? Number(matches[0]?.[1]) : NaN
    }
    const passed = Array.map(
      [...tap.matchAll(/^ok \d+ - (.+)$/gm)],
      (match) => match[1],
    )
    if (
      !Number.isSafeInteger(summary("tests")) ||
      summary("tests") < expectedDatabaseCases.length ||
      summary("pass") !== summary("tests") ||
      /^\s*not ok /m.test(tap) ||
      /^\s*ok \d+ - .+ # (?:SKIP|TODO)\b/im.test(tap) ||
      summary("fail") !== 0 ||
      summary("skipped") !== 0 ||
      summary("cancelled") !== 0 ||
      summary("todo") !== 0 ||
      !Array.every(
        expectedDatabaseCases,
        (name) => Array.filter(passed, (test) => test === name).length === 1,
      )
    ) {
      return yield* invalid()
    }
  },
)

const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))
const ServerReport = Schema.Struct({
  success: Schema.Literal(true),
  numTotalTests: Count,
  numPassedTests: Count,
  numPendingTests: Schema.Literal(0),
  numFailedTests: Schema.Literal(0),
  numTodoTests: Schema.Literal(0),
  numTotalTestSuites: Count,
  numPassedTestSuites: Count,
  numFailedTestSuites: Schema.Literal(0),
  numPendingTestSuites: Schema.Literal(0),
  testResults: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      status: Schema.Literal("passed"),
      assertionResults: Schema.Array(
        Schema.Struct({
          fullName: Schema.String.check(Schema.isMinLength(1)),
          status: Schema.Literal("passed"),
        }),
      ).check(Schema.isMinLength(1)),
    }),
  ).check(Schema.isMinLength(1)),
})

export const verifyServerReport = Effect.fn("verifyServerReport")(function* (
  input: unknown,
) {
  const report = yield* Schema.decodeUnknownEffect(ServerReport)(input).pipe(
    Effect.mapError(invalid),
  )
  const assertions = Array.flatMap(
    report.testResults,
    (file) => file.assertionResults,
  )
  if (
    report.numTotalTests !== assertions.length ||
    report.numPassedTests !== report.numTotalTests ||
    report.numTotalTestSuites < report.testResults.length ||
    report.numPassedTestSuites !== report.numTotalTestSuites ||
    !Array.every(
      expectedServerFiles,
      (name) =>
        Array.filter(
          report.testResults,
          (file) => basename(file.name) === `${name}.test.ts`,
        ).length === 1,
    ) ||
    !Array.every(Object.entries(expectedServerCases), ([name, cases]) => {
      const file = Array.findFirst(
        report.testResults,
        (file) => basename(file.name) === `${name}.test.ts`,
      )
      return Array.every(cases, (fullName) =>
        file.pipe(
          // The file check above also refuses duplicates; names are scoped to their owner.
          Option.exists(
            (file) =>
              Array.filter(
                file.assertionResults,
                (test) => test.fullName === fullName,
              ).length === 1,
          ),
        ),
      )
    })
  ) {
    return yield* invalid()
  }
})
