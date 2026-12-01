import { describe, expect, it } from "vitest"
import { windowLabel } from "../features/period/period"

const current = {
  startedAfter: "2026-10-23T00:00:00.000Z",
  startedBefore: "2026-10-30T00:00:00.000Z",
  totalRuns: 10,
  finishedRuns: 8,
  completedRuns: 6,
  failedRuns: 2,
  successRate: 75,
  medianDurationMs: 400,
  p95DurationMs: 1250,
}
const previous = {
  ...current,
  totalRuns: 8,
  successRate: 60,
  p95DurationMs: 1000,
}

describe("Overview metric populations", () => {
  it("labels half-open UTC windows with the actual last included calendar day", () => {
    expect(windowLabel(current)).toBe("2026-10-23 – 2026-10-29")
    expect(
      windowLabel({
        startedAfter: "2026-12-26T00:00:00.000Z",
        startedBefore: "2027-01-02T00:00:00.000Z",
      }),
    ).toBe("2026-12-26 – 2027-01-01")
  })
})
