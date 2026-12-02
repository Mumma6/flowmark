import { Effect, Option, Schema } from "effect"
import { describe, expect, it, vi } from "vitest"
import type { DeployedArtifactMapping } from "@flowmarkdev/core"
import { Unauthorized } from "../../src/errors.js"
import { DelegatedUser } from "../../src/features/workflows/models/project-reader.js"
import {
  contextForChange,
  ContextForChangeWithDecisionSchema,
  type ChangeEvidenceInput,
} from "../../src/features/workflows/use-cases/context-for-change.js"
import {
  GetProjectWorkflowData,
  type GetProjectWorkflowDataService,
} from "../../src/features/workflows/use-cases/get-project-workflow-data.js"

const reader = DelegatedUser({
  userId: "owner",
  projectId: "project",
  clientId: "client",
  authorizationCodeId: "family",
})
const input: ChangeEvidenceInput = {
  version: 1,
  projectId: "project",
  repository: "team/app",
  files: ["src/pay.ts"],
  startedAfter: "2026-11-01T00:00:00Z",
  startedBefore: "2026-11-02T00:00:00Z",
}
const deployment: DeployedArtifactMapping = {
  bindingId: "binding",
  deploymentId: "release",
  service: "api",
  environment: "test",
  receivedAt: "2026-11-01T00:00:00Z",
  manifestDigest: `sha256:${"a".repeat(64)}`,
  manifest: {
    version: 1,
    repository: "team/app",
    revision: "a".repeat(40),
    artifactDigest: `sha256:${"b".repeat(64)}`,
    probes: [
      {
        probeId: "pay",
        behaviorId: "payment",
        behaviorRevision: "1",
        location: { kind: "source", path: "src/pay.ts", symbol: "pay" },
      },
    ],
  },
}
function fixture(
  mappings: readonly DeployedArtifactMapping[] = [deployment],
  denied = false,
) {
  const queries = {
    artifactMappings: vi.fn(() =>
      denied
        ? Effect.fail(new Unauthorized({ permission: "read" }))
        : Effect.succeed({ mappings, truncated: false }),
    ),
    listRuns: vi.fn(() =>
      Effect.succeed({
        runs: [
          {
            id: "ordinary",
            status: "Completed",
            outcome: "ok",
            startedAt: input.startedAfter,
          },
          {
            id: "contrary",
            status: "Failed",
            outcome: "error",
            startedAt: input.startedAfter,
          },
        ],
        total: 9,
        nextCursor: "more",
      }),
    ),
    runEventPage: vi.fn((_reader: unknown, selection: { runId: string }) =>
      Effect.succeed({
        events: [
          {
            id: `${selection.runId}-event`,
            runtimeObservation: {
              binding: { status: "bound" },
              observation: {
                kind: "observation",
                probe: {
                  bindingId: "binding",
                  deploymentId: "release",
                  probeId: "pay",
                },
                references: [],
              },
            },
          },
        ],
        totalEvents: 1,
        nextCursor: "more",
      }),
    ),
  }
  const citationHref = vi.fn((handle: string) => `citation:${handle}`)
  const execute = (change = input) =>
    Effect.runPromise(
      contextForChange(reader, change, {
        citationSecret: Effect.succeed("test-secret"),
        citationHref,
      }).pipe(
        Effect.provideService(
          GetProjectWorkflowData,
          queries as unknown as GetProjectWorkflowDataService,
        ),
      ),
    )
  return { queries, citationHref, execute }
}

describe("API-owned change evidence", () => {
  it("keeps representative/contrasting ordering, citations, totals and truncation", async () => {
    const f = fixture()
    const result = await f.execute()
    expect(result.status).toBe("observed")
    expect(result.candidates[0]).toMatchObject({
      matchedRuns: 9,
      sampleIncomplete: true,
      examples: [
        {
          runId: "ordinary",
          selection: "representative",
          eventIds: ["ordinary-event"],
        },
        {
          runId: "contrary",
          selection: "contrasting",
          eventIds: ["contrary-event"],
        },
      ],
    })
    expect(result.candidates[0]?.citation).toMatch(/^citation:/)
    expect(f.queries.listRuns).toHaveBeenCalledWith(
      reader,
      expect.objectContaining({
        limit: 4,
        executionSelector: expect.objectContaining({
          bindingId: "binding",
          probeId: "pay",
        }),
      }),
    )
    expect(f.queries.runEventPage).toHaveBeenCalledWith(
      reader,
      expect.objectContaining({ limit: 12, observationsOnly: true }),
    )
    expect(result.candidates[0]?.examples[0]?.revisionClasses).toContain(
      "reported-current",
    )
  })
  it("keeps historical receipt classes even when both receipts have evidence", async () => {
    const newer = {
      ...deployment,
      deploymentId: "newer",
      receivedAt: "2026-11-02T00:00:00Z",
    }
    const result = await fixture([deployment, newer]).execute()
    expect(
      result.candidates.find((c) => c.deployment.deploymentId === "release")
        ?.examples[0]?.revisionClasses,
    ).toContain("historical")
  })
  it("returns explicit unknown evidence without manufacturing a citation", async () => {
    const f = fixture([])
    expect(await f.execute()).toMatchObject({
      status: "no-observed-cases",
      candidates: [],
      lessons: [],
      questionEvidence: null,
    })
    expect(f.citationHref).not.toHaveBeenCalled()
    expect(f.queries.listRuns).not.toHaveBeenCalled()
  })
  it("rejects a project mismatch before reading or sealing evidence", async () => {
    const f = fixture()
    await expect(
      f.execute({ ...input, projectId: "another-project" }),
    ).rejects.toThrow()
    expect(f.queries.artifactMappings).not.toHaveBeenCalled()
    expect(f.citationHref).not.toHaveBeenCalled()
  })
  it("propagates revoked authority before reading cases or creating citations", async () => {
    const f = fixture(undefined, true)
    await expect(f.execute()).rejects.toThrow()
    expect(f.queries.listRuns).not.toHaveBeenCalled()
    expect(f.citationHref).not.toHaveBeenCalled()
  })
})

