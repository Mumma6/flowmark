import { Clock, Effect } from "effect"
import { describe, expect, it } from "vitest"
import { InvalidInput, Unauthorized } from "../../src/errors.js"
import { Key } from "../../src/features/workflows/models/project-reader.js"
import { assessCoverage } from "../../src/features/workflows/use-cases/assess-coverage.js"
import {
  GetProjectWorkflowData,
  type GetProjectWorkflowDataService,
} from "../../src/features/workflows/use-cases/get-project-workflow-data.js"

const release = `sha256:${"a".repeat(64)}`
const input = {
  questionId: "payment.confirmation",
  questionRevision: 1,
  release,
  behaviorRevision: "1",
  environment: "production",
  provenance: "fixture",
  populationSource: { id: "outbox", kind: "outbox" },
  window: {
    start: "2026-11-01T00:00:00.000Z",
    end: "2026-11-02T00:00:00.000Z",
  },
  maturityDelayMs: 0,
  observedAt: "2026-11-02T00:00:00.000Z",
  supportExpiresAt: null,
  sampling: "complete",
  join: "case-handle",
  drilldownLimit: 8,
  permittedHandles: ["case-a"],
  population: [{ handle: "case-a", eligibleAt: "2026-11-01T01:00:00.000Z" }],
}
const event = {
  eventId: "00000000-0000-4000-8000-000000000001",
  handle: "case-a",
  kind: "observation" as const,
  artifactDigest: release,
  environment: "production",
  behaviorRevision: "1",
  occurredAt: "2026-11-01T02:00:00.000Z",
}
const run = (
  raw: unknown,
  coverageObservations: GetProjectWorkflowDataService["coverageObservations"],
) =>
  assessCoverage(Key({ header: "synthetic" }), raw).pipe(
    Effect.provideService(GetProjectWorkflowData, {
      coverageObservations,
    } as GetProjectWorkflowDataService),
  )

describe("stored coverage", () => {
  it("authenticates legacy requests and withholds question coverage without scope", async () => {
    const result = await Effect.runPromise(
      run(input, (_, scope) => {
        expect(scope).toMatchObject({
          artifactDigest: release,
          environment: "production",
          behaviorRevision: "1",
        })
        return Effect.succeed({
          events: [
            event,
            { ...event, eventId: "00000000-0000-4000-8000-000000000002" },
          ],
          truncated: false,
        })
      }),
    )
    expect(result.discovery.status).toBe("unknown")
    expect(result.readiness.status).toBe("unknown")
    expect(result.answerability).toMatchObject({
      resolved: 0,
      eligible: 1,
      status: "unsupported",
      rate: null,
    })
  })
  it("withholds the rate on a truncated read", async () => {
    const result = await Effect.runPromise(
      run(input, () => Effect.succeed({ events: [event], truncated: true })),
    )
    expect(result.answerability.rate).toBeNull()
  })
  it.each(["deliveries", "discovery", "readiness", "stored"])(
    "rejects caller %s before reading",
    async (field) => {
      const result = await Effect.runPromise(
        run({ ...input, [field]: [] }, () => Effect.die("must not read")).pipe(
          Effect.flip,
        ),
      )
      expect(result).toBeInstanceOf(InvalidInput)
    },
  )
  it("propagates denied authorization without returning the population", async () => {
    const result = await Effect.runPromise(
      run(input, () =>
        Effect.fail(new Unauthorized({ permission: "read" })),
      ).pipe(Effect.flip),
    )
    expect(result).toBeInstanceOf(Unauthorized)
  })
})

