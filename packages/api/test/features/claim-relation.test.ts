import { Array } from "effect"
import { describe, expect, it } from "vitest"
import { relateClaim } from "../../src/features/workflows/rules/claim-relation.js"

const predicates = [
  "receipt-for-same-change",
  "confirmation-for-same-change",
] as const

describe("claim relation", () => {
  it("keeps a different change citable as an assumption, not a violation", () => {
    Array.forEach(predicates, (predicate) => {
      const relation = relateClaim({
        predicate,
        distinction: "different-change",
        runCompleted: true,
        prohibitedHandlingObserved: false,
      })
      expect(relation.verdict).toBe("no-violation")
      expect(relation.reason).toBe("different-change")
      expect(relation.next).toBe("investigate")
      expect(relation.challengedAssumption).toEqual(expect.any(String))
      expect(relation.challengedAssumption).not.toMatch(/violat|failed/i)
    })
  })

  it("withholds a violation when the run completed or the handling was not observed", () => {
    const absent = [
      relateClaim({
        predicate: "receipt-for-same-change",
        distinction: null,
        runCompleted: true,
        prohibitedHandlingObserved: false,
      }),
      relateClaim({
        predicate: "confirmation-for-same-change",
        distinction: null,
        runCompleted: false,
        prohibitedHandlingObserved: false,
      }),
      relateClaim({
        predicate: "confirmation-for-same-change",
        distinction: "same-change",
        runCompleted: true,
        prohibitedHandlingObserved: false,
      }),
    ]
    Array.forEach(absent, (relation) => {
      expect(relation.verdict).toBe("no-violation")
      expect(relation.reason).not.toBe("prohibited-handling")
      expect(relation.challengedAssumption).toBeNull()
      expect(relation.next).toBe("none")
    })
    expect(absent.map((relation) => relation.reason)).toEqual([
      "completed-run",
      "missing-handling",
      "completed-run",
    ])
  })

  it("records a violation only from observed prohibited handling", () => {
    const relation = relateClaim({
      predicate: "confirmation-for-same-change",
      distinction: "different-change",
      runCompleted: true,
      prohibitedHandlingObserved: true,
    })
    expect(relation).toMatchObject({
      verdict: "violated",
      reason: "prohibited-handling",
      next: "investigate",
      challengedAssumption:
        "A later confirmation was treated as settlement without a matching change.",
    })
  })
})