describe("negotiated change decisions", () => {
  it("accepts decision hints and rejects caller-supplied evidence verdicts", () => {
    const decode = Schema.decodeUnknownOption(
      ContextForChangeWithDecisionSchema,
      {
        onExcessProperty: "error",
      },
    )
    const change = {
      ...input,
      projectId: "12345678-1234-4234-8234-123456789abc",
      decision: { decisionId: "later-acknowledgement" },
    }
    expect(Option.isSome(decode(change))).toBe(true)
    expect(Option.isNone(decode({ ...change, files: undefined }))).toBe(true)
    expect(
      Option.isNone(
        decode({
          ...change,
          decision: { ...change.decision, observedSupport: "verified" },
        }),
      ),
    ).toBe(true)
  })

  const lesson = {
    version: 1,
    id: "payment-guard",
    revision: 1,
    statement:
      "Require a matching logical change before treating a later confirmation as settlement.",
    repository: input.repository,
    behaviorId: "payment",
    behaviorRevision: "1",
    probeId: "pay",
    path: "src/pay.ts",
    symbol: "pay",
    questionId: "confirmation",
    questionRevision: 1,
    test: "test/confirmation.test.ts",
    sourceRevision: deployment.manifest.revision,
    evidence: { kind: "verified-fixture", fixtureId: "confirmation-fixture" },
  } as const
  const reviewed = {
    ...deployment,
    manifest: { ...deployment.manifest, lessons: [lesson] },
  }

  it("keeps the legacy shape and produces a scoped alternative for a mapped diff", async () => {
    const { execute } = fixture([reviewed])
    expect(await execute()).not.toHaveProperty("decision")
    expect(await execute({ ...input, decision: {} })).toMatchObject({
      decision: {
        status: "choice",
        choice: {
          alternative: "require-matching-change",
          observedSupport: "unavailable",
          applicability: "eligible",
          nextCheck: "run-the-reviewed-test",
        },
      },
    })
  })

  it("can propose a plan-only investigation without attributing observed support", async () => {
    const { execute } = fixture([reviewed])
    expect(
      await execute({
        ...input,
        files: undefined,
        plan: "Investigate later-acknowledgement",
        decision: {},
      }),
    ).toMatchObject({
      decision: {
        status: "choice",
        choice: {
          alternative: null,
          observedSupport: "unavailable",
          unresolved: expect.arrayContaining(["behavior"]),
          citation: null,
        },
      },
    })
  })

  it("withholds advice when a citation is unavailable or the lineage conflicts", async () => {
    const cited = {
      ...reviewed,
      manifest: {
        ...reviewed.manifest,
        lessons: [
          {
            ...lesson,
            evidence: {
              kind: "citation" as const,
              handle: "v1." + "a".repeat(45),
            },
          },
        ],
      },
    }
    expect(
      await fixture([cited]).execute({ ...input, decision: {} }),
    ).toMatchObject({
      decision: {
        choice: {
          alternative: null,
          observedSupport: "expired",
          citation: null,
        },
      },
    })
    const newer = {
      ...reviewed,
      deploymentId: "later",
      manifest: { ...reviewed.manifest, lessons: [{ ...lesson, revision: 2 }] },
    }
    expect(
      await fixture([newer, reviewed]).execute({ ...input, decision: {} }),
    ).toMatchObject({
      decision: { status: "conflicting-experience", choice: null },
    })
  })

  it("rechecks the active binding scope and never returns decision metadata for a denied reader", async () => {
    const scoped = fixture([reviewed])
    scoped.queries.artifactMappings.mockReturnValueOnce(
      Effect.succeed({ mappings: [reviewed], truncated: false }),
    )
    scoped.queries.artifactMappings.mockReturnValueOnce(
      Effect.succeed({ mappings: [], truncated: false }),
    )
    expect(await scoped.execute({ ...input, decision: {} })).toMatchObject({
      decision: { status: "unavailable", choice: null },
    })
    await expect(
      fixture([reviewed], true).execute({ ...input, decision: {} }),
    ).rejects.toMatchObject({ _tag: "Unauthorized" })
  })

  it("reports mixed carried revisions even when no declaration bytes were supplied", async () => {
    const projection = {
      id: "payment-guard",
      logicalId: "payment-guard",
      revision: 1,
      contentDigest: `sha256:${"f".repeat(64)}`,
      provenance: "reviewed-source" as const,
    }
    const first = {
      ...deployment,
      manifest: { ...deployment.manifest, experiences: [projection] },
    }
    const second = {
      ...deployment,
      deploymentId: "second-release",
      manifest: {
        ...deployment.manifest,
        experiences: [{ ...projection, revision: 2 }],
      },
    }
    expect(
      await fixture([second, first]).execute({ ...input, decision: {} }),
    ).toMatchObject({
      decision: { status: "conflicting-experience", choice: null },
    })
  })
})
