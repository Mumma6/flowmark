import { readFileSync } from "node:fs"
import { Array } from "effect"
import { describe, expect, it, vi } from "vitest"
import { McpServer } from "@modelcontextprotocol/server"
import {
  AGENT_ACCESS_MCP_TOOLS,
  AGENT_ACCESS_PROJECT_SCOPED_TOOLS,
} from "@flowmark/auth/agent-access"
import { registerFlowmarkTools } from "../src/features/connection/register-tools.js"
import { mcpToolContracts } from "../src/features/connection/resolve-connection.js"
import { AssessCoverageSchema } from "../src/features/workflows/assess-coverage.js"
import { EvaluateReleaseSchema } from "../src/features/workflows/evaluate-release.js"
import { MaintainQuestionSchema } from "../src/features/workflows/maintain-question.js"
import type { FlowmarkMcpAuthInfo } from "../src/auth/claims.js"

describe("registered MCP inventory", () => {
  it.each([false, true])(
    "agrees with authorization, discovery and README (UI %s)",
    (ui) => {
      const server = new McpServer({ name: "inventory-test", version: "1" })
      const register = vi.spyOn(server, "registerTool")
      registerFlowmarkTools(server, {} as FlowmarkMcpAuthInfo, ui)
      const names = Array.map(register.mock.calls, ([name]) => name).sort()
      expect(names).toEqual([...AGENT_ACCESS_MCP_TOOLS].sort())
      expect(new Set(names).size).toBe(names.length)
      expect(
        Array.dedupe([
          ...mcpToolContracts.changeEvidence,
          ...mcpToolContracts.runInspection,
          ...Object.keys(mcpToolContracts.versioned),
        ]).sort(),
      ).toEqual([...AGENT_ACCESS_PROJECT_SCOPED_TOOLS].sort())
      const readme = readFileSync(
        new URL("../README.md", import.meta.url),
        "utf8",
      )
      Array.forEach(names, (name) =>
        expect(readme).toContain("| `" + name + "`"),
      )
    },
  )
  it("advertises the actual stored-evidence input versions", () => {
    Array.forEach(
      [
        [
          mcpToolContracts.versioned.assess_coverage,
          AssessCoverageSchema.fields.version.literal,
        ],
        [
          mcpToolContracts.versioned.evaluate_release,
          EvaluateReleaseSchema.fields.version.literal,
        ],
        [
          mcpToolContracts.versioned.maintain_questions,
          MaintainQuestionSchema.fields.version.literal,
        ],
      ] as const,
      ([contract, version]) => {
        expect(contract).toEqual({
          version,
          readsStoredEvidence: true,
          unsupportedVersions: [1],
        })
        expect(version).toBe(2)
      },
    )
  })
})
