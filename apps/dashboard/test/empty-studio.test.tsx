import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, expect, it, vi } from "vitest"
import EvidenceHome from "../app/(dashboard)/page"
import { explorerDefaults } from "../features/runs/explorer/explorer-filters"

const query = vi.hoisted(() => ({
  project: vi.fn(),
  explorer: vi.fn(),
  params: new URLSearchParams(),
}))
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useSearchParams: () => query.params,
}))
vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: { workflows: [] } }),
}))
vi.mock("../features/platform/api-trpc", () => ({
  useTRPC: () => ({ workflow: { discover: { queryOptions: () => ({}) } } }),
}))
vi.mock("../features/projects/project-context", () => ({
  useProject: query.project,
}))
vi.mock("../features/runs/explorer/use-run-explorer", () => ({
  useRunExplorer: query.explorer,
}))
const success = { isSuccess: true, isPending: false, error: null }
const render = () => renderToStaticMarkup(createElement(EvidenceHome))
beforeEach(() => {
  query.params = new URLSearchParams()
  query.project.mockReturnValue({
    current: { id: "11111111-1111-4111-8111-111111111111", role: "viewer" },
    pending: false,
    error: null,
  })
  query.explorer.mockReturnValue({
    filters: { ...explorerDefaults },
    list: { ...success },
    runs: [],
    total: 0,
    pageIndex: 0,
  })
})

it("offers a calm empty project without analytics, filters or pagination", () => {
  const html = render()
  expect(html).toContain("No recorded executions")
  expect(html).toContain("Connect your coding agent")
  expect(html).toContain("/connect")
  expect(html).not.toMatch(
    /Period analytics|All filters|Previous|Install|verified/,
  )
})

it.each(["project", "list"] as const)(
  "keeps %s failures explicit even with a cached zero count",
  (source) => {
    const failure = {
      isSuccess: false,
      error: { message: "Network unavailable" },
    }
    if (source === "project") {
      query.project.mockReturnValue({ ...query.project(), ...failure })
    } else {
      query.explorer.mockReturnValue({ ...query.explorer(), list: failure })
    }
    const html = render()
    expect(html).toContain("Could not load data")
    expect(html).not.toContain("No recorded executions")
  },
)

it("keeps loading distinct from a confirmed empty project", () => {
  query.explorer.mockReturnValue({
    ...query.explorer(),
    list: { isSuccess: false, isPending: true, error: null },
  })
  const html = render()
  expect(html).toContain("Loading project data")
  expect(html).not.toContain("No recorded executions")
})

it("keeps an empty filtered view actionable without claiming an empty project", () => {
  query.explorer.mockReturnValue({
    ...query.explorer(),
    filters: { ...explorerDefaults, status: "Failed" },
  })
  const html = render()
  expect(html).toContain("No runs match this view.")
  expect(html).toContain("Clear filters")
  expect(html).not.toContain("No recorded executions")
})

it("preserves an invalid evidence selection warning on an empty project", () => {
  query.params.set("selection", "damaged")
  expect(render()).toContain("Period selection unavailable")
})

it("shows the first received execution without a period snapshot", () => {
  query.explorer.mockReturnValue({
    ...query.explorer(),
    total: 1,
    runs: [
      {
        id: "22222222-2222-4222-8222-222222222222",
        externalId: "import-42",
        workflow: "invoice.import",
        status: "Running",
        startedAt: "2026-11-17T12:00:00Z",
        durationMs: null,
        outcome: null,
        result: null,
      },
    ],
  })
  const html = render()
  expect(html).toContain("invoice.import")
  expect(html).toContain("No final outcome")
  expect(html).toContain("Not reported")
  expect(html).not.toContain("No recorded executions")
  expect(html).not.toMatch(
    /Period analytics|Process health|Saved investigations/,
  )
})

it("keeps Evidence as the destination when diagnostic access is restricted", () => {
  query.project.mockReturnValue({
    current: { id: "business", role: "business" },
    pending: false,
    error: null,
  })
  query.params.set("businessSelection", "synthetic")
  const html = render()
  expect(html).toContain("Evidence")
  expect(html).toContain("requires diagnostic access")
  expect(html).not.toContain("Business workspace")
})