const bindingId = "00000000-0000-4000-8000-000000000001"
const digest = `hmac-sha256:${"a".repeat(64)}`
const question = {
  version: 1 as const,
  id: input.questionId,
  revision: 1,
  text: "Did confirmation name the same request?",
  choices: ["Keep waiting", "Use the confirmation"] as const,
  scope: {
    repository: "example/payments",
    service: "worker",
    workflow: "payment",
  },
  behaviorId: "payment.receipt",
  behaviorRevision: "1",
  predicate: "confirmation-for-same-change" as const,
  attemptProbe: "attempt",
  confirmationProbe: "confirmation",
  eligibleUnit: "logical-request" as const,
  maturity: "completed-fixture-transaction" as const,
  fixture: "payment",
  changeNamespace: "payment.request",
}
const mapping = {
  bindingId,
  deploymentId: "deploy-1",
  environment: "production",
  service: "worker",
  receivedAt: input.window.start,
  manifestDigest: release,
  manifest: {
    version: 1 as const,
    repository: question.scope.repository,
    revision: "a".repeat(40),
    artifactDigest: release,
    probes: ["attempt", "confirmation"].map((probeId) => ({
      probeId,
      behaviorId: question.behaviorId,
      behaviorRevision: "1",
      location: {
        kind: "source" as const,
        path: "payment.ts",
        symbol: probeId,
      },
    })),
  },
}
const boundEvent = (
  probeId: string,
  index: number,
  namespace = question.changeNamespace,
  change = digest,
) => ({
  id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
  timestamp: `2026-11-01T02:00:0${index}.000Z`,
  runtimeObservation: {
    binding: {
      status: "bound" as const,
      manifestDigest: release,
      revision: mapping.manifest.revision,
      environment: "production",
      behaviorId: question.behaviorId,
      behaviorRevision: "1",
    },
    observation: {
      kind: "observation" as const,
      probe: {
        bindingId,
        deploymentId: "deploy-1",
        artifactDigest: release,
        probeId,
      },
      references: [{ kind: "change" as const, namespace, digest: change }],
    },
  },
})
const scoped = {
  ...input,
  permittedHandles: [digest],
  population: [{ handle: digest, eligibleAt: input.population[0]!.eligibleAt }],
  evidenceScope: { question, bindingId, deploymentId: "deploy-1" },
}
const scopedRun = (
  events: readonly {
    readonly id: string
    readonly timestamp: string
    readonly runtimeObservation: import("@flowmarkdev/core").StoredRuntimeObservation
  }[],
  truncated = false,
  request: unknown = scoped,
) =>
  assessCoverage(Key({ header: "synthetic" }), request).pipe(
    Effect.provideService(GetProjectWorkflowData, {
      artifactMappings: () =>
        Effect.succeed({ mappings: [mapping], truncated: false }),
      listRuns: (_: unknown, query: unknown) => {
        expect(query).toMatchObject({
          workflow: "payment",
          executionSelector: {
            bindingId,
            deploymentId: "deploy-1",
            artifactDigest: release,
            behaviorId: question.behaviorId,
          },
        })
        return Effect.succeed({
          runs: [{ id: "run" }],
          nextCursor: truncated ? "next" : null,
        })
      },
      runEventPage: () =>
        Effect.succeed({
          events,
          totalEvents: events.length,
          nextCursor: null,
        }),
    } as unknown as GetProjectWorkflowDataService),
  )
describe("question scoped coverage", () => {
  it.each([
    ["linked", [boundEvent("attempt", 1), boundEvent("confirmation", 2)], 1],
    [
      "contrary",
      [
        boundEvent("attempt", 1),
        boundEvent(
          "confirmation",
          2,
          question.changeNamespace,
          `hmac-sha256:${"b".repeat(64)}`,
        ),
      ],
      1,
    ],
    ["attempt only", [boundEvent("attempt", 1)], 0],
    [
      "wrong namespace",
      [
        boundEvent("attempt", 1, "other"),
        boundEvent("confirmation", 2, "other"),
      ],
      0,
    ],
    [
      "unlinked",
      [
        boundEvent("attempt", 1),
        {
          ...boundEvent("confirmation", 2),
          runtimeObservation: {
            ...boundEvent("confirmation", 2).runtimeObservation,
            observation: {
              ...boundEvent("confirmation", 2).runtimeObservation.observation,
              references: [],
            },
          },
        },
      ],
      0,
    ],
  ] as const)("counts answerability for %s", async (_, events, resolved) => {
    const result = await Effect.runPromise(scopedRun([...events]))
    expect(result.answerability.resolved).toBe(resolved)
  })
  it("withholds rates for truncated cohorts", async () => {
    const result = await Effect.runPromise(
      scopedRun(
        [boundEvent("attempt", 1), boundEvent("confirmation", 2)],
        true,
      ),
    )
    expect(result.answerability.rate).toBeNull()
  })
  it("rejects a mismatched question revision", async () => {
    const error = await Effect.runPromise(
      scopedRun([], false, { ...scoped, questionRevision: 2 }).pipe(
        Effect.flip,
      ),
    )
    expect(error).toBeInstanceOf(InvalidInput)
  })
})

