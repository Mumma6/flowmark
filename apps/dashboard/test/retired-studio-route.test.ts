import { describe, expect, it } from "vitest"
import { retiredStudioDestination } from "../features/shell/retired-studio-route"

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
