import { randomUUID } from "node:crypto"
import { Array, Effect, Match, Option, Result, Schema } from "effect"
import { describe, expect, it, vi } from "vitest"
import {
  RuntimeQuestionSchema,
  questionProbeIds,
  type DeployedArtifactMapping,
  type RuntimeQuestion,
} from "@flowmarkdev/core"
import declaration from "../../../../examples/questions/later-confirmation.json"
import { InvalidInput, Unauthorized } from "../../src/errors.js"
import { User } from "../../src/features/workflows/models/project-reader.js"
import {
  GetProjectWorkflowData,
  type GetProjectWorkflowDataService,
} from "../../src/features/workflows/use-cases/get-project-workflow-data.js"
import {
  evaluateReleaseChange,
  StoredReleaseEvaluationSchema,
} from "../../src/features/workflows/use-cases/evaluate-release.js"
import {
  readRuntimeCitation,
  sealQuestionCaseCitation,
  sealRuntimeCitation,
  RUNTIME_CITATION_MAX_LENGTH,
} from "../../src/features/workflows/use-cases/runtime-citations.js"
import { resolveRuntimeCitation } from "../../src/features/workflows/use-cases/resolve-runtime-citation.js"

const question = Schema.decodeUnknownSync(RuntimeQuestionSchema)(
  declaration,
) as Extract<RuntimeQuestion, { predicate: "confirmation-for-same-change" }>
const secret = "synthetic-citation-secret-for-unit-tests"
const projectId = randomUUID()
const bindingId = randomUUID()
const window = {
  startedAfter: "2026-11-01T00:00:00.000Z",
  startedBefore: "2026-11-02T00:00:00.000Z",
}
const reader = User({ userId: "fixture-reader", projectId })

