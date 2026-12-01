import { describe, expect, it } from "vitest"
import {
  retiredStudioDestination,
  hasRetiredEvidenceSelection,
} from "../features/shell/retired-studio-route"

describe("retired Studio routes", () => {
  it("forwards the exact run or citation without copying foreign navigation", () => {
    const runId = "11111111-1111-4111-8111-111111111111"
    expect(retiredStudioDestination({ runId, next: "//example.com" })).toBe(
      `/runs/${runId}`,
    )
    expect(retiredStudioDestination({ citation: "v1.sealed", runId })).toBe(
      "/runs/citation#v1.sealed",
    )
    expect(
      retiredStudioDestination({
        citation: "https://example.com",
        runId: "../settings",
      }),
    ).toBe("/coverage")
  })
  it("maps a workflow detail link to an Evidence filter", () => {
    const result = new URL(
      retiredStudioDestination(
        { search: "correlation", view: "analytics" },
        "payment & receipt",
      ),
      "https://studio.example",
    )
    expect(result.pathname).toBe("/runs")
    expect(Object.fromEntries(result.searchParams)).toEqual({
      workflow: "payment & receipt",
      search: "correlation",
    })
  })
})

it.each([
  { runId: ["11111111-1111-4111-8111-111111111111"] },
  { citation: ["v1.sealed", "v1.other"] },
  { citation: "v1." },
  { citation: "v1." + "a".repeat(8192) },
  { runId: "../settings", next: "https://foreign.example" },
])("does not widen invalid or repeated evidence selectors %j", (params) => {
  expect(retiredStudioDestination(params)).toBe("/coverage")
})

it("retains a valid run when an accompanying citation is invalid", () => {
  const runId = "11111111-1111-4111-8111-111111111111"
  expect(
    retiredStudioDestination({ runId, citation: "https://foreign.example" }),
  ).toBe(`/runs/${runId}`)
})

it.each([
  { shared: "old" },
  { capture: "old" },
  { saved: "old" },
  { shared: ["first", "second"] },
  { capture: "../foreign" },
])(
  "retires object selectors without inferring access or existence %j",
  (params) => {
    expect(hasRetiredEvidenceSelection(params)).toBe(true)
    expect(
      hasRetiredEvidenceSelection({
        ...params,
        runId: "11111111-1111-4111-8111-111111111111",
      }),
    ).toBe(false)
    expect(
      hasRetiredEvidenceSelection({ ...params, citation: "v1.sealed" }),
    ).toBe(false)
  },
)
