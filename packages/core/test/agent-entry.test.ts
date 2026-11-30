import { describe, expect, it } from "vitest"
import {
  AGENT_ENTRY_START,
  AGENT_ENTRY_END,
  CURSOR_AGENT_ENTRY_PATH,
  decideAgentEntry,
  mergeAgentEntryInstruction,
  renderAgentEntryInstruction,
  renderCursorAgentEntryRule,
  renderDecisionSummary,
  buildNodeBootstrapPrPlan,
} from "../src/index.js"

const scope = {
  projectId: "00000000-0000-4000-8000-000000000001",
  repository: "example/bookings",
  service: "worker",
  environment: "staging",
  mcpOrigin: "https://api.flowmark.dev/mcp",
  capabilities: { question: true, repair: false },
}

const citation = "https://studio.flowmark.dev/runs/citation#sample"

describe("agent entry for planning and review", () => {
  it("checks a ticket and a diff on Cursor, then carries only a citation", () => {
    const planning = decideAgentEntry({
      host: "cursor",
      session: "planning",
      change: "consequential",
      grant: "authorized",
      citationUrl: citation,
    })
    const review = decideAgentEntry({
      host: "cursor",
      session: "review",
      change: "consequential",
      grant: "authorized",
      citationUrl: citation,
    })
    expect(planning).toMatchObject({
      trigger: "cursor-rule",
      state: "checked",
      claim: "citation-only",
      tools: ["context_for_change", "explain_execution"],
    })
    expect(planning.reason).toContain("ticket")
    expect(review.reason).toContain("diff")
    const summary = renderDecisionSummary(review)
    expect(summary).toContain(citation)
    expect(summary).not.toMatch(/payload|hmac-sha256|bookingRef/i)
  })

  it("skips docs-only work, denies a revoked grant and withholds facts from other hosts and failed reads", () => {
    expect(
      decideAgentEntry({
        host: "cursor",
        session: "review",
        change: "docs-only",
        grant: "authorized",
        citationUrl: citation,
      }),
    ).toMatchObject({
      trigger: "cursor-rule",
      state: "deliberately-skipped",
      claim: "none",
      citationUrl: null,
    })
    expect(
      decideAgentEntry({
        host: "cursor",
        session: "planning",
        change: "consequential",
        grant: "revoked",
      }),
    ).toMatchObject({ state: "denied", claim: "none", tools: [] })
    expect(
      decideAgentEntry({
        host: "cursor",
        session: "planning",
        change: "consequential",
        grant: "read-failed",
      }).reason,
    ).toContain("No production fact")
    expect(
      decideAgentEntry({
        host: "other",
        session: "review",
        change: "consequential",
        grant: "authorized",
        citationUrl: citation,
      }),
    ).toMatchObject({
      trigger: "unsupported-host",
      state: "unavailable",
      citationUrl: null,
    })
  })

  it("installs the Cursor rule and preserves unrelated repository instructions on update", () => {
    const instruction = renderAgentEntryInstruction(scope)
    const rule = renderCursorAgentEntryRule(scope)
    expect(rule).toContain("alwaysApply: true")
    expect(rule).toContain("Repair proposals are not available")
    expect(rule).not.toContain("propose_observation_repair")
    expect(mergeAgentEntryInstruction("", instruction)).toBe(
      `${AGENT_ENTRY_START}\n${instruction}\n${AGENT_ENTRY_END}\n`,
    )
    const first = mergeAgentEntryInstruction(
      "# Repository\n\nKeep the release checklist.\n",
      instruction,
    )
    const revised = renderAgentEntryInstruction({
      ...scope,
      capabilities: { question: true, repair: true },
    })
    const after = "\r\n\r\n## Owner notes\r\nKeep this suffix exactly."
    const existing = first.trimEnd() + after
    const second = mergeAgentEntryInstruction(existing, revised)
    expect(second).toBe(
      `# Repository\n\nKeep the release checklist.\n\n${AGENT_ENTRY_START}\n${revised}\n${AGENT_ENTRY_END}${after}`,
    )
    expect(mergeAgentEntryInstruction(second, revised)).toBe(second)
    const plan = buildNodeBootstrapPrPlan({
      projectId: scope.projectId,
      installationId: "00000000-0000-4000-8000-000000000002",
      bindingId: "00000000-0000-4000-8000-000000000003",
      repository: scope.repository,
      service: scope.service,
      environment: scope.environment,
      policy: {
        allowedNamespaces: [{ kind: "entity", namespace: "booking" }],
        retentionDays: 30,
        maxEventBytes: 4096,
        maxOverheadMs: 10,
        maxEventsPerMinute: 60,
        allowRawPayloads: false,
      },
      coldStartStatus: "pending-deployment-receipt",
      apiOrigin: "https://api.flowmark.dev",
      mcpOrigin: scope.mcpOrigin,
      existingInstructions: "# Owners\n\nDo not rewrite this note.\n",
    })
    expect(plan.files.some((file) => file.path === "AGENTS.md")).toBe(false)
    expect(plan.agentEntry.preview).toBe(
      mergeAgentEntryInstruction(
        "# Owners\n\nDo not rewrite this note.\n",
        revised,
      ),
    )
    const generatedRule = plan.files.find(
      (file) => file.path === CURSOR_AGENT_ENTRY_PATH,
    )?.content
    expect(generatedRule).toBe(
      renderCursorAgentEntryRule({
        ...scope,
        capabilities: { question: true, repair: true },
      }),
    )
    expect(generatedRule).toContain(
      "Leave business labels and citation status out",
    )
    expect(generatedRule).not.toContain(
      "After release, call `evaluate_release` with that same review question",
    )
    expect(generatedRule?.match(/\bFLOWMARK_[A-Z_]+\b/g)).toEqual([
      "FLOWMARK_API_KEY",
      "FLOWMARK_REFERENCE_KEY",
      "FLOWMARK_DEPLOYMENT_TOKEN",
    ])
    expect(generatedRule).toMatchSnapshot()
  })
})

it("preserves every original byte when first appending a marked section", () => {
  const original =
    "# Owner instructions\r\nDo not remove trailing spaces.  \r\n\r\n  "
  const result = mergeAgentEntryInstruction(original, "Flowmark guidance.")
  expect(result.startsWith(original)).toBe(true)
  expect(mergeAgentEntryInstruction(result, "Flowmark guidance.")).toBe(result)
})

it.each([
  `${AGENT_ENTRY_START}\nOwner notes without a closing marker.`,
  `${AGENT_ENTRY_END}\nOwner notes.`,
  `${AGENT_ENTRY_END}\n${AGENT_ENTRY_START}`,
  `${AGENT_ENTRY_START}\n${AGENT_ENTRY_START}\n${AGENT_ENTRY_END}`,
  `${AGENT_ENTRY_START}\n${AGENT_ENTRY_END}\n${AGENT_ENTRY_END}`,
])(
  "rejects ambiguous markers without proposing replacement text: %s",
  (existing) => {
    expect(() =>
      mergeAgentEntryInstruction(existing, "Flowmark guidance."),
    ).toThrow()
  },
)