function fixture(access: "allowed" | "erased" | "revoked" = "allowed") {
  const mappings: DeployedArtifactMapping[] = Array.map(
    ["before", "after", "rollback"],
    (deploymentId, index) => {
      const artifact = index === 1 ? "b" : "a"
      return {
        bindingId,
        deploymentId,
        environment: "fixture",
        service: question.scope.service,
        manifestDigest: `sha256:${artifact.repeat(64)}`,
        receivedAt: `2026-11-0${index + 1}T00:00:00.000Z`,
        manifest: {
          version: 1,
          repository: question.scope.repository,
          artifactDigest: `sha256:${artifact.repeat(64)}`,
          revision: artifact.repeat(40),
          probes: Array.map(questionProbeIds(question), (probeId) => ({
            probeId,
            behaviorId: question.behaviorId,
            behaviorRevision: question.behaviorRevision,
            location: {
              kind: "source",
              path: "src/confirm.ts",
              symbol: "confirm",
            },
          })),
        },
      }
    },
  )
  const runs = Array.flatMap(mappings, (mapping) =>
    Array.map(["same-change", "different-change"] as const, (distinction) => {
      const id = randomUUID()
      const startedAt =
        mapping.deploymentId === "before"
          ? "2026-11-01T01:00:00.000Z"
          : "2026-11-02T01:00:00.000Z"
      const events = Array.map(
        questionProbeIds(question),
        (probeId, index) => ({
          id: randomUUID(),
          type: "step",
          step: "runtime.observation",
          timestamp: startedAt,
          runtimeObservation: {
            binding: {
              status: "bound" as const,
              manifestDigest: mapping.manifestDigest,
              revision: mapping.manifest.revision,
              environment: mapping.environment,
              behaviorId: question.behaviorId,
              behaviorRevision: question.behaviorRevision,
            },
            observation: {
              kind: "observation" as const,
              probe: {
                bindingId,
                deploymentId: mapping.deploymentId,
                artifactDigest: mapping.manifest.artifactDigest,
                probeId,
              },
              references: [
                {
                  kind: "change" as const,
                  namespace: question.changeNamespace,
                  digest: `hmac-sha256:${(index === 1 && distinction === "different-change" ? "f" : "e").repeat(64)}`,
                },
              ],
            },
          },
        }),
      )
      return {
        id,
        mapping,
        distinction,
        events,
        workflow: question.scope.workflow,
        startedAt,
        status: "Completed",
        outcome: null,
      }
    }),
  )
  const queries = {
    artifactMappings: vi.fn((_reader, scope) =>
      Effect.succeed({
        mappings: Array.filter(
          mappings,
          (mapping) =>
            (!scope.receipt ||
              (mapping.deploymentId === scope.receipt.deploymentId &&
                mapping.bindingId === scope.receipt.bindingId)) &&
            mapping.manifest.repository === scope.repository &&
            mapping.environment === scope.environment,
        ),
        truncated: false,
      }),
    ),
    runEventPage: vi.fn((_reader, query) => {
      if (access === "revoked") {
        return Effect.fail(new Unauthorized({ permission: "read" }))
      }
      if (access === "erased") {
        return Effect.fail(new InvalidInput({ cause: "run unavailable" }))
      }
      const events = Array.findFirst(
        runs,
        (run) => run.id === query.runId,
      ).pipe(
        Option.map((run) => run.events),
        Option.getOrElse(() => []),
      )
      const selected = query.eventIds
        ? Array.filter(events, (event) => query.eventIds.includes(event.id))
        : events
      return Effect.succeed({
        events: selected,
        totalEvents: selected.length,
        nextCursor: null,
      })
    }),
    listRuns: vi.fn((_reader, query) => {
      const selected = Array.filter(
        runs,
        (run) =>
          run.mapping.deploymentId === query.executionSelector.deploymentId &&
          run.startedAt >= query.startedAfter &&
          run.startedAt < query.startedBefore,
      )
      return Effect.succeed({
        runs: selected,
        total: selected.length,
        nextCursor: null,
      })
    }),
  } satisfies Partial<Record<keyof GetProjectWorkflowDataService, unknown>>
  const run = <A, E>(effect: Effect.Effect<A, E, GetProjectWorkflowData>) =>
    Effect.runPromise(
      effect.pipe(
        Effect.provideService(
          GetProjectWorkflowData,
          queries as unknown as GetProjectWorkflowDataService,
        ),
      ),
    )
  const observed = runs[0]!
  const selection = {
    projectId,
    repository: question.scope.repository,
    probe: {
      bindingId,
      deploymentId: observed.mapping.deploymentId,
      artifactDigest: observed.mapping.manifest.artifactDigest,
      probeId: question.attemptProbe,
    },
    relatedProbeIds: [question.confirmationProbe],
    revision: observed.mapping.manifest.revision,
    environment: "fixture",
    ...window,
    asOf: Date.now(),
    matchedRuns: 2,
    sampleIncomplete: false,
    examples: [
      {
        runId: observed.id,
        startedAt: observed.startedAt,
        status: "Completed",
        outcome: null,
        selection: "representative" as const,
        eventIds: Array.map(observed.events, (event) => event.id),
      },
    ],
  }
  const handle = sealQuestionCaseCitation(
    secret,
    projectId,
    question,
    {
      deployment: observed.mapping,
      selection: {
        eligibleRuns: 2,
        examinedRuns: 2,
        recentSampleSize: 4,
        contraryBeyondRecentSample: false,
        scanLimit: 100,
        truncated: false,
      },
    },
    window,
    {
      runId: observed.id,
      startedAt: observed.startedAt,
      status: "Completed",
      outcome: null,
      distinction: "same-change",
      reason: "fixture",
      eventIds: selection.examples[0]!.eventIds,
      examinedRank: 1,
    },
    { revisionClasses: ["historical"], behaviorClaim: null },
  )
  const input = {
    question,
    bindingId,
    environment: "fixture",
    before: { ...window, deploymentId: "before" },
    after: {
      startedAfter: window.startedBefore,
      startedBefore: "2026-11-03T00:00:00.000Z",
      deploymentIds: ["after", "rollback"],
    },
    maturityDelayMs: 0,
    test: "test/confirm.test.ts",
    guarantee: "Only the original change may settle.",
    citationHandle: handle,
  }
  return {
    run,
    queries,
    handle,
    input,
    selection,
    mappings,
    runs,
    evaluate: (overrides: Record<string, unknown> = {}) =>
      run(
        evaluateReleaseChange(reader, projectId, secret, {
          ...input,
          ...overrides,
        }),
      ),
  }
}

