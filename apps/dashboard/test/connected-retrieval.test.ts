import { expect, it } from "vitest"
import { Option } from "effect"
import type { RunEvent } from "../features/platform/api-types"
import { connectedRunCalls } from "../features/runs/investigation/connected-retrieval"
import { explorerDefaults } from "../features/runs/explorer/explorer-filters"
import { buildSafeRunContextHandoff } from "../features/runs/handoff/safe-run-context-handoff"

const projectId = "11111111-1111-4111-8111-111111111111"
const runId = "22222222-2222-4222-8222-222222222222"
const event = (type: RunEvent["type"]): RunEvent =>
  ({
    id: type,
    type,
    workflow: "orders.import",
    externalId: "execution-1",
    timestamp: "2026-10-01T00:00:00.000Z",
  }) as RunEvent

it("keeps a non-uuid run off get_run instead of widening it", () => {
  expect(connectedRunCalls("proj-1", "execution-1")).toEqual([])
  const preview = Option.getOrThrow(
    buildSafeRunContextHandoff(
      [event("started")],
      {
        projectId: "proj-1",
        projectName: "Billing",
        runPath: "https://studio.test/runs/execution-1",
        sourceFrom: null,
        filters: explorerDefaults,
      },
      "https://studio.test",
      { mode: "connected", calls: [] },
    ),
  )
  expect(preview.preview).toContain("Supported tool query: none")
  expect(preview.preview).not.toContain("get_run")
  expect(preview.preview).not.toContain("FLOWMARK_API_KEY")
})

it("reproduces get_run from the version-1 run selection", () => {
  const calls = connectedRunCalls(projectId, runId)
  expect(calls).toEqual([
    {
      tool: "get_run",
      input: {
        projectId,
        runId,
        section: "events",
        cursor: undefined,
        limit: undefined,
      },
    },
  ])
  expect(JSON.stringify(calls[0]?.input)).not.toContain("environment")
})

it("preserves a linked section, limit and cursor in the actual tool handoff", () => {
  const selection = {
    version: 1,
    kind: "run",
    projectId,
    runId,
    section: "expectations",
    cursor: "next-page",
    limit: 7,
  }
  expect(
    connectedRunCalls(projectId, runId, JSON.stringify(selection)),
  ).toEqual([
    {
      tool: "get_run",
      input: {
        projectId,
        runId,
        section: "expectations",
        cursor: "next-page",
        limit: 7,
      },
    },
  ])
  expect(
    connectedRunCalls(
      projectId,
      runId,
      JSON.stringify({ ...selection, projectId: runId }),
    ),
  ).toEqual([])
  expect(connectedRunCalls(projectId, runId, "{damaged")).toEqual([])
})
