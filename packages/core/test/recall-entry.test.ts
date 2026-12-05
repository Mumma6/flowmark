import { describe, expect, it } from "vitest"
import { prepareRecallEntry } from "../src/recall-entry.js"
import { renderAgentEntryInstruction } from "../src/agent-entry.js"

const candidate = {
  id: "ordering",
  revision: 1,
  repository: "team/app",
  scope: { behavior: "import" },
  decision: {
    id: "parallel-import",
    alternatives: [
      { id: "parallel", cue: "parallel" },
      { id: "ordered", cue: "ordered" },
    ],
  },
}
const input = {
  change: "consequential" as const,
  anchors: {
    repository: "team/app",
    scope: { behavior: "import" },
    cues: ["parallel", "ordered"],
  },
  reviewedCandidates: [candidate],
  remote: "authorized" as const,
  decisionContract: true,
}

describe("ordinary recall entry", () => {
  it("finds a reviewed choice from source-derived alternatives without an experience id", () => {
    const result = prepareRecallEntry(input)
    expect(result.local).toMatchObject({
      status: "matched",
      candidates: [{ id: "ordering" }],
    })
    expect(result.request).toEqual({
      tool: "context_for_change",
      repository: "team/app",
      decision: { decisionId: undefined, cues: ["parallel", "ordered"] },
    })
    expect(JSON.stringify(result.request)).not.toContain("ordering")
  })
  it("retains repository reasoning after denial and supports legacy negotiation", () => {
    expect(prepareRecallEntry({ ...input, remote: "denied" })).toMatchObject({
      status: "denied",
      request: null,
      local: { status: "matched" },
    })
    expect(
      prepareRecallEntry({ ...input, decisionContract: false }).request,
    ).not.toHaveProperty("decision")
    expect(prepareRecallEntry({ ...input, change: "formatting-only" })).toEqual(
      { status: "skipped", local: null, request: null },
    )
  })
  it("installs bounded disclosure and manual fallback instructions", () => {
    const text = renderAgentEntryInstruction({
      projectId: "project",
      repository: "team/app",
      service: "worker",
      environment: "test",
      mcpOrigin: "https://example.test/mcp",
      capabilities: { question: false, repair: false },
    })
    expect(text).toContain("formatting-only")
    expect(text).toContain("Never send private incident prose")
    expect(text).toContain("manual repository reasoning")
    expect(text).toContain("optional-decision-field")
  })
})
