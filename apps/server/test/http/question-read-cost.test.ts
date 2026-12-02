import { createHash, randomUUID } from "node:crypto"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import {
  Array,
  Effect,
  Exit,
  Layer,
  ManagedRuntime,
  Option,
  Order,
  HashSet,
  Redacted,
  Schema,
} from "effect"
import { sql } from "drizzle-orm"
import { expect, it } from "vitest"
import {
  ApiSettings,
  AuthorizeProject,
  AgentAccessLive,
  DelegatedUser,
  GetProjectWorkflowData,
  ProjectCredentialsLive,
  WorkflowRepositoryLive,
} from "@flowmark/api"
import { AGENT_ACCESS_EXECUTION_BOUNDS as bounds } from "@flowmark/auth/agent-access"
import {
  createDatabase,
  user,
  workspaces,
  projects,
  projectMembers,
  oauthClient,
  oauthRefreshToken,
  agentAccessGrantProjects,
  workflows,
  workflowRuns,
  workflowEvents,
  deploymentBindings,
  deploymentReceipts,
} from "@flowmark/db"
import {
  Database,
  WorkflowStore,
  ProjectCredentialsStore,
  AgentAccessStore,
  revokeAgentAccessConnection,
} from "@flowmark/db/persistence"
import { Engine } from "../../../../packages/engine/src/index.js"
import {
  selectQuestionEvidence,
  classifyQuestionObservationPage,
} from "../../../../packages/api/src/features/workflows/use-cases/select-question-evidence.js"
import { readChangeDecision } from "../../../../packages/api/src/features/workflows/use-cases/read-change-decision.js"
import { assessReviewedLessons } from "../../../../packages/api/src/features/workflows/use-cases/assess-reviewed-lessons.js"
import {
  RuntimeQuestionSchema,
  RuntimeLessonSchema,
  lessonConstraints,
  questionProbeIds,
  type DeployedArtifactMapping,
  type StoredRuntimeObservation,
  type RuntimeLesson,
} from "../../../../packages/core/src/index.js"
import declaration from "../../../../examples/questions/later-confirmation.json"

const question = Schema.decodeUnknownSync(RuntimeQuestionSchema)(declaration)
const window = {
  startedAfter: "2026-11-01T00:00:00.000Z",
  startedBefore: "2026-11-02T00:00:00.000Z",
}
const deterministicId = (key: string) => {
  const h = createHash("sha256").update(key).digest("hex")
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}
const percentile = (samples: readonly number[], p: number) => {
  const sorted = Array.sort(samples, Order.Number)
  return Math.round((sorted[Math.ceil(p * sorted.length) - 1] ?? 0) * 100) / 100
}
const summarize = (samples: readonly number[]) => ({
  n: samples.length,
  p50Ms: percentile(samples, 0.5),
  p95Ms: percentile(samples, 0.95),
  maxMs: Math.max(...samples),
})
type Statement = { readonly text: string; readonly params: unknown[] }

