import { describe, expect, it } from "vitest"
import {
  buildRepositoryConnectPayload,
  defaultRepositoryConnectDraft,
  formatAllowedNamespaces,
  installationBootstrapView,
  recoveredSetupHandoff,
  installationColdStartSummary,
  installationStatusBadgeVariant,
  installationStatusLabel,
  parseAllowedNamespaces,
} from "../features/connect/repositories/repository-connection-model"

describe("repository connection UI model", () => {
  it("parses and deduplicates kind:namespace entries and defaults bare names to entity", () => {
    const parsed = parseAllowedNamespaces(
      "entity:booking, change:reschedule, booking, entity:booking, invalid:bad",
    )
    expect(parsed).toEqual([
      { kind: "entity", namespace: "booking" },
      { kind: "change", namespace: "reschedule" },
    ])
    expect(formatAllowedNamespaces(parsed)).toBe(
      "entity:booking, change:reschedule",
    )
  })

  it("builds a validated connect payload with narrow writer permissions and raw payloads disabled", () => {
    const result = buildRepositoryConnectPayload(
      "11111111-1111-4111-8111-111111111111",
      {
        ...defaultRepositoryConnectDraft,
        repository: "acme/checkout",
        service: "checkout-api",
        environment: "staging",
        externalInstallationId: "9001",
      },
    )
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.payload.host).toBe("github")
      expect(result.payload.runtime).toBe("node")
      expect(result.payload.policy.allowRawPayloads).toBe(false)
      expect(result.payload.policy.retentionDays).toBe(30)
    }
  })

  it("rejects empty namespace lists and invalid repository slugs", () => {
    const noNamespaces = buildRepositoryConnectPayload(
      "11111111-1111-4111-8111-111111111111",
      {
        ...defaultRepositoryConnectDraft,
        repository: "acme/checkout",
        service: "checkout-api",
        externalInstallationId: "9001",
        allowedNamespacesText: "   ",
      },
    )
    expect(noNamespaces.ok).toBe(false)

    const badRepo = buildRepositoryConnectPayload(
      "11111111-1111-4111-8111-111111111111",
      {
        ...defaultRepositoryConnectDraft,
        repository: "not-a-slug",
        service: "checkout-api",
        externalInstallationId: "9001",
      },
    )
    expect(badRepo.ok).toBe(false)
  })

  it("maps installation status and cold-start states cleanly", () => {
    expect(installationStatusLabel("pending-verification")).toBe(
      "Pending verification",
    )
    expect(installationStatusBadgeVariant("active")).toBe("success")
    expect(installationStatusBadgeVariant("revoked")).toBe("destructive")
    expect(installationColdStartSummary("pending-deployment-receipt")).toMatch(
      /deployment/i,
    )
    expect(installationColdStartSummary("pending-eligible-traffic")).toMatch(
      /traffic/i,
    )
  })

  it("shows a pull request link only when the host opened one", () => {
    const opened = installationBootstrapView({
      status: "opened",
      pullRequest: {
        branch: "flowmark/connect-checkout-staging",
        number: 7,
        url: "https://github.com/acme/checkout/pull/7",
      },
    })
    expect(opened).toEqual({
      status: "opened",
      branch: "flowmark/connect-checkout-staging",
      number: 7,
      url: "https://github.com/acme/checkout/pull/7",
    })

    const unavailable = installationBootstrapView({
      status: "pr-not-opened",
      detail:
        "GitHub repository PR adapter is not configured in this environment.",
      plan: {
        files: [{ path: ".flowmark/install.json", content: "{\n}\n" }],
      },
    })
    expect(unavailable).toEqual({
      status: "pr-not-opened",
      instructionMerge: null,
      detail:
        "GitHub repository PR adapter is not configured in this environment.",
      body: "",
      files: [{ path: ".flowmark/install.json", content: "{\n}\n" }],
    })
    expect(unavailable).not.toHaveProperty("branch")
    expect(unavailable).not.toHaveProperty("url")
  })
})

it("keeps instruction merges separate from replacement files in plan-only receipts", () => {
  const result = installationBootstrapView({
    status: "pr-not-opened",
    plan: {
      files: [{ path: ".flowmark/install.json", content: "{}" }],
      agentEntry: {
        instructionPath: "AGENTS.md",
        operation: "merge-marked-section",
        instruction: "Consult authorized runtime evidence.",
        preview: null,
      },
    },
  })
  expect(result).toMatchObject({
    status: "pr-not-opened",
    files: [{ path: ".flowmark/install.json", content: "{}" }],
    instructionMerge: {
      path: "AGENTS.md",
      section:
        "<!-- flowmark:agent-entry -->\nConsult authorized runtime evidence.\n<!-- /flowmark:agent-entry -->\n",
    },
  })
  expect(result).not.toHaveProperty("branch")
})

it("renders older instruction plans only as merges, never replacement files", () => {
  const result = installationBootstrapView({
    status: "pr-not-opened",
    plan: {
      files: [
        { path: "AGENTS.md", content: "An unsafe complete replacement." },
        { path: ".flowmark/install.json", content: "{}" },
      ],
      agentEntry: {
        instructionPath: "AGENTS.md",
        instruction: "Consult authorized runtime evidence.",
      },
    },
  })
  expect(result).toMatchObject({
    files: [{ path: ".flowmark/install.json", content: "{}" }],
    instructionMerge: {
      path: "AGENTS.md",
      section: expect.stringContaining("Consult authorized runtime evidence."),
    },
  })
  expect(JSON.stringify(result)).not.toContain("unsafe complete replacement")
})

it("reopens a setup plan without the deployment token", () => {
  const handoff = recoveredSetupHandoff({
    installation: {
      repository: "acme/checkout",
      generation: "11111111-1111-4111-8111-111111111111",
    },
    handoff: "plan-only",
    detail:
      "Plan-only: this read does not open a pull request. Expanding collection scope still requires the owner.",
    plan: {
      body: "Select the path the installed SDK supports\nFirst bound question",
      files: [{ path: ".flowmark/install.json", content: "{}" }],
      agentEntry: {
        instructionPath: "AGENTS.md",
        instruction: "Consult authorized runtime evidence.",
      },
    },
  })
  expect(handoff.body).toContain("First bound question")
  expect(handoff.instructionMerge?.path).toBe("AGENTS.md")
  expect(handoff.handoff).toBe("plan-only")
  expect(JSON.stringify(handoff)).not.toContain("fmd_")
  expect(handoff).not.toHaveProperty("deploymentToken")
})