describe("coverage provenance boundaries", () => {
  it.each([
    ["foreign deployment", { deploymentId: "rollback" }],
    ["foreign binding", { bindingId: "00000000-0000-4000-8000-000000000099" }],
    ["foreign artifact", { artifactDigest: `sha256:${"b".repeat(64)}` }],
  ])("cannot resolve a %s observation", async (_, change) => {
    const first = boundEvent("attempt", 1)
    const last = boundEvent("confirmation", 2)
    const foreign = {
      ...last,
      runtimeObservation: {
        ...last.runtimeObservation,
        observation: {
          ...last.runtimeObservation.observation,
          probe: { ...last.runtimeObservation.observation.probe, ...change },
        },
      },
    }
    const result = await Effect.runPromise(scopedRun([first, foreign]))
    expect(result.answerability.resolved).toBe(0)
  })
  it("deduplicates eligible handles and repeated observation deliveries", async () => {
    const first = boundEvent("attempt", 1)
    const last = boundEvent("confirmation", 2)
    const result = await Effect.runPromise(
      scopedRun([first, first, last, last], false, {
        ...scoped,
        population: [...scoped.population, ...scoped.population],
      }),
    )
    expect(result.answerability.rate).toEqual({ resolved: 1, eligible: 1 })
  })
  it("keeps loss visible and withholds the rate", async () => {
    const first = boundEvent("attempt", 1)
    const loss = {
      ...boundEvent("confirmation", 3),
      runtimeObservation: {
        ...first.runtimeObservation,
        observation: {
          kind: "loss" as const,
          count: 1,
          probe: first.runtimeObservation.observation.probe,
        },
      },
    }
    const result = await Effect.runPromise(
      scopedRun([first, boundEvent("confirmation", 2), loss]),
    )
    expect(result.answerability).toMatchObject({
      status: "known-loss",
      rate: null,
    })
  })
  it("does not use a confirmation after the observation window", async () => {
    const last = {
      ...boundEvent("confirmation", 2),
      timestamp: input.window.end,
    }
    const result = await Effect.runPromise(
      scopedRun([boundEvent("attempt", 1), last]),
    )
    expect(result.answerability.resolved).toBe(0)
  })
})

describe("receipt coverage and access", () => {
  it("uses the receipt predicate for the same scoped observations", async () => {
    const { attemptProbe, confirmationProbe, ...declaration } = question
    const result = await Effect.runPromise(
      scopedRun(
        [boundEvent("attempt", 1), boundEvent("confirmation", 2)],
        false,
        {
          ...scoped,
          evidenceScope: {
            ...scoped.evidenceScope,
            question: {
              ...declaration,
              predicate: "receipt-for-same-change",
              requestProbe: attemptProbe,
              committedReceiptProbe: confirmationProbe,
            },
          },
        },
      ),
    )
    expect(result.answerability.rate).toEqual({ resolved: 1, eligible: 1 })
  })
  it("propagates revoked authorization before selecting executions", async () => {
    const result = await Effect.runPromise(
      assessCoverage(Key({ header: "revoked" }), scoped).pipe(
        Effect.provideService(GetProjectWorkflowData, {
          artifactMappings: () =>
            Effect.fail(new Unauthorized({ permission: "read" })),
          listRuns: () => Effect.die("must not select executions"),
        } as unknown as GetProjectWorkflowDataService),
        Effect.flip,
      ),
    )
    expect(result).toBeInstanceOf(Unauthorized)
  })
})

const withClock = <A, E, R>(
  effect: Effect.Effect<A, E, R>,
  instant: string,
) => {
  const millis = Date.parse(instant)
  const nanos = BigInt(millis) * 1_000_000n
  return effect.pipe(
    Effect.provideService(Clock.Clock, {
      currentTimeMillisUnsafe: () => millis,
      currentTimeMillis: Effect.succeed(millis),
      monotonicTimeNanosUnsafe: () => nanos,
      monotonicTimeNanos: Effect.succeed(nanos),
      currentTimeNanosUnsafe: () => nanos,
      currentTimeNanos: Effect.succeed(nanos),
      sleep: () => Effect.void,
    }),
  )
}
describe("authorized coverage clock", () => {
  it.each(["2020-01-01T00:00:00Z", "2099-01-01T00:00:00Z"])(
    "ignores the caller clock %s for maturity",
    async (observedAt) => {
      const result = await Effect.runPromise(
        withClock(
          scopedRun(
            [boundEvent("attempt", 1), boundEvent("confirmation", 2)],
            false,
            { ...scoped, observedAt, maturityDelayMs: 1000 },
          ),
          "2026-11-01T01:00:00.999Z",
        ),
      )
      expect(result.answerability).toMatchObject({
        resolved: 0,
        rate: null,
        limitation: "immature",
      })
    },
  )
  it("cannot revive support by submitting an earlier clock", async () => {
    const result = await Effect.runPromise(
      withClock(
        scopedRun(
          [boundEvent("attempt", 1), boundEvent("confirmation", 2)],
          false,
          {
            ...scoped,
            observedAt: "2020-01-01T00:00:00Z",
            supportExpiresAt: "2026-11-02T00:00:00Z",
          },
        ),
        input.observedAt,
      ),
    )
    expect(result.answerability).toMatchObject({
      status: "unsupported",
      limitation: "expired-support",
      rate: null,
    })
  })
})
