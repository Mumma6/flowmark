import { Option } from "effect"
import { expect, it } from "vitest"
import type { RunEvent } from "../features/platform/api-types"
import { explorerDefaults } from "../features/runs/explorer/explorer-filters"
import { separateObservationNotice } from "../features/runs/investigation/connected-retrieval"
import {
  buildSafeRunContextHandoff,
  summarizeSourceSelection,
} from "../features/runs/handoff/safe-run-context-handoff"

const event = (
  type: RunEvent["type"],
  extra: Partial<RunEvent> = {},
): RunEvent =>
  ({
    id: type,
    type,
    workflow: "orders.import",
    externalId: "execution-1",
    timestamp: "2026-10-01T00:00:00Z",
    ...extra,
  }) as RunEvent

it("redacts business reference values and search text from source selection", () => {
  const summary = summarizeSourceSelection(
    {
      ...explorerDefaults,
      workflow: "orders.import",
      businessKey: "customerId",
      businessValue: "cust-secret-1",
      search: "invoice-99",
      startedAfter: "2026-10-01",
      startedBefore: "2026-10-07",
    },
    "/?workflow=orders.import",
    "https://studio.test",
  )
  expect(summary.filterLines.join("\n")).toContain("customerId")
  expect(summary.filterLines.join("\n")).not.toContain("cust-secret-1")
  expect(summary.filterLines.join("\n")).not.toContain("invoice-99")
  expect(summary.omissions).toContain(
    "Business reference value from source selection",
  )
  expect(summary.omissions).toContain(
    "Explore search text from source selection",
  )
  expect(summary.utcWindow).toContain("2026-10-01T00:00:00.000Z")
})

it("builds a safe preview without raw payloads or failure message text", () => {
  const preview = Option.getOrThrow(
    buildSafeRunContextHandoff(
      [
        event("started", { environment: "staging" }),
        event("failed", {
          error: { code: "UPSTREAM_TIMEOUT", message: "Sensitive detail" },
          outcome: "partial",
          result: { customerId: "hidden" },
        }),
      ],
      {
        projectId: "proj-1",
        projectName: "Billing",
        runPath: "https://studio.test/runs/run-1",
        sourceFrom: "/runs",
        filters: explorerDefaults,
      },
      "https://studio.test",
    ),
  )
  expect(preview.preview).toContain("Project: Billing (id: proj-1)")
  expect(preview.preview).toContain("Failure code: UPSTREAM_TIMEOUT")
  expect(preview.preview).not.toContain("Sensitive detail")
  expect(preview.preview).not.toContain("hidden")
  expect(preview.preview).not.toContain("FLOWMARK_API_KEY")
  expect(preview.preview).toContain("not confirmed on this deployment")
  expect(preview.preview).toContain(separateObservationNotice)
  expect(preview.omissions.join("\n")).toContain("Failure message text")
})

it("keeps a rejected selection explicit without dropping the page filters", () => {
  const preview = Option.getOrThrow(
    buildSafeRunContextHandoff(
      [event("started")],
      {
        projectId: "proj-1",
        projectName: "Billing",
        runPath: "https://studio.test/runs/run-1",
        sourceFrom: "/?workflow=orders.import",
        filters: { ...explorerDefaults, workflow: "orders.import" },
        selectionNote:
          "This link names a different project. It does not switch projects or widen the query.",
      },
      "https://studio.test",
      { mode: "connected", calls: [] },
    ),
  )
  expect(preview.preview).toContain("Selection not applied:")
  expect(preview.preview).toContain("does not switch projects")
  expect(preview.preview).toContain("orders.import")
  expect(preview.preview).toContain("Supported tool query: none")
  expect(preview.preview).toContain(separateObservationNotice)
  expect(preview.preview).not.toContain("get_run")
})

it("returns none when the run has no events", () => {
  expect(
    Option.isNone(
      buildSafeRunContextHandoff(
        [],
        {
          projectId: "proj-1",
          projectName: "Billing",
          runPath: "https://studio.test/runs/run-1",
          sourceFrom: null,
          filters: explorerDefaults,
        },
        "https://studio.test",
      ),
    ),
  ).toBe(true)
})
