import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import {
  coverageHandoffHandle,
  coverageQuestion,
  storedPullRequest,
} from "../features/coverage-exceptions/coverage-destination"
import {
  CoverageHandoffPanel,
  CoverageRows,
} from "../features/coverage-exceptions/coverage-page"
import {
  CitationExampleSummary,
  RuntimeCitationContext,
} from "../features/runs/investigation/runtime-citation"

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

describe("coverage handoff", () => {
  it("keeps a computed selection separate from a saved assessment", () => {
    const computed = renderToStaticMarkup(
      createElement(CoverageHandoffPanel, {
        handoff: {
          status: "computed",
          recorded: false,
          asOf: Date.parse("2026-11-02T00:00:00.000Z"),
          scope: {
            questionId: "booking.receipt-link",
            questionRevision: 2,
            environment: "production",
            window: {
              start: "2026-11-01T00:00:00.000Z",
              end: "2026-11-02T00:00:00.000Z",
            },
            bindingId: null,
            deploymentId: null,
          },
          saved: null,
        },
      }),
    )
    expect(computed).toContain("Computed selection")
    expect(computed).toContain("not saved")
    expect(computed).toContain("No saved assessment for this question.")
    const expired = renderToStaticMarkup(
      createElement(CoverageHandoffPanel, {
        handoff: {
          status: "expired",
          recorded: false,
          recoverable: {
            questionId: "booking.receipt-link",
            questionRevision: 2,
            window: {
              start: "2026-11-01T00:00:00.000Z",
              end: "2026-11-02T00:00:00.000Z",
            },
          },
        },
      }),
    )
    expect(expired).toContain("Selection expired")
    expect(expired).toContain("previous result is not shown")
    const unavailable = renderToStaticMarkup(
      createElement(CoverageHandoffPanel, {
        handoff: { status: "unavailable" },
      }),
    )
    expect(unavailable).toContain("Handoff unavailable")
    expect(unavailable).not.toContain("booking.receipt-link")
  })
})

describe("stored coverage", () => {
  it("reads the question filter and does not take the URL verdict or repair action", () => {
    const query = {
      question: "booking.receipt-link",
      status: "stale",
      repair: pullRequest.url,
      discovery: "matched",
      readiness: "verified",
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
    expect(noPullRequest).not.toContain(query.discovery)
    expect(noPullRequest).not.toContain(query.readiness)
    expect(renderRows(installation)).toContain(
      "Stored installation pull request",
    )
    expect(renderRows(installation)).toContain("Saved assessment")
    expect(renderRows(installation)).toContain(pullRequest.url)
    expect(coverageHandoffHandle("#v1.abc")).toBe("v1.abc")
    expect(coverageHandoffHandle("?status=observed")).toBeUndefined()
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

describe("citation relationship", () => {
  const render = (
    relationship: {
      basis: "pinned" | "fresh"
      explanation: string
      roles: readonly string[]
    } | null,
    selection = "contrasting",
  ) =>
    renderToStaticMarkup(
      createElement(CitationExampleSummary, { selection, relationship }),
    )

  it("renders different truthful explanations and keeps a generic run ordinary", () => {
    const matching = render(
      {
        basis: "pinned",
        explanation:
          "The pinned attempt and confirmation refer to the same change. This is the original pinned selection, not a fresh sample.",
        roles: ["attempt", "confirmation"],
      },
      "representative",
    )
    const different = render({
      basis: "pinned",
      explanation:
        "The pinned confirmation refers to a different change than the attempt. This is the original pinned selection, not a fresh sample.",
      roles: ["attempt", "confirmation"],
    })
    expect(matching).toContain("same change")
    expect(different).toContain("different change")
    expect(matching).not.toContain("different change")
    expect(render(null)).toBe(
      renderToStaticMarkup(
        createElement(CitationExampleSummary, {
          selection: "contrasting",
          relationship: null,
        }),
      ),
    )
    expect(render(null)).toContain("contrasting execution")
    expect(render(null)).not.toContain("Pinned question case")
  })

  it("labels a fresh selection separately and hides nothing protected in the copy", () => {
    const fresh = render({
      basis: "fresh",
      explanation:
        "The pinned confirmation refers to a different change than the attempt.",
      roles: ["attempt", "confirmation"],
    })
    expect(fresh).toContain(
      "This is a fresh selection, not the original pinned sample.",
    )
    expect(fresh).not.toContain("hmac-sha256:")
    expect(fresh).not.toContain("Did the later")
  })
})
