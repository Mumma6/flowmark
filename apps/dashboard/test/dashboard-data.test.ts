import { afterEach, describe, expect, it, vi } from "vitest"
import { defaultIntelligenceQuery } from "../features/period/period"
import { type Run } from "../features/platform/api-types"
import { groupBy, paginate } from "../features/shared/collections"
import { formatDuration } from "../features/shared/format"

import { getRunDurationMs } from "../features/runs/models/run-presentation"

afterEach(() => {
  vi.useRealTimers()
})
const runs: Run[] = Array.from({ length: 40 }, (_, index) => ({
  id: `run-${index}`,
  externalId: `external-${index}`,
  workflow:
    index % 3 === 0
      ? "browser.invoice.import"
      : index % 3 === 1
        ? "invoice.import"
        : "inventory.sync",
  status:
    index % 4 === 0 ? "Failed" : index % 4 === 1 ? "Running" : "Completed",
  startedAt: new Date(Date.UTC(2026, 9, 25, 0, index)).toISOString(),
  durationMs: index % 4 === 1 ? null : index * 100,
  step: "source-loaded",
  result: index % 4 >= 2 ? { imported: index } : null,
  correlationId: index === 5 ? "request-special" : null,
  parentRunId: null,
}))

describe("bounded tables and grouping", () => {
  it("uses run timestamps, not operation durations, consistently with snapshot queries", () => {
    const started = { type: "started", timestamp: "2026-10-25T08:00:00.000Z" }
    const failed = { type: "failed", timestamp: "2026-10-25T08:00:00.064Z" }
    const completed = {
      type: "completed",
      timestamp: "2026-10-25T08:00:00.252Z",
    }
    expect(getRunDurationMs([started, failed])).toBe(64)
    expect(getRunDurationMs([completed, started, failed])).toBe(252)
    expect(getRunDurationMs([started])).toBeNull()
    expect(getRunDurationMs([failed])).toBeNull()
    expect(
      getRunDurationMs([
        started,
        { ...completed, timestamp: started.timestamp },
      ]),
    ).toBe(0)
  })

  it("paginates every match exactly once", () => {
    const pages = [1, 2, 3].flatMap((page) => paginate(runs, page, 15).items)
    expect(pages.map((run) => run.id)).toEqual(runs.map((run) => run.id))
    expect(new Set(pages.map((run) => run.id)).size).toBe(40)
    expect(paginate(runs, 1, 15).items).toHaveLength(15)
  })

  it("clamps a stale page after filtering and supports empty data", () => {
    expect(paginate(runs.slice(0, 2), 3, 15)).toMatchObject({
      page: 1,
      pages: 1,
      total: 2,
    })
    expect(paginate([], 8, 15)).toEqual({
      items: [],
      page: 1,
      pages: 1,
      total: 0,
    })
  })

  it("keeps a missing duration distinct from a zero-duration run", () => {
    expect(formatDuration(null)).toBe("Not reported")
    expect(formatDuration(0)).toBe("0 ms")
  })
})

describe("insight presentation", () => {
  it("builds adjacent UTC intelligence windows", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-10-27T09:00:00.000Z"))
    expect(defaultIntelligenceQuery("invoice.import")).toEqual({
      workflow: "invoice.import",
      currentStartedAfter: "2026-10-21T00:00:00.000Z",
      currentStartedBefore: "2026-10-28T00:00:00.000Z",
      previousStartedAfter: "2026-10-14T00:00:00.000Z",
      previousStartedBefore: "2026-10-21T00:00:00.000Z",
    })
  })
})
