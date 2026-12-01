import { describe, expect, it } from "vitest"
import { periodWindow } from "../features/period/period"

describe("period windows", () => {
  it("uses the same seven-day UTC cohort as the overview comparison", () => {
    const period = periodWindow(7, new Date("2026-10-27T09:00:00.000Z"))
    expect(period).toMatchObject({
      currentStartedAfter: "2026-10-21T00:00:00.000Z",
      currentStartedBefore: "2026-10-28T00:00:00.000Z",
      previousStartedAfter: "2026-10-14T00:00:00.000Z",
      previousStartedBefore: "2026-10-21T00:00:00.000Z",
      after: "2026-10-21",
      before: "2026-10-28",
    })
    expect(
      Date.parse(period.currentStartedBefore) -
        Date.parse(period.currentStartedAfter),
    ).toBe(7 * 86_400_000)
  })

  it("keeps a 30-day window inside the 31-day read limit", () => {
    const period = periodWindow(30, new Date("2026-10-27T09:00:00.000Z"))
    const current =
      Date.parse(period.currentStartedBefore) -
      Date.parse(period.currentStartedAfter)
    const previous =
      Date.parse(period.previousStartedBefore) -
      Date.parse(period.previousStartedAfter)
    expect(current).toBe(30 * 86_400_000)
    expect(previous).toBe(current)
    expect(period.previousStartedBefore).toBe(period.currentStartedAfter)
  })
})
