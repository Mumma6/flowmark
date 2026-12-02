import { Array } from "effect"
import { expect, it } from "vitest"
import { rankDecisionMatches } from "../src/decision-matching.js"

it("bounds noisy and many-revision recall without letting copied accounts monopolize the page", () => {
  const relevant = {
    id: "ordering",
    revision: 1,
    repository: "team/app",
    decision: {
      id: "parallel-import",
      alternatives: [
        { id: "serial", cue: "serial" },
        { id: "parallel", cue: "parallel" },
      ],
    },
    scope: { behavior: "import", contract: "ordered" },
  }
  const change = {
    repository: relevant.repository,
    scope: relevant.scope,
    cues: ["serial", "parallel"],
  }
  const noise = Array.makeBy(1000, (index) => ({
    ...relevant,
    id: `noise-${index}`,
    scope: { ...relevant.scope, contract: "other" },
  }))
  const duplicate = Array.makeBy(1000, () => relevant)
  const result = rankDecisionMatches(change, [...noise, ...duplicate])
  expect(result).toEqual(
    rankDecisionMatches(change, [...duplicate, ...noise].reverse()),
  )
  expect(result.candidates).toHaveLength(1)
  expect(result.candidates[0]?.reason).toBe("behavior-and-alternatives")
  const history = rankDecisionMatches(
    change,
    Array.makeBy(100, (index) => ({ ...relevant, revision: index + 1 })),
  )
  expect(history.truncated).toBe(true)
  expect(history.candidates).toHaveLength(5)
  expect(
    new TextEncoder().encode(JSON.stringify(history)).byteLength,
  ).toBeLessThan(4096)
  expect(
    rankDecisionMatches(
      { ...change, cues: [], scope: { behavior: "ui" } },
      noise,
    ).status,
  ).toBe("silent")
})
