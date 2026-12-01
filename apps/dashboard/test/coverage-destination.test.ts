import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import {
  coverageQuestion,
  storedPullRequest,
} from "../features/coverage-exceptions/coverage-destination"
import { CoverageRows } from "../features/coverage-exceptions/coverage-page"
import { RuntimeCitationContext } from "../features/runs/investigation/runtime-citation"

const pullRequest = {
  url: "https://github.com/example/bookings/pull/14",
  number: 14,
  branch: "flowmark/connect-worker-production",
  headSha: "a".repeat(40),
}
const installation = {
  id: "installation",
  repository: "example/bookings",
  environment: "production",
  service: "worker",
  status: "active" as const,
  coldStartStatus: "pending-eligible-traffic" as const,
  coldStart: {
    pending: "Awaiting eligible traffic.",
    readyForLiveTraffic: false,
  },
  bootstrapPr: pullRequest,
  assessments: [
    {
      status: "partial" as const,
      limitation: "immature" as const,
      questionId: "booking.receipt-link",
      questionRevision: 2,
      release: `sha256:${"a".repeat(64)}`,
      window: {
        start: "2026-11-01T00:00:00.000Z",
        end: "2026-11-02T00:00:00.000Z",
      },
      assessedAt: "2026-11-02T00:00:00.000Z",
    },
  ],
}
const renderRows = (
  entry: Parameters<
    typeof CoverageRows
  >[0]["coverage"]["installations"][number],
) =>
  renderToStaticMarkup(
    createElement(CoverageRows, {
      coverage: { installations: [entry], truncated: false },
      filtered: true,
    }),
  )

describe("stored coverage", () => {
  it("reads the question filter and does not take the URL verdict or repair action", () => {
    const query = {
      question: "booking.receipt-link",
      status: "stale",
      repair: pullRequest.url,
    }
    expect(coverageQuestion(query)).toBe("booking.receipt-link")
    expect(
      coverageQuestion({ question: ["booking.receipt-link"] }),
    ).toBeUndefined()
    const noPullRequest = renderRows({ ...installation, bootstrapPr: null })
    expect(noPullRequest).toContain("pr-not-opened")
    expect(noPullRequest).toContain("pending-eligible-traffic")
    expect(noPullRequest).toContain("partial")
    expect(noPullRequest).toContain("immature")
    expect(noPullRequest).not.toContain(query.repair)
    expect(noPullRequest).not.toContain(query.status)
    expect(renderRows(installation)).toContain(pullRequest.url)
    expect(
      storedPullRequest({ ...installation, repository: "another/bookings" }),
    ).toBeNull()
  })

  it("renders empty and revoked states without the stale case body or pull request", () => {
    const empty = renderToStaticMarkup(
      createElement(CoverageRows, {
        coverage: { installations: [], truncated: false },
        filtered: false,
      }),
    )
    expect(empty).toContain("Unavailable")
    const revoked = renderRows({ ...installation, status: "revoked" })
    expect(revoked).toContain("revoked")
    expect(revoked).not.toContain(installation.assessments[0]!.questionId)
    expect(revoked).not.toContain(pullRequest.url)
  })
})

describe("citation context", () => {
  it("shows sealed revision classes and keeps stale lessons out of instructions", () => {
    const statement =
      "Require a matching logical change before treating a later confirmation as settlement."
    const view = renderToStaticMarkup(
      createElement(RuntimeCitationContext, {
        revisionClasses: ["reported-current", "diff-affected"],
        lessons: [
          {
            id: "confirmation",
            status: "stale",
            staleReason: "behavior-revision-changed",
            statement,
            test: "confirmation.test.ts",
            challengedAssumption: null,
          },
        ],
      }),
    )
    expect(view).toContain("reported-current")
    expect(view).toContain("diff-affected")
    expect(view).toContain("The serving interval remains unknown.")
    expect(view).toContain("behavior-revision-changed")
    expect(view).not.toContain(statement)
    const assumption = "A later confirmation identifies the original change."
    const applicable = renderToStaticMarkup(
      createElement(RuntimeCitationContext, {
        revisionClasses: ["reported-current"],
        lessons: [
          {
            id: "confirmation",
            status: "reviewed-constraint",
            staleReason: null,
            statement,
            test: "confirmation.test.ts",
            challengedAssumption: assumption,
          },
        ],
      }),
    )
    expect(applicable).toContain(statement)
    expect(applicable).toContain(assumption)
    expect(
      renderToStaticMarkup(
        createElement(RuntimeCitationContext, {
          revisionClasses: ["historical"],
        }),
      ),
    ).not.toContain("Reviewed lessons")
  })
})