it.skipIf(!process.env.TEST_DATABASE_URL)(
  "measures bounded question and lesson reads with real grant fences and sanitized plans",
  async () => {
    const captured: Statement[] = []
    let recording = false
    const connection = createDatabase(process.env.TEST_DATABASE_URL!, {
      statementTimeoutMs: bounds.statementTimeoutMs,
      logger: {
        logQuery(text, params) {
          if (recording) {
            captured.push({ text, params })
          }
        },
      },
    })
    const db = connection.db
    const settings = Layer.succeed(ApiSettings, {
      databaseUrl: Redacted.make(process.env.TEST_DATABASE_URL!),
      demoMode: false,
      mcpResourceUrl: undefined,
    })
    const stores = Layer.mergeAll(
      WorkflowStore.layer,
      ProjectCredentialsStore.layer,
      AgentAccessStore.layer,
    ).pipe(Layer.provide(Layer.succeed(Database, db)))
    const adapters = Layer.mergeAll(
      WorkflowRepositoryLive,
      ProjectCredentialsLive,
      AgentAccessLive,
    ).pipe(Layer.provide(stores))
    const access = AuthorizeProject.layer.pipe(
      Layer.provideMerge(adapters),
      Layer.provide(settings),
    )
    const runtime = ManagedRuntime.make(
      GetProjectWorkflowData.layer.pipe(
        Layer.provide(access),
        Layer.provide(Engine.layer),
      ),
    )
    const projectId = randomUUID(),
      owner = randomUUID(),
      clientId = randomUUID(),
      family = randomUUID(),
      bindingId = randomUUID(),
      workspaceId = randomUUID()
    const reader = DelegatedUser({
      userId: owner,
      clientId,
      authorizationCodeId: family,
      projectId,
    })
    const run = <A, E>(effect: Effect.Effect<A, E, GetProjectWorkflowData>) =>
      runtime.runPromise(effect)
    try {
      await db.insert(user).values({
        id: owner,
        name: "Query cost fixture",
        email: `${owner}@example.test`,
      })
      await db
        .insert(workspaces)
        .values({ id: workspaceId, name: "Query cost fixture" })
      await db
        .insert(projects)
        .values({ id: projectId, workspaceId, name: "Query cost fixture" })
      await db
        .insert(projectMembers)
        .values({ projectId, userId: owner, role: "owner" })
      await db.insert(oauthClient).values({
        id: randomUUID(),
        clientId,
        name: "Query cost fixture",
        redirectUris: ["http://127.0.0.1/callback"],
        tokenEndpointAuthMethod: "none",
        userId: owner,
      })
      await db.insert(oauthRefreshToken).values({
        id: randomUUID(),
        token: randomUUID(),
        clientId,
        userId: owner,
        authorizationCodeId: family,
        scopes: ["flowmark:read"],
        expiresAt: new Date(Date.now() + 86_400_000),
        createdAt: new Date(),
      })
      await db
        .insert(agentAccessGrantProjects)
        .values({ authorizationCodeId: family, projectId })
      await db.insert(deploymentBindings).values({
        id: bindingId,
        projectId,
        repository: question.scope.repository,
        service: question.scope.service,
        environment: "fixture",
        secretHash: "fixture-only",
      })
      const [definition] = await db
        .insert(workflows)
        .values({ projectId, name: question.scope.workflow })
        .returning()
      const seed = async (
        label: string,
        count: number,
        observations: number,
        contrary: number | null,
        loss = false,
        receivedAt = "2026-11-01T00:00:00.000Z",
        lessons: readonly RuntimeLesson[] = [],
      ): Promise<DeployedArtifactMapping> => {
        const artifact = createHash("sha256").update(label).digest("hex")
        const mapping: DeployedArtifactMapping = {
          bindingId,
          deploymentId: label,
          environment: "fixture",
          service: question.scope.service,
          receivedAt,
          manifestDigest: `sha256:${artifact}`,
          manifest: {
            version: 1,
            repository: question.scope.repository,
            revision: artifact.slice(0, 40),
            artifactDigest: `sha256:${artifact}`,
            ...(lessons.length ? { lessons } : {}),
            probes: Array.map(
              [...questionProbeIds(question), "noise"],
              (probeId) => ({
                probeId,
                behaviorId: question.behaviorId,
                behaviorRevision: question.behaviorRevision,
                location: {
                  kind: "source",
                  path: "src/confirm.ts",
                  symbol: "confirm",
                },
              }),
            ),
          },
        }
        await db.insert(deploymentReceipts).values({
          projectId,
          bindingId,
          deploymentId: label,
          manifestDigest: mapping.manifestDigest,
          manifest: mapping.manifest,
          receivedAt: new Date(receivedAt),
        })
        await Effect.runPromise(
          Effect.forEach(Array.range(0, count - 1), (index) =>
            Effect.promise(async () => {
              const runId = deterministicId(`${projectId}/${label}/${index}`)
              const startedAt = new Date(
                Date.parse(window.startedBefore) - (index + 1) * 1000,
              )
              await db.insert(workflowRuns).values({
                id: runId,
                workflowId: definition!.id,
                externalId: `${label}-${index}`,
                startedAt,
                environment: "fixture",
              })
              const events = Array.makeBy(observations, (position) => {
                const role = questionProbeIds(question)[position] ?? "noise"
                const observation: StoredRuntimeObservation = {
                  binding: {
                    status: "bound",
                    manifestDigest: mapping.manifestDigest,
                    revision: mapping.manifest.revision,
                    environment: "fixture",
                    behaviorId: question.behaviorId,
                    behaviorRevision: question.behaviorRevision,
                  },
                  observation:
                    loss && index === 1 && position === 2
                      ? {
                          kind: "loss",
                          count: 1,
                          probe: {
                            bindingId,
                            deploymentId: label,
                            artifactDigest: mapping.manifest.artifactDigest,
                            probeId: role,
                          },
                        }
                      : {
                          kind: "observation",
                          probe: {
                            bindingId,
                            deploymentId: label,
                            artifactDigest: mapping.manifest.artifactDigest,
                            probeId: role,
                          },
                          references: [
                            {
                              kind: "change",
                              namespace: question.changeNamespace,
                              digest: `hmac-sha256:${(index === contrary && position === 1 ? "b" : "a").repeat(64)}`,
                            },
                          ],
                        },
                }
                return {
                  eventId: deterministicId(`${runId}/${position}`),
                  runId,
                  type: "step" as const,
                  step: "runtime.observation",
                  runtimeObservation: observation,
                  occurredAt: new Date(startedAt.getTime() + position),
                }
              })
              await db.insert(workflowEvents).values([
                {
                  eventId: deterministicId(`${runId}/start`),
                  runId,
                  type: "started",
                  occurredAt: startedAt,
                },
                ...events,
                {
                  eventId: deterministicId(`${runId}/done`),
                  runId,
                  type: "completed",
                  occurredAt: new Date(startedAt.getTime() + 100),
                },
              ])
            }),
          ),
        )
        return mapping
      }
      const workloads = [
        {
          label: "sparse",
          runs: 3,
          observations: 2,
          contrary: 2,
          scanned: 3,
          truncated: false,
        },
        {
          label: "noisy-loss",
          runs: 8,
          observations: 24,
          contrary: 7,
          scanned: 8,
          truncated: false,
        },
        {
          label: "run-cap",
          runs: 105,
          observations: 2,
          contrary: 99,
          scanned: 100,
          truncated: true,
        },
        {
          label: "event-cap",
          runs: 2,
          observations: 26,
          contrary: 1,
          scanned: 2,
          truncated: true,
        },
      ]
      const reports: object[] = []
      let representative: Statement[] = []
      await Effect.runPromise(
        Effect.forEach(workloads, (workload) =>
          Effect.promise(async () => {
            const mapping = await seed(
              workload.label,
              workload.runs,
              workload.observations,
              workload.contrary,
              workload.label === "noisy-loss",
            )
            const read = () =>
              run(selectQuestionEvidence(reader, window, mapping, question))
            const expected = await read()
            expect(expected.selection).toMatchObject({
              examinedRuns: workload.scanned,
              eligibleRuns: workload.runs,
              truncated: workload.truncated,
            })
            if (workload.label === "event-cap") {
              expect(expected.sameChange).toBeNull()
              expect(expected.differentChange).toBeNull()
            } else {
              expect(expected.sameChange?.eventIds).toHaveLength(2)
              expect(expected.differentChange?.eventIds).toHaveLength(2)
              expect(expected.differentChange?.runId).toBe(
                deterministicId(
                  `${projectId}/${workload.label}/${workload.contrary}`,
                ),
              )
            }
            const samples: number[] = [],
              counts: number[] = []
            await Effect.runPromise(
              Effect.forEach(Array.range(0, 2), () =>
                Effect.promise(async () => {
                  captured.length = 0
                  recording = true
                  const start = performance.now()
                  const selected = await read()
                  samples.push(performance.now() - start)
                  counts.push(captured.length)
                  recording = false
                  expect(selected).toEqual(expected)
                  if (workload.label === "run-cap") {
                    representative = [...captured]
                  }
                }),
              ),
            )
            expect(HashSet.size(HashSet.fromIterable(counts))).toBe(1)
            reports.push({
              workload: workload.label,
              runs: workload.runs,
              observationsPerRun: workload.observations,
              selection: expected.selection,
              sqlStatements: counts[0],
              elapsed: summarize(samples),
              selectorResultBytes: Buffer.byteLength(JSON.stringify(expected)),
              lossReported: workload.label === "noisy-loss",
            })
            if (workload.label === "noisy-loss") {
              const page = await run(
                GetProjectWorkflowData.use((reads) =>
                  reads.runEventPage(reader, {
                    runId: deterministicId(`${projectId}/${workload.label}/1`),
                    observationsOnly: true,
                    limit: 25,
                  }),
                ),
              )
              expect(
                classifyQuestionObservationPage(page, mapping, question),
              ).toMatchObject({ kind: "inconclusive", reason: "reported-loss" })
            }
          }),
        ),
      )
      const lessons = Array.makeBy(5, (index) =>
        Schema.decodeUnknownSync(RuntimeLessonSchema)({
          version: 1,
          id: `lesson-${index}`,
          revision: 1,
          statement: lessonConstraints.laterConfirmation,
          repository: question.scope.repository,
          behaviorId: question.behaviorId,
          behaviorRevision: question.behaviorRevision,
          probeId: questionProbeIds(question)[0],
          path: "src/confirm.ts",
          symbol: "confirm",
          questionId: question.id,
          questionRevision: question.revision,
          question,
          test: "test/confirm.test.ts",
          sourceRevision: createHash("sha256")
            .update("lesson-approved")
            .digest("hex")
            .slice(0, 40),
          evidence: { kind: "verified-fixture", fixtureId: "cost-fixture" },
        }),
      )
      const reviewed = await seed(
        "lesson-approved",
        1,
        2,
        null,
        false,
        "2026-11-01T00:00:00.000Z",
        lessons,
      )
      const carried = await Effect.runPromise(
        Effect.forEach(["lesson-later-1", "lesson-later-2"], (label, index) =>
          Effect.promise(() =>
            seed(
              label,
              100,
              2,
              null,
              false,
              `2026-11-0${index + 2}T00:00:00.000Z`,
              Schema.decodeUnknownSync(Schema.Array(RuntimeLessonSchema))(
                structuredClone(lessons),
              ),
            ),
          ),
        ),
      )
      const current = carried[1]!
      const input = {
        reader,
        projectId,
        citationSecret: "synthetic-query-cost-secret-32-characters",
        change: { files: ["src/confirm.ts"], symbols: ["confirm"] },
        candidates: [
          {
            deployment: current,
            probe: current.manifest.probes[0]!,
            strength: "exact" as const,
            otherRevision: false,
          },
        ],
        mappings: [current, carried[0]!, reviewed],
      }
      const lessonSamples: number[] = [],
        lessonCounts: number[] = []
      await Effect.runPromise(
        Effect.forEach(Array.range(0, 2), () =>
          Effect.promise(async () => {
            captured.length = 0
            recording = true
            const start = performance.now()
            const result = await run(assessReviewedLessons(input))
            lessonSamples.push(performance.now() - start)
            lessonCounts.push(captured.length)
            recording = false
            expect(result.items).toHaveLength(5)
            expect(
              Array.every(
                result.items,
                (item) =>
                  item.status === "reviewed-constraint" &&
                  item.staleReason === null,
              ),
            ).toBe(true)
          }),
        ),
      )
      expect(HashSet.size(HashSet.fromIterable(lessonCounts))).toBe(1)
      reports.push({
        workload: "five-lessons-two-later-receipts",
        runsPerReceipt: 100,
        lessons: 5,
        receipts: 2,
        sqlStatements: lessonCounts[0],
        elapsed: summarize(lessonSamples),
      })
      const recallReports: object[] = []
      await Effect.runPromise(
        Effect.forEach(
          [
            {
              label: "sparse",
              copies: 1,
              change: { files: ["src/confirm.ts"], symbols: ["confirm"] },
            },
            {
              label: "duplicate",
              copies: 12,
              change: { files: ["src/confirm.ts"], symbols: ["confirm"] },
            },
            {
              label: "noisy-many-revision",
              copies: 12,
              change: { files: ["src/confirm.ts"], symbols: ["confirm"] },
            },
            {
              label: "no-benefit",
              copies: 12,
              change: { files: ["ui/format-only.ts"] },
            },
          ],
          (workload) =>
            Effect.promise(async () => {
              if (workload.label === "noisy-many-revision") {
                await db.insert(deploymentReceipts).values(
                  Array.makeBy(16, (index) => ({
                    projectId,
                    bindingId: current.bindingId,
                    deploymentId: `recall-history-${index}`,
                    manifestDigest: current.manifestDigest,
                    manifest: {
                      ...current.manifest,
                      lessons: current.manifest.lessons?.map((lesson) => ({
                        ...lesson,
                        revision: index + 2,
                      })),
                    },
                    receivedAt: new Date(
                      Date.parse(current.receivedAt) + index + 1,
                    ),
                  })),
                )
              }
              const times: number[] = []
              const statements: number[] = []
              let bytes = 0
              await Effect.runPromise(
                Effect.forEach(Array.range(0, 2), () =>
                  Effect.promise(async () => {
                    captured.length = 0
                    recording = true
                    const start = performance.now()
                    const result = await run(
                      readChangeDecision({
                        reader,
                        projectId,
                        repository: question.scope.repository,
                        change: workload.change,
                        request: {
                          binding: {
                            bindingId: current.bindingId,
                            service: current.service,
                            environment: current.environment,
                          },
                        },
                        mappings: Array.makeBy(workload.copies, () => current),
                        truncated: false,
                        citationSecret:
                          "synthetic-query-cost-secret-32-characters",
                        citationHref: (handle) =>
                          "https://example.test/citation#" + handle,
                      }),
                    )
                    times.push(performance.now() - start)
                    statements.push(captured.length)
                    recording = false
                    bytes = new TextEncoder().encode(
                      JSON.stringify(result),
                    ).byteLength
                    expect(bytes).toBeLessThanOrEqual(4096)
                    expect(captured.length).toBeLessThanOrEqual(16)
                    expect(result.choice).toBeNull()
                    if (workload.label === "no-benefit") {
                      expect(
                        captured.some(({ text }) =>
                          text.includes('"workflow_events"'),
                        ),
                      ).toBe(false)
                    }
                  }),
                ),
              )
              recallReports.push({
                workload: workload.label,
                copies: workload.copies,
                sqlStatements: statements,
                responseBytes: bytes,
                elapsed: summarize(times),
              })
            }),
        ),
      )
      reports.push({
        workload: "ordinary-recall",
        scanCaps: {
          receipts: 12,
          experienceRevisions: 32,
          firstPageDecisions: 1,
        },
        budget: { statements: 16, responseBytes: 4096 },
        measurements: recallReports,
      })
      const plans: object[] = []
      await Effect.runPromise(
        Effect.forEach(
          [
            {
              name: "event-page",
              match: (text: string) =>
                text.includes("to_char") && text.includes("workflow_events"),
            },
            {
              name: "event-count",
              match: (text: string) =>
                text.includes("count(*)::int") &&
                text.includes("runtime_observation"),
            },
            {
              name: "grant",
              match: (text: string) => text.startsWith("SELECT m.user_id"),
            },
          ],
          (kind) =>
            Effect.promise(async () => {
              const statement = Array.findFirst(representative, ({ text }) =>
                kind.match(text),
              ).pipe(Option.getOrThrow)
              expect(statement).toBeDefined()
              const parts = statement!.text.split(/(\$\d+)/g)
              const query = sql.join(
                Array.map(parts, (part) =>
                  /^\$\d+$/.test(part)
                    ? sql.param(statement!.params[Number(part.slice(1)) - 1])
                    : sql.raw(part),
                ),
                sql.raw(""),
              )
              const raw = await db.execute(
                sql`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${query}`,
              )
              const payload = raw[0]?.["QUERY PLAN"] as {
                Plan: Record<string, unknown>
                "Execution Time": number
              }[]
              const sanitize = (node: Record<string, unknown>): object => ({
                node: node["Node Type"],
                relation: node["Relation Name"],
                index: node["Index Name"],
                rows: node["Actual Rows"],
                plannedRows: node["Plan Rows"],
                sharedHits: node["Shared Hit Blocks"],
                sharedReads: node["Shared Read Blocks"],
                children: Array.map(
                  (node.Plans ?? []) as Record<string, unknown>[],
                  sanitize,
                ),
              })
              plans.push({
                name: kind.name,
                executionMs: payload[0]?.["Execution Time"],
                plan: sanitize(payload[0]!.Plan),
              })
            }),
        ),
      )
      await Effect.runPromise(
        revokeAgentAccessConnection({
          userId: owner,
          clientId,
          authorizationCodeId: family,
        }).pipe(Effect.provideService(Database, db)),
      )
      const denied = await run(
        Effect.exit(selectQuestionEvidence(reader, window, reviewed, question)),
      )
      expect(Exit.isFailure(denied)).toBe(true)
      expect(JSON.stringify(denied)).not.toContain(
        deterministicId(`${projectId}/lesson-approved/0`),
      )
      console.log(
        "QUESTION READ COST",
        JSON.stringify({
          fixtureVersion: 1,
          sourceRevision: execFileSync("git", ["rev-parse", "HEAD"], {
            encoding: "utf8",
          }).trim(),
          sourceDigest: createHash("sha256")
            .update(
              readFileSync(
                new URL(
                  "../../../../packages/api/src/features/workflows/use-cases/assess-reviewed-lessons.ts",
                  import.meta.url,
                ),
              ),
            )
            .digest("hex"),
          budgets: bounds,
          reports,
          plans,
          scope:
            "Synthetic disposable PostgreSQL; API selectors and actual delegated authorization; excludes MCP admission, HTTP, presentation and network. Drizzle statements exclude driver transaction control. Timings are observations, not CI thresholds.",
        }),
      )
    } finally {
      recording = false
      await runtime.dispose()
      await connection.close()
    }
  },
  240_000,
)