describe("release citation provenance", () => {
  it("accepts the exact question and keeps mixed and rollback cases on their emitting artifact", async () => {
    const f = fixture()
    const evaluation = await f.evaluate()
    expect(evaluation).toMatchObject({
      reason: "missing-compatible-population",
      rate: null,
      causalClaim: false,
      supporting: [
        expect.objectContaining({
          deploymentId: "before",
          artifactDigest: f.mappings[0]!.manifest.artifactDigest,
        }),
        expect.objectContaining({
          deploymentId: "after",
          artifactDigest: f.mappings[1]!.manifest.artifactDigest,
        }),
        expect.objectContaining({
          deploymentId: "rollback",
          artifactDigest: f.mappings[0]!.manifest.artifactDigest,
        }),
      ],
    })
    expect(evaluation.contrary).toHaveLength(3)
    expect(evaluation).toMatchObject({
      receiptCohort: {
        receiptClass: "mixed-receipts",
        rateWithheld: true,
        statement: expect.stringContaining("not an interval"),
      },
    })
  })

  it("keeps stored test and guarantee validation without the retired caller-verdict schema", () => {
    const f = fixture()
    const decode = Schema.decodeUnknownSync(StoredReleaseEvaluationSchema, {
      onExcessProperty: "error",
    })
    expect(decode(f.input)).toEqual(f.input)
    Array.forEach(
      [
        "../confirm.test.ts",
        "/confirm.test.ts",
        "test/confirm.ts",
        "test/../confirm.test.ts",
        "test/confirm\\file.test.ts",
      ],
      (test) => {
        expect(() => decode({ ...f.input, test })).toThrow()
      },
    )
    Array.forEach(["", "x".repeat(201)], (guarantee) => {
      expect(() => decode({ ...f.input, guarantee })).toThrow()
    })
    expect(
      decode({ ...f.input, guarantee: "x".repeat(200) }).guarantee,
    ).toHaveLength(200)
    expect(() =>
      decode({
        ...f.input,
        cases: [],
        access: "authorized",
        population: "known-compatible",
      }),
    ).toThrow()
  })

  it("withholds a verdict and rate without an independently compatible population or baseline", async () => {
    const f = fixture()
    expect(
      await f.evaluate({
        before: undefined,
        after: { ...f.input.after, deploymentIds: ["after"] },
      }),
    ).toMatchObject({
      status: "inconclusive",
      reason: "missing-compatible-population",
      rate: null,
      causalClaim: false,
      counterexample: null,
      claim: {
        verdict: "no-violation",
        reason: "different-change",
        challengedAssumption:
          "A later confirmation identifies the original change.",
        next: "investigate",
      },
      nextAction: "investigate",
    })
  })

  it("waits for the server-owned maturity deadline instead of accepting a caller maturity label", async () => {
    const f = fixture()
    const end = Date.now() + 60_000
    expect(
      await f.evaluate({
        after: {
          deploymentIds: ["after"],
          startedAfter: new Date(end - 30_000).toISOString(),
          startedBefore: new Date(end).toISOString(),
        },
      }),
    ).toMatchObject({
      status: "waiting",
      reason: "waiting-for-mature-traffic",
      rate: null,
      causalClaim: false,
    })
    await expect(f.evaluate({ maturity: "mature" })).rejects.toThrow()
  })

  it("compares question meaning independently of object key order", async () => {
    const f = fixture()
    const reordered = Object.fromEntries(
      Array.reverse(Object.entries(question)),
    )
    expect(await f.evaluate({ question: reordered })).toMatchObject({
      reason: "missing-compatible-population",
      contrary: expect.any(globalThis.Array),
    })
  })

  it.each([
    { ...question, id: "different-question" },
    { ...question, revision: question.revision + 1 },
    {
      ...question,
      scope: { ...question.scope, workflow: "different-workflow" },
    },
    { ...question, scope: { ...question.scope, service: "different-service" } },
    {
      ...question,
      scope: { ...question.scope, repository: "different/repository" },
    },
    { ...question, behaviorId: "different-behavior" },
    { ...question, behaviorRevision: "new-revision" },
    { ...question, changeNamespace: "different-namespace" },
    { ...question, confirmationProbe: "different-confirmation" },
    {
      ...question,
      attemptProbe: question.confirmationProbe,
      confirmationProbe: question.attemptProbe,
    },
  ])(
    "refuses a different question contract sharing a probe",
    async (changed) => {
      const f = fixture()
      expect(await f.evaluate({ question: changed })).toMatchObject({
        status: "inconclusive",
        reason: "citation-unavailable",
        supporting: [],
        contrary: [],
        counterexample: null,
      })
      expect(f.queries.listRuns).not.toHaveBeenCalled()
    },
  )

  it("refuses a different predicate using the same ordered probes", async () => {
    const { attemptProbe, confirmationProbe, ...common } = question
    const f = fixture()
    expect(
      await f.evaluate({
        question: {
          ...common,
          predicate: "receipt-for-same-change",
          requestProbe: attemptProbe,
          committedReceiptProbe: confirmationProbe,
        },
      }),
    ).toMatchObject({
      reason: "citation-unavailable",
      supporting: [],
      contrary: [],
    })
  })

  it("refuses unrelated bindings and altered source artifact provenance", async () => {
    const f = fixture()
    expect(await f.evaluate({ bindingId: randomUUID() })).toMatchObject({
      reason: "citation-unavailable",
      supporting: [],
      contrary: [],
    })
    f.mappings[0] = {
      ...f.mappings[0]!,
      manifest: { ...f.mappings[0]!.manifest, revision: "c".repeat(40) },
    }
    expect(await f.evaluate()).toMatchObject({
      reason: "citation-unavailable",
      supporting: [],
      contrary: [],
    })
  })

  it("keeps ordinary and older question handles readable and redacted in Studio but unusable for release", async () => {
    const f = fixture()
    const legacy = sealRuntimeCitation(secret, f.selection)
    const ordinary = sealRuntimeCitation(secret, {
      ...f.selection,
      relatedProbeIds: undefined,
      examples: Array.map(f.selection.examples, (example) => ({
        ...example,
        eventIds: example.eventIds.slice(0, 1),
      })),
    })
    await Promise.all(
      Array.map([legacy, ordinary, f.handle], async (handle) => {
        expect(handle).toMatch(/^v1\./)
        expect(handle.length).toBeLessThanOrEqual(RUNTIME_CITATION_MAX_LENGTH)
        const studio = await f.run(
          resolveRuntimeCitation("fixture-reader", secret, handle),
        )
        expect(studio.status).toBe("exact")
        expect(studio).not.toHaveProperty("question")
        expect(JSON.stringify(studio)).not.toContain("hmac-sha256:")
        expect(JSON.stringify(studio)).not.toContain(question.text)
        if (handle === f.handle) {
          expect(studio.status).toBe("exact")
          if (studio.status !== "exact") {
            return
          }
          expect(studio).toMatchObject({
            limitations: [
              "This is the original pinned selection, not a fresh sample.",
            ],
            examples: [
              {
                relationship: {
                  basis: "pinned",
                  distinction: "same-change",
                  roles: ["attempt", "confirmation"],
                },
              },
            ],
          })
          expect(studio.examples[0]?.relationship?.explanation).toContain(
            "same change",
          )
          expect(studio.examples[0]?.relationship?.explanation).not.toContain(
            question.text,
          )
        } else {
          expect(studio.status).toBe("exact")
          if (studio.status !== "exact") {
            return
          }
          expect(studio.examples[0]?.relationship).toBeNull()
          expect(studio).not.toHaveProperty("limitations")
        }
      }),
    )
    const different = f.runs.find(
      (run) => run.distinction === "different-change",
    )
    expect(different).toBeTruthy()
    const differentHandle = sealQuestionCaseCitation(
      secret,
      projectId,
      question,
      {
        deployment: different!.mapping,
        selection: {
          eligibleRuns: 1,
          examinedRuns: 1,
          recentSampleSize: 4,
          contraryBeyondRecentSample: false,
          scanLimit: 100,
          truncated: false,
        },
      },
      window,
      {
        runId: different!.id,
        startedAt: different!.startedAt,
        status: "Completed",
        outcome: null,
        distinction: "different-change",
        reason: "fixture",
        eventIds: different!.events.map((event) => event.id),
        examinedRank: 1,
      },
      { revisionClasses: ["reported-current"], behaviorClaim: null },
    )
    const contrasted = await f.run(
      resolveRuntimeCitation("fixture-reader", secret, differentHandle),
    )
    expect(contrasted.status).toBe("exact")
    if (contrasted.status !== "exact") {
      return
    }
    expect(contrasted.examples[0]?.relationship).toMatchObject({
      distinction: "different-change",
      basis: "pinned",
    })
    expect(contrasted.examples[0]?.relationship?.explanation).toContain(
      "different change",
    )
    expect(JSON.stringify(contrasted)).not.toContain(question.text)
    const expired = await f.run(
      resolveRuntimeCitation(
        "fixture-reader",
        secret,
        sealRuntimeCitation(secret, {
          ...f.selection,
          asOf: Date.now() - 86_400_001,
          question: { version: 1, evidence: question },
        }),
      ),
    )
    expect(expired).toEqual({ status: "expired-or-invalid" })
    expect(JSON.stringify(expired)).not.toContain("pinned")
    await Promise.all(
      Array.map([legacy, ordinary], async (citationHandle) =>
        expect(await f.evaluate({ citationHandle })).toMatchObject({
          reason: "citation-unavailable",
          supporting: [],
          contrary: [],
        }),
      ),
    )
    const opened = await f.run(
      readRuntimeCitation(secret, f.handle, () => reader),
    )
    expect(opened).toMatchObject({
      question: {
        version: 1,
        evidence: { id: question.id, revision: question.revision },
      },
    })
    expect(opened).not.toHaveProperty("question.evidence.text")
  })

  it.each(["malformed", "expired", "erased", "revoked"] as const)(
    "discloses no evidence for a %s citation",
    async (mode) => {
      const f = fixture(
        mode === "erased" || mode === "revoked" ? mode : "allowed",
      )
      const citationHandle = Match.value(mode).pipe(
        Match.when("malformed", () => f.handle + "A"),
        Match.when("expired", () =>
          sealRuntimeCitation(secret, {
            ...f.selection,
            asOf: Date.now() - 86_400_001,
            question: { version: 1, evidence: question },
          }),
        ),
        Match.orElse(() => f.handle),
      )
      const result = await f.run(
        Effect.result(
          evaluateReleaseChange(reader, projectId, secret, {
            ...f.input,
            citationHandle,
          }),
        ),
      )
      expect(Result.isFailure(result)).toBe(mode === "revoked")
      if (Result.isSuccess(result)) {
        expect(result.success).toMatchObject({
          status: "inconclusive",
          reason: "citation-unavailable",
          supporting: [],
          contrary: [],
          counterexample: null,
        })
      }
      expect(JSON.stringify(result)).not.toContain(f.runs[0]!.id)
      expect(JSON.stringify(result)).not.toContain("hmac-sha256:")
      expect(f.queries.listRuns).not.toHaveBeenCalled()
    },
  )
})
