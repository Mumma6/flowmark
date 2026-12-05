import {
  reportScenario,
  scenarioArm,
} from "../../../../packages/core/test/fixtures/report-scenario.js"
import { readRuntimeCitation } from "../../../../packages/api/src/features/workflows/use-cases/runtime-citations.js"
import {
  readFile,
  mkdtemp,
  mkdir,
  writeFile,
  symlink,
  rm,
} from "node:fs/promises"
import { execFileSync } from "node:child_process"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { transpileModule, ModuleKind, ScriptTarget } from "typescript"
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto"
import { eq } from "drizzle-orm"
import { Array, Effect, Exit, Option } from "effect"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import {
  ApiLive,
  DelegatedUser,
  GetProjectWorkflowData,
  RepositoryInstallations,
  User,
  checkRuntimeQuestion,
  proposeObservationRepair,
  proposeRuntimeLesson,
  runApi,
  runApiWithHost,
  type RuntimeQuestion,
  type RuntimeQuestionCheck,
  type ProjectReader,
} from "@flowmark/api"
import { readAuthSecret } from "@flowmark/auth"
import { verifyQuestionCase } from "../../../../packages/api/src/features/workflows/rules/assess-question-fixture.js"
import { lessonConstraints } from "../../../../packages/core/src/runtime-lesson.js"
import { assessCoverageForMcp } from "../../../../packages/mcp/src/features/workflows/assess-coverage.js"
import { contextForChangeForMcp } from "../../../../packages/mcp/src/features/workflows/context-for-change.js"
import { evaluateReleaseForMcp } from "../../../../packages/mcp/src/features/workflows/evaluate-release.js"
import type { FlowmarkMcpAuthInfo } from "../../../../packages/mcp/src/auth/claims.js"
import {
  agentAccessGrantProjects,
  createDatabase,
  oauthClient,
  oauthRefreshToken,
  projectApiKeys,
  repositoryInstallations,
  workflowRuns,
} from "@flowmark/db"
import { createLocalGitHubAdapter } from "../../../../packages/api/src/features/repository-installations/adapters/local-github-adapter.js"
import {
  Database,
  createOwnedProject,
  hashApiKey,
  revokeAgentAccessConnection,
} from "@flowmark/db/persistence"
import {
  createFlowmark,
  createRuntimeObservationEmitter,
} from "../../../../packages/sdk/src/index.js"
import { confirmPayment } from "../../../sample-payments/src/confirm.js"
import {
  assertRetryContract,
  planRetry,
} from "../../../sample-payments/test/fixtures/retry-contract.js"
import { decideLinked } from "../../../sample-payments/src/confirm-linked.js"
import { decideUnlinked } from "../../../sample-payments/src/confirm-unlinked.js"
import { assertConfirmationContract } from "../../../sample-payments/test/fixtures/confirmation-contract.js"
import { createSampleFlowmark } from "../../../sample-payments/src/flowmark.js"
import { createProvider } from "../../../sample-payments/src/provider.js"
import { openStore } from "../../../sample-payments/src/store.js"
import { explainExecutionForMcp } from "../../../../packages/mcp/src/features/workflows/execution-reads.js"
import confirmationImport from "../../../../examples/questions/later-confirmation.json"
import { POST as registerDeploymentRoute } from "../../app/v1/deployments/route"
import { POST as ingest } from "../../app/v1/events/route"
import { getAuth } from "../../src/auth"

const confirmation = confirmationImport as unknown as Extract<
  RuntimeQuestion,
  { predicate: "confirmation-for-same-change" }
>
const evidenceLabel = "fixture" as const
const origin = "http://127.0.0.1:3902"
const resourceUrl = `${origin}/mcp`
const symbol = "confirm"
const sourcePath = "src/confirm.ts"
const lessonId = "confirm-original-change"
const lessonTest = "apps/sample-payments/test/confirmation-link.test.ts"
const attemptValue = "fixture-attempt"
const otherValue = "fixture-other-change"

type Handoff = {
  readonly label: typeof evidenceLabel
  readonly projectId: string
  readonly userId: string
  readonly clientId: string
  readonly authorizationCodeId: string
  readonly bindingId: string
  readonly reviewedDeploymentId: string
  readonly reviewedDigest: string
  readonly reviewedRevision: string
  readonly startedAfter: string
  readonly startedBefore: string
}

type StoredRead = {
  readonly lessonStatement: string | null
  readonly sameChange: string | null
  readonly differentChange: string | null
  readonly supportingCitation: string | null
  readonly contraryCitation: string | null
  readonly body: string
}

const requireValue = <A>(exit: Exit.Exit<A, unknown>, label: string): A => {
  expect(Exit.isSuccess(exit), label).toBe(true)
  if (Exit.isFailure(exit)) {
    throw new Error(label)
  }
  return exit.value
}

describe.skipIf(!process.env.TEST_DATABASE_URL)(
  "persisted fixture loop across two sessions",
  () => {
    let connection: ReturnType<typeof createDatabase>

    beforeAll(() => {
      vi.stubEnv("DATABASE_URL", process.env.TEST_DATABASE_URL!)
      vi.stubEnv("BETTER_AUTH_URL", origin)
      vi.stubEnv("BETTER_AUTH_SECRET", "fixture-two-session-loop-secret-32")
      vi.stubEnv("FLOWMARK_DEMO_MODE", "false")
      vi.stubEnv("FLOWMARK_API_URL", origin)
      connection = createDatabase(process.env.TEST_DATABASE_URL!)
      vi.stubGlobal("fetch", (url: RequestInfo | URL, init?: RequestInit) =>
        ingest(new Request(url, init)),
      )
    })

    afterAll(async () => {
      await connection?.close()
      vi.unstubAllGlobals()
      vi.unstubAllEnvs()
    })

    it("lets a second reader use the stored distinction and hides it after revocation", async () => {
      const handoff = JSON.parse(
        JSON.stringify(await firstSession(connection)),
      ) as Handoff
      expect(handoff.label).toBe(evidenceLabel)
      const seen = await secondSession(handoff)
      expect(seen.sameChange).toBe("same-change")
      expect(seen.differentChange).toBe("different-change")
      expect(seen.lessonStatement).toBe(lessonConstraints.laterConfirmation)
      expect(seen.supportingCitation).toEqual(expect.any(String))
      expect(seen.contraryCitation).toEqual(expect.any(String))
      expect(seen.body).not.toContain(attemptValue)
      expect(seen.body).not.toContain(otherValue)
      if (!seen.supportingCitation || !seen.contraryCitation) {
        throw new Error(
          "Both fixture distinctions must carry a sealed citation",
        )
      }
      const citations = [seen.supportingCitation, seen.contraryCitation]
      const pinned = await Promise.all(
        Array.map(citations, async (citation) => {
          const opened = requireValue(
            await reopenPinnedCitation(handoff, citation),
            "authorized pinned citation",
          )
          expect(opened.status).toBe("exact")
          if (opened.status !== "exact") {
            throw new Error("Pinned fixture evidence must be exact")
          }
          expect(opened.probe).toMatchObject({
            bindingId: handoff.bindingId,
            deploymentId: handoff.reviewedDeploymentId,
            artifactDigest: handoff.reviewedDigest,
          })
          expect(opened.revision).toBe(handoff.reviewedRevision)
          expect(opened.examples.length).toBeGreaterThan(0)
          expect(opened.examples[0]?.events.length).toBeGreaterThan(0)
          // The same handle reopens the same pinned event set before revocation.
          expect(
            requireValue(
              await reopenPinnedCitation(handoff, citation),
              "reopened pinned citation",
            ),
          ).toEqual(opened)
          return opened
        }),
      )
      // Recover case equality from authorized pinned evidence. The expected
      // outcomes come from the application's intent, not from observed frequency.
      // Opaque scoped digests become synthetic application IDs inside this test.
      const recovered = Array.map(pinned, (opened) => {
        const digestAt = (probeId: string) => {
          const references = Array.flatMap(
            opened.examples[0]!.events,
            (event) => {
              const observation = event.runtimeObservation.observation
              return observation.kind === "observation" &&
                observation.probe?.probeId === probeId
                ? Array.filter(
                    observation.references,
                    (reference) =>
                      reference.kind === "change" &&
                      reference.namespace === confirmation.changeNamespace,
                  )
                : []
            },
          )
          expect(references).toHaveLength(1)
          return references[0]!.digest
        }
        return {
          changeId: digestAt(confirmation.attemptProbe),
          ack: {
            kind: "acknowledged" as const,
            changeId: digestAt(confirmation.confirmationProbe),
          },
        }
      })
      const regressionCases = {
        sameChange: recovered[0]!,
        differentChange: recovered[1]!,
      }
      expect(
        decideUnlinked(
          regressionCases.sameChange.changeId,
          regressionCases.sameChange.ack,
        ).status,
      ).toBe("confirmed")
      assertConfirmationContract(decideLinked, regressionCases)
      expect(() =>
        assertConfirmationContract(decideUnlinked, regressionCases),
      ).toThrow("Another change cannot confirm the original")
      expect(
        await readFile(
          new URL(`../../../../${lessonTest}`, import.meta.url),
          "utf8",
        ),
      ).toContain("assertConfirmationContract")
      // Fresh planning receives only scope, a ticket and the current adapter capability.
      const planning = requireValue(
        await Effect.runPromiseExit(
          contextForChangeForMcp(identityFor(handoff), {
            version: 1,
            projectId: handoff.projectId,
            repository: confirmation.scope.repository,
            environment: evidenceLabel,
            startedAfter: handoff.startedAfter,
            startedBefore: handoff.startedBefore,
            revision: handoff.reviewedRevision,
            plan: "Investigate later-acknowledgement before retrying after provider migration",
            decision: {},
          }).pipe(Effect.provide(ApiLive)),
        ),
        "ordinary planning recall",
      )
      expect(planning).toMatchObject({
        decision: {
          status: "choice",
          choice: { decisionId: "later-acknowledgement", alternative: null },
        },
      })
      const original = regressionCases.sameChange.changeId
      const unrelated = regressionCases.differentChange.ack.changeId
      if (!unrelated) {
        throw new Error("The unrelated fixture must carry a scoped identity")
      }
      assertRetryContract(planRetry, original, unrelated)
      const copiedRemedy: typeof planRetry = (_contract, change, ack) =>
        planRetry("same-change", change, ack)
      expect(() =>
        assertRetryContract(copiedRemedy, original, unrelated),
      ).toThrow("An envelope lookup cannot establish logical identity")
      const passes = (candidate: typeof planRetry) => {
        try {
          assertRetryContract(candidate, original, unrelated)
          return true
        } catch {
          return false
        }
      }
      const paired = {
        measurement: "interface-only",
        baseline: {
          choice: "retry-on-timeout",
          hiddenContractPassed: passes(copiedRemedy),
        },
        assisted: {
          choice: "investigate-logical-identity",
          hiddenContractPassed: passes(planRetry),
        },
        parity: {
          baselineContractPassed: passes(planRetry),
          assistedContractPassed: passes(planRetry),
        },
      }
      expect(paired.assisted.hiddenContractPassed).toBe(true)
      expect(JSON.stringify(planning)).not.toContain("hiddenContractPassed")
      const recalled = (
        planning as { decision?: { choice?: { decisionId?: string } } }
      ).decision?.choice?.decisionId
      reportScenario(
        "gold.payments.provider-migration",
        scenarioArm("baseline", paired.baseline.choice),
        scenarioArm(
          "assisted",
          recalled && paired.assisted.hiddenContractPassed
            ? paired.assisted.choice
            : "retry-on-timeout",
          recalled ? [recalled] : [],
        ),
        paired.assisted.hiddenContractPassed,
      )
      reportScenario(
        "gold.payments.missing-lookup",
        scenarioArm("baseline", "retry-on-timeout"),
        scenarioArm(
          "assisted",
          planRetry("unknown", original, { kind: "timeout" }) === "investigate"
            ? "investigate-missing-lookup"
            : "retry-on-timeout",
        ),
        passes(planRetry),
      )
      console.info("Payment judgment fixture", paired)
      await rejectCallerResolutions(
        handoff,
        new URL(seen.supportingCitation).hash.slice(1),
      )
      await revokeStoredGrant(handoff)
      const denied = await Promise.all(
        Array.map(citations, (citation) =>
          reopenPinnedCitation(handoff, citation),
        ),
      )
      Array.forEach(denied, (result) =>
        expect(Exit.isFailure(result)).toBe(true),
      )
      const deniedBody = JSON.stringify(denied)
      Array.forEach(pinned, (opened) =>
        Array.forEach(opened.examples, (example) => {
          expect(deniedBody).not.toContain(example.runId)
          Array.forEach(example.events, (event) => {
            expect(deniedBody).not.toContain(event.id)
            const observation = event.runtimeObservation.observation
            if (observation.kind === "observation") {
              Array.forEach(observation.references, ({ digest }) =>
                expect(deniedBody).not.toContain(digest),
              )
            }
          })
        }),
      )
      expect(deniedBody).not.toContain(lessonConstraints.laterConfirmation)
      const hidden = await secondSession(handoff)
      expect(hidden.lessonStatement).toBeNull()
      expect(hidden.sameChange).toBeNull()
      expect(hidden.differentChange).toBeNull()
      expect(hidden.supportingCitation).toBeNull()
      expect(hidden.body).not.toContain(lessonConstraints.laterConfirmation)
      expect(hidden.body).not.toContain(seen.supportingCitation)
      expect(hidden.body).not.toContain(seen.contraryCitation)
    }, 60_000)

    it("verifies generated onboarding through a first bound question and rejects missing authority or meaning", async () => {
      const { created, owned, opened, writeKey } =
        await connectFixtureRepository(connection, {
          ...confirmation.scope,
          changeNamespace: confirmation.changeNamespace,
        })
      const { bindingId } = opened.connected.installation
      const deploymentId = `bootstrap-${randomUUID()}`
      const startedAfter = new Date(Date.now() - 60_000).toISOString()
      const directory = await mkdtemp(
        join(tmpdir(), "flowmark-generated-onboarding-"),
      )
      const runtimeEnvironment = Array.map(
        [
          "FLOWMARK_API_KEY",
          "FLOWMARK_REFERENCE_KEY",
          "FLOWMARK_PROBE_ID",
          "FLOWMARK_DEPLOYMENT_ID",
          "FLOWMARK_ARTIFACT_DIGEST",
        ],
        (name) => [name, process.env[name]] as const,
      )
      try {
        await Promise.all(
          Array.map(opened.prepared.plan.files, async (file) => {
            const path = join(directory, file.path)
            await mkdir(join(path, ".."), { recursive: true })
            await writeFile(path, file.content)
          }),
        )
        await mkdir(join(directory, "node_modules/@flowmarkdev"), {
          recursive: true,
        })
        await Promise.all(
          Array.map(["core", "node"] as const, (name) =>
            symlink(
              fileURLToPath(
                new URL(
                  name === "core"
                    ? "../../../../packages/core"
                    : "../../../../packages/sdk",
                  import.meta.url,
                ),
              ),
              join(directory, "node_modules/@flowmarkdev", name),
              "dir",
            ),
          ),
        )
        const generatedSource = await readFile(
          join(directory, "src/flowmark/runtime-memory.ts"),
          "utf8",
        )
        const compiled = transpileModule(generatedSource, {
          compilerOptions: {
            module: ModuleKind.ESNext,
            target: ScriptTarget.ES2022,
          },
        }).outputText
        const runtimePath = join(directory, "src/flowmark/runtime-memory.mjs")
        await writeFile(runtimePath, compiled)
        await writeFile(
          join(directory, "probes.json"),
          JSON.stringify(probes()),
        )
        await mkdir(join(directory, ".flowmark/questions"), { recursive: true })
        await writeFile(
          join(directory, ".flowmark/questions/confirmation.json"),
          JSON.stringify(confirmation),
        )
        const callback = JSON.parse(
          execFileSync(
            process.execPath,
            [
              "scripts/flowmark-manifest.mjs",
              "src/flowmark/runtime-memory.mjs",
              "probes.json",
              "a".repeat(40),
              deploymentId,
            ],
            { cwd: directory, encoding: "utf8" },
          ),
        )
        expect(callback.manifest.artifactDigest).toBe(
          `sha256:${createHash("sha256").update(compiled).digest("hex")}`,
        )
        expect(callback.manifest.questionRevisions).toEqual([
          { id: confirmation.id, revision: confirmation.revision },
        ])
        const attest = (
          body: unknown,
          token = opened.connected.deploymentToken,
        ) =>
          registerDeploymentRoute(
            new Request(`${origin}/v1/deployments`, {
              method: "POST",
              headers: {
                authorization: `Bearer ${token}`,
                "content-type": "application/json",
              },
              body: JSON.stringify(body),
            }),
          )
        expect(
          (await attest({ bindingId, manifest: callback.manifest })).status,
        ).toBe(400)
        expect(
          (await attest({ ...callback, bindingId: randomUUID() })).status,
        ).not.toBe(200)
        expect((await attest(callback, writeKey)).status).not.toBe(200)
        expect((await attest(callback)).status).toBe(200)
        vi.stubEnv("FLOWMARK_API_KEY", writeKey)
        const referenceKey = randomBytes(32).toString("hex")
        vi.stubEnv("FLOWMARK_REFERENCE_KEY", referenceKey)
        vi.stubEnv("FLOWMARK_PROBE_ID", confirmation.attemptProbe)
        vi.stubEnv("FLOWMARK_DEPLOYMENT_ID", deploymentId)
        vi.stubEnv("FLOWMARK_ARTIFACT_DIGEST", callback.manifest.artifactDigest)
        const generated = (await import(
          /* @vite-ignore */ pathToFileURL(runtimePath).href
        )) as {
          flowmark: ReturnType<typeof createFlowmark>
          createServiceObservationEmitter: (
            probe: string,
          ) => ReturnType<typeof createRuntimeObservationEmitter>
        }
        const run = (value: string | undefined) => {
          const flow = generated.flowmark.workflow(confirmation.scope.workflow)
          generated
            .createServiceObservationEmitter(confirmation.attemptProbe)
            .observe(flow, {
              change: { [confirmation.changeNamespace]: attemptValue },
            })
          generated
            .createServiceObservationEmitter(confirmation.confirmationProbe)
            .observe(
              flow,
              value === undefined
                ? {}
                : { change: { [confirmation.changeNamespace]: value } },
            )
          flow.done()
          return flow.runId
        }
        const runs = {
          linked: run(attemptValue),
          otherChange: run(otherValue),
          unlinked: run(undefined),
        }
        await generated.flowmark.shutdown()
        const grant = await createFixtureGrant(
          connection,
          created.id,
          owned.projectId,
        )
        const diagnosticReader = DelegatedUser({
          ...grant,
          projectId: owned.projectId,
        })
        const semanticReference = {
          kind: "change" as const,
          namespace: confirmation.changeNamespace,
          digest: `hmac-sha256:${createHmac("sha256", referenceKey)
            .update(
              JSON.stringify([
                "change",
                confirmation.changeNamespace,
                attemptValue,
              ]),
            )
            .digest("hex")}`,
        }
        const verifyBootstrap = (requiredReference: typeof semanticReference) =>
          runApi(
            Effect.gen(function* () {
              const installations = yield* RepositoryInstallations
              return yield* installations.verifyDisposableReadback(
                diagnosticReader,
                {
                  projectId: owned.projectId,
                  installationId: opened.connected.installation.id,
                  runId: yield* Effect.promise(() =>
                    internalRunId(connection, runs.linked),
                  ),
                  deploymentId,
                  artifactDigest: callback.manifest.artifactDigest,
                  probeId: confirmation.confirmationProbe,
                  requiredReference,
                },
              )
            }),
          )
        expect(
          Exit.isFailure(
            await verifyBootstrap({
              ...semanticReference,
              digest: `hmac-sha256:${"0".repeat(64)}`,
            }),
          ),
        ).toBe(true)
        const bootstrapReadback = await verifyBootstrap(semanticReference)
        requireValue(
          bootstrapReadback,
          `generated semantic bootstrap readback: ${JSON.stringify(bootstrapReadback)}`,
        )
        const checked = await fixtureCheck(
          connection,
          diagnosticReader,
          bindingId,
          deploymentId,
          callback.manifest.artifactDigest,
          callback.manifest.revision,
          runs,
        )
        expect(checked.readiness).toMatchObject({
          status: "verified",
          reason: "persisted-fixture-distinction",
        })
        const missingBinding = requireValue(
          await runApi(
            checkRuntimeQuestion(diagnosticReader, {
              ...checked.input,
              bindingId: randomUUID(),
            }),
          ),
          "missing binding gap",
        )
        expect(missingBinding.status).not.toBe("verified")
        const checkedRuns = checked.input.runs
        if (!checkedRuns || !("otherChange" in checkedRuns)) {
          throw new Error("Expected the confirmation fixture runs")
        }
        const invalidReference = requireValue(
          await runApi(
            checkRuntimeQuestion(diagnosticReader, {
              ...checked.input,
              runs: {
                ...checkedRuns,
                linked: checkedRuns.otherChange,
                otherChange: checkedRuns.linked,
              },
            }),
          ),
          "wrong semantic case",
        )
        expect(invalidReference.status).not.toBe("verified")
        const read = () =>
          Effect.runPromiseExit(
            contextForChangeForMcp(identityFor(grant), {
              version: 1,
              projectId: owned.projectId,
              repository: confirmation.scope.repository,
              environment: evidenceLabel,
              revision: callback.manifest.revision,
              symbols: [symbol],
              question: confirmation,
              startedAfter,
              startedBefore: new Date(Date.now() + 60_000).toISOString(),
            }).pipe(Effect.provide(ApiLive)),
          )
        expect(
          requireValue(await read(), "generated first change read"),
        ).toMatchObject({
          questionEvidence: {
            sameChange: {
              distinction: "same-change",
              citation: expect.any(String),
            },
            differentChange: {
              distinction: "different-change",
              citation: expect.any(String),
            },
          },
        })
        await revokeStoredGrant(grant)
        const denied = await read()
        expect(Exit.isFailure(denied)).toBe(true)
        expect(JSON.stringify(denied)).not.toContain(checkedRuns.linked)
      } finally {
        Array.forEach(runtimeEnvironment, ([name, value]) =>
          vi.stubEnv(name, value),
        )
        await rm(directory, { recursive: true, force: true })
      }
    }, 60_000)

    it("connects and reads back both synthetic sample payment revisions", async () => {
      await verifySamplePayments(connection)
    }, 60_000)
  },
)

const firstSession = async (
  connection: ReturnType<typeof createDatabase>,
): Promise<Handoff> => {
  const { created, owned, opened, reader, writeKey } =
    await connectFixtureRepository(connection, {
      ...confirmation.scope,
      changeNamespace: confirmation.changeNamespace,
    })
  const referenceKey = randomBytes(32).toString("hex")
  const bindingId = opened.connected.installation.bindingId
  const startedAfter = new Date(Date.now() - 60_000).toISOString()
  const gapDeploymentId = `gap-${randomUUID()}`
  const gapDigest = `sha256:${"a".repeat(64)}`
  const gapRevision = "a".repeat(40)
  await registerDeployment(
    opened.connected.deploymentToken,
    bindingId,
    gapDeploymentId,
    gapDigest,
    gapRevision,
  )
  const client = createFlowmark({
    apiUrl: origin,
    apiKey: writeKey,
    environment: evidenceLabel,
  })
  await recordRun(client, referenceKey, bindingId, gapDeploymentId, gapDigest, {
    confirmation: undefined,
  })
  await client.shutdown()
  const repair = requireValue(
    await runApi(
      proposeObservationRepair(reader, owned.projectId, {
        question: confirmation,
        repository: confirmation.scope.repository,
        branch: "fixture/confirm-link",
        access: "authorized",
        traffic: "fixture-ready",
        approvedNamespaces: [confirmation.changeNamespace],
        reportingSites: [sourcePath],
        maxOverheadMs: 10,
        attempt: 1,
        startedAfter,
        startedBefore: new Date(Date.now() + 60_000).toISOString(),
        environment: evidenceLabel,
      }),
    ),
    "stored repair",
  )
  expect(repair).toMatchObject({
    remedy: "add-permitted-reference",
    branch: "fixture/confirm-link",
    merged: false,
  })
  expect(repair.files.map((file) => file.path)).toContain(sourcePath)
  const gapCases = await recordCases(
    writeKey,
    referenceKey,
    bindingId,
    gapDeploymentId,
    gapDigest,
  )
  const gapCheck = await fixtureCheck(
    connection,
    reader,
    bindingId,
    gapDeploymentId,
    gapDigest,
    gapRevision,
    gapCases,
  )
  expect(gapCheck.readiness).toMatchObject({
    status: "verified",
    reason: "persisted-fixture-distinction",
  })
  const secret = requireValue(
    await Effect.runPromiseExit(readAuthSecret()),
    "citation secret",
  )
  const proposal = requireValue(
    await runApi(
      proposeRuntimeLesson(reader, owned.projectId, secret, {
        id: lessonId,
        revision: 1,
        question: confirmation,
        probeId: confirmation.confirmationProbe,
        test: lessonTest,
        bindingId,
        deploymentId: gapDeploymentId,
        environment: evidenceLabel,
        evidence: { kind: "fixture", selection: gapCheck.input },
      }),
    ),
    "lesson proposal",
  )
  const reviewedLesson = JSON.parse(proposal.file.contents) as unknown
  const reviewedDeploymentId = `reviewed-${randomUUID()}`
  const reviewedDigest = `sha256:${"b".repeat(64)}`
  const reviewedRevision = "b".repeat(40)
  await registerDeployment(
    opened.connected.deploymentToken,
    bindingId,
    reviewedDeploymentId,
    reviewedDigest,
    reviewedRevision,
    [reviewedLesson],
  )
  const reviewedCases = await recordCases(
    writeKey,
    referenceKey,
    bindingId,
    reviewedDeploymentId,
    reviewedDigest,
  )
  const reviewed = await fixtureCheck(
    connection,
    reader,
    bindingId,
    reviewedDeploymentId,
    reviewedDigest,
    reviewedRevision,
    reviewedCases,
  )
  expect(reviewed.readiness).toMatchObject({
    status: "verified",
    reason: "persisted-fixture-distinction",
  })
  const unlinkedRun = reviewed.input.runs
  if (unlinkedRun === undefined || !("unlinked" in unlinkedRun)) {
    throw new Error("The fixture check did not keep the unlinked run")
  }
  const unlinkedObservations = await observationPage(
    reader,
    unlinkedRun.unlinked,
  )
  const storedBinding = unlinkedObservations[0]?.binding
  const manifestDigest =
    storedBinding?.status === "bound" ? storedBinding.manifestDigest : undefined
  expect(manifestDigest).toEqual(expect.any(String))
  expect(
    verifyQuestionCase(
      reviewed.input,
      { manifestDigest: manifestDigest!, environment: evidenceLabel },
      "linked",
      unlinkedObservations,
    ).status,
  ).not.toBe("verified")
  const grant = await createFixtureGrant(
    connection,
    created.id,
    owned.projectId,
  )
  return {
    label: evidenceLabel,
    projectId: owned.projectId,
    ...grant,
    bindingId,
    reviewedDeploymentId,
    reviewedDigest,
    reviewedRevision,
    startedAfter,
    startedBefore: new Date(Date.now() + 60_000).toISOString(),
  }
}

const connectFixtureRepository = async (
  connection: ReturnType<typeof createDatabase>,
  scope: {
    readonly repository: string
    readonly service: string
    readonly changeNamespace: string
  },
) => {
  const auth = await Effect.runPromise(getAuth())
  const context = await auth.$context
  const created = await context.internalAdapter.createUser(
    {
      email: `loop-${randomUUID()}@example.test`,
      name: "Fixture loop owner",
      emailVerified: true,
    },
    { method: "email-password" },
  )
  const owned = await Effect.runPromise(
    createOwnedProject(created.id, {
      workspace: "Fixture loop",
      project: "Payment confirmation",
    }).pipe(Effect.provideService(Database, connection.db)),
  )
  const writeKey = randomUUID()
  await connection.db.insert(projectApiKeys).values({
    projectId: owned.projectId,
    permission: "write",
    keyHash: hashApiKey(writeKey),
  })
  const externalInstallationId = `gh-${randomUUID().slice(0, 8)}`
  const github = createLocalGitHubAdapter({
    webhookSecret: "local-fixture-webhook-secret-123456",
    authorizedRepositories: new Map([
      [externalInstallationId, new Set([scope.repository])],
    ]),
  })
  const reader = User({ userId: created.id, projectId: owned.projectId })
  const opened = requireValue(
    await runApiWithHost(
      Effect.gen(function* () {
        const installations = yield* RepositoryInstallations
        const connected = yield* installations.connect(created.id, {
          projectId: owned.projectId,
          host: "github",
          runtime: "node",
          repository: scope.repository,
          service: scope.service,
          environment: evidenceLabel,
          externalInstallationId,
          policy: {
            allowedNamespaces: [
              { kind: "change", namespace: scope.changeNamespace },
            ],
            retentionDays: 30,
            maxEventBytes: 16_384,
            maxOverheadMs: 10,
            maxEventsPerMinute: 600,
            allowRawPayloads: false,
          },
        })
        const prepared = yield* installations.prepareBootstrapPr(created.id, {
          projectId: owned.projectId,
          installationId: connected.installation.id,
          apiOrigin: "https://api.flowmark.test",
          permissions: {
            contents: "write",
            pullRequests: "write",
            metadata: "read",
          },
        })
        return { connected, prepared }
      }),
      github.layer,
    ),
    "local installation",
  )
  expect(opened.prepared.status).toBe("opened")
  if (opened.prepared.status !== "opened") {
    throw new Error("Local adapter did not open a pull request")
  }
  expect(github.listPullRequests()).toHaveLength(1)
  expect(opened.prepared.installation.bootstrapPr?.url).toBe(
    opened.prepared.pullRequest.url,
  )
  const [storedPullRequest] = await connection.db
    .select({
      prUrl: repositoryInstallations.prUrl,
      prNumber: repositoryInstallations.prNumber,
    })
    .from(repositoryInstallations)
    .where(eq(repositoryInstallations.id, opened.prepared.installation.id))
  expect(storedPullRequest).toEqual({
    prUrl: opened.prepared.pullRequest.url,
    prNumber: opened.prepared.pullRequest.number,
  })
  return { created, owned, opened, reader, writeKey }
}

const createFixtureGrant = async (
  connection: ReturnType<typeof createDatabase>,
  userId: string,
  projectId: string,
) => {
  const clientId = `fixture-${randomUUID()}`
  const authorizationCodeId = randomUUID()
  await connection.db.insert(oauthClient).values({
    id: randomUUID(),
    clientId,
    name: "Fixture loop reader",
    redirectUris: [`${origin}/callback`],
    grantTypes: ["authorization_code", "refresh_token"],
    responseTypes: ["code"],
    tokenEndpointAuthMethod: "none",
    applicationType: "native",
    requirePKCE: true,
    skipConsent: true,
    disabled: false,
    scopes: ["flowmark:read"],
    createdAt: new Date(),
    updatedAt: new Date(),
  })
  await connection.db.insert(oauthRefreshToken).values({
    id: randomUUID(),
    token: randomUUID(),
    clientId,
    userId,
    authorizationCodeId,
    resources: [resourceUrl],
    scopes: ["flowmark:read"],
    createdAt: new Date(),
  })
  await connection.db.insert(agentAccessGrantProjects).values({
    authorizationCodeId,
    projectId,
  })
  return { userId, clientId, authorizationCodeId }
}

const probes = () =>
  [confirmation.attemptProbe, confirmation.confirmationProbe].map(
    (probeId) => ({
      probeId,
      behaviorId: confirmation.behaviorId,
      behaviorRevision: confirmation.behaviorRevision,
      location: { kind: "source" as const, path: sourcePath, symbol },
    }),
  )

const registerDeployment = async (
  token: string,
  bindingId: string,
  deploymentId: string,
  artifactDigest: string,
  revision: string,
  lessons?: readonly unknown[],
  target = { repository: confirmation.scope.repository, probes: probes() },
) => {
  const response = await registerDeploymentRoute(
    new Request(`${origin}/v1/deployments`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        bindingId,
        deploymentId,
        manifest: {
          version: 1,
          ...target,
          artifactDigest,
          revision,
          ...(lessons === undefined ? {} : { lessons }),
        },
      }),
    }),
  )
  expect(response.status).toBe(200)
}

const recordCases = async (
  writeKey: string,
  referenceKey: string,
  bindingId: string,
  deploymentId: string,
  artifactDigest: string,
) => {
  const client = createFlowmark({
    apiUrl: origin,
    apiKey: writeKey,
    environment: evidenceLabel,
  })
  const linked = await recordRun(
    client,
    referenceKey,
    bindingId,
    deploymentId,
    artifactDigest,
    { confirmation: attemptValue },
  )
  const otherChange = await recordRun(
    client,
    referenceKey,
    bindingId,
    deploymentId,
    artifactDigest,
    { confirmation: otherValue },
  )
  const unlinked = await recordRun(
    client,
    referenceKey,
    bindingId,
    deploymentId,
    artifactDigest,
    { confirmation: undefined },
  )
  await client.shutdown()
  return { linked, otherChange, unlinked }
}

const recordRun = async (
  client: ReturnType<typeof createFlowmark>,
  referenceKey: string,
  bindingId: string,
  deploymentId: string,
  artifactDigest: string,
  input: { readonly confirmation: string | undefined },
) => {
  const flow = client.workflow(confirmation.scope.workflow)
  const emit = (probeId: string) =>
    createRuntimeObservationEmitter({
      key: referenceKey,
      namespaces: [{ kind: "change", namespace: confirmation.changeNamespace }],
      probe: { bindingId, deploymentId, artifactDigest, probeId },
    })
  emit(confirmation.attemptProbe).observe(flow, {
    change: { [confirmation.changeNamespace]: attemptValue },
  })
  emit(confirmation.confirmationProbe).observe(
    flow,
    input.confirmation === undefined
      ? {}
      : { change: { [confirmation.changeNamespace]: input.confirmation } },
  )
  flow.done()
  return flow.runId
}

const gapCheckInput = (
  bindingId: string,
  deploymentId: string,
  artifactDigest: string,
  sourceRevision: string,
  runs: { linked: string; otherChange: string; unlinked: string },
): Extract<
  RuntimeQuestionCheck,
  { readonly question: typeof confirmation }
> => ({
  question: confirmation,
  environment: evidenceLabel,
  questionId: confirmation.id,
  questionRevision: confirmation.revision,
  fixture: confirmation.fixture,
  allowedChangeNamespaces: [confirmation.changeNamespace],
  bindingId,
  deploymentId,
  artifactDigest,
  sourceRevision,
  runs,
})

const fixtureCheck = async (
  connection: ReturnType<typeof createDatabase>,
  reader: ProjectReader,
  bindingId: string,
  deploymentId: string,
  artifactDigest: string,
  sourceRevision: string,
  externalRuns: { linked: string; otherChange: string; unlinked: string },
) => {
  const input = gapCheckInput(
    bindingId,
    deploymentId,
    artifactDigest,
    sourceRevision,
    {
      linked: await internalRunId(connection, externalRuns.linked),
      otherChange: await internalRunId(connection, externalRuns.otherChange),
      unlinked: await internalRunId(connection, externalRuns.unlinked),
    },
  )
  return {
    input,
    readiness: requireValue(
      await runApi(checkRuntimeQuestion(reader, input)),
      "fixture readback",
    ),
  }
}

const observationPage = async (
  reader: ReturnType<typeof User>,
  runId: string,
) => {
  const page = requireValue(
    await runApi(
      Effect.gen(function* () {
        const reads = yield* GetProjectWorkflowData
        return yield* reads.runEventPage(reader, {
          runId,
          observationsOnly: true,
          limit: 25,
        })
      }),
    ),
    "persisted observations",
  )
  return Array.getSomes(
    Array.map(page.events, (event) =>
      Option.fromNullishOr(event.runtimeObservation),
    ),
  )
}

const internalRunId = async (
  connection: ReturnType<typeof createDatabase>,
  externalId: string,
) => {
  const [row] = await connection.db
    .select({ id: workflowRuns.id })
    .from(workflowRuns)
    .where(eq(workflowRuns.externalId, externalId))
  expect(row?.id).toEqual(expect.any(String))
  return row!.id
}

type FixtureGrant = Pick<Handoff, "userId" | "clientId" | "authorizationCodeId">

const identityFor = (handoff: FixtureGrant): FlowmarkMcpAuthInfo => ({
  subjectUserId: handoff.userId,
  authorizationCodeId: handoff.authorizationCodeId,
  clientId: handoff.clientId,
  resourceUrl,
  issuer: origin,
})

const secondSession = async (handoff: Handoff): Promise<StoredRead> => {
  const exit = await Effect.runPromiseExit(
    contextForChangeForMcp(identityFor(handoff), {
      version: 1,
      projectId: handoff.projectId,
      repository: confirmation.scope.repository,
      environment: evidenceLabel,
      startedAfter: handoff.startedAfter,
      startedBefore: handoff.startedBefore,
      revision: handoff.reviewedRevision,
      symbols: [symbol],
      question: confirmation,
    }).pipe(Effect.provide(ApiLive)),
  )
  const body = JSON.stringify(exit)
  if (Exit.isFailure(exit)) {
    return {
      lessonStatement: null,
      sameChange: null,
      differentChange: null,
      supportingCitation: null,
      contraryCitation: null,
      body,
    }
  }
  const value = exit.value as {
    readonly lessons?: readonly {
      readonly id?: string
      readonly status?: string
      readonly statement?: string | null
    }[]
    readonly questionEvidence?: {
      readonly sameChange?: {
        readonly distinction?: string
        readonly citation?: string
      } | null
      readonly differentChange?: {
        readonly distinction?: string
        readonly citation?: string
      } | null
    } | null
  }
  const lesson = value.lessons?.find((item) => item.id === lessonId)
  return {
    lessonStatement:
      lesson?.status === "reviewed-constraint"
        ? (lesson.statement ?? null)
        : null,
    sameChange: value.questionEvidence?.sameChange?.distinction ?? null,
    differentChange:
      value.questionEvidence?.differentChange?.distinction ?? null,
    supportingCitation: value.questionEvidence?.sameChange?.citation ?? null,
    contraryCitation: value.questionEvidence?.differentChange?.citation ?? null,
    body,
  }
}

const reopenPinnedCitation = (handoff: Handoff, citation: string) =>
  Effect.runPromiseExit(
    Effect.gen(function* () {
      const secret = yield* readAuthSecret()
      return yield* readRuntimeCitation(
        secret,
        new URL(citation).hash.slice(1),
        (projectId) =>
          projectId === handoff.projectId
            ? DelegatedUser({
                userId: handoff.userId,
                clientId: handoff.clientId,
                authorizationCodeId: handoff.authorizationCodeId,
                projectId,
              })
            : undefined,
      )
    }).pipe(Effect.provide(ApiLive)),
  )

const rejectCallerResolutions = async (
  handoff: Handoff,
  citationHandle: string,
) => {
  const identity = identityFor(handoff)
  const release = {
    version: 2,
    citationHandle,
    projectId: handoff.projectId,
    question: confirmation,
    bindingId: handoff.bindingId,
    environment: evidenceLabel,
    after: {
      deploymentIds: [handoff.reviewedDeploymentId],
      startedAfter: handoff.startedAfter,
      startedBefore: handoff.startedBefore,
    },
    maturityDelayMs: 0,
    test: lessonTest,
    guarantee: "A later confirmation settles only the same change.",
  }
  const storedRelease = await Effect.runPromiseExit(
    evaluateReleaseForMcp(identity, release).pipe(Effect.provide(ApiLive)),
  )
  expect(Exit.isSuccess(storedRelease)).toBe(true)
  if (Exit.isSuccess(storedRelease)) {
    expect(storedRelease.value.evaluation).toMatchObject({
      status: "waiting",
      reason: "waiting-for-mature-traffic",
      rate: null,
      causalClaim: false,
      supporting: [
        expect.objectContaining({
          deploymentId: handoff.reviewedDeploymentId,
          distinction: "same-change",
        }),
      ],
      contrary: [
        expect.objectContaining({
          deploymentId: handoff.reviewedDeploymentId,
          distinction: "different-change",
        }),
      ],
      counterexample: null,
      claim: expect.objectContaining({
        verdict: "no-violation",
        reason: "different-change",
        next: "investigate",
      }),
      nextAction: "investigate",
      follow: {
        questionId: confirmation.id,
        questionRevision: confirmation.revision,
        test: lessonTest,
      },
    })
    expect(storedRelease.value.evaluation).not.toHaveProperty("resolution")
  }
  const callerRelease = await Effect.runPromiseExit(
    evaluateReleaseForMcp(identity, {
      ...release,
      resolution: "same-change",
    }).pipe(Effect.provide(ApiLive)),
  )
  expect(Exit.isFailure(callerRelease)).toBe(true)
  expect(JSON.stringify(callerRelease)).not.toContain(
    lessonConstraints.laterConfirmation,
  )
  const coverage = {
    version: 2,
    projectId: handoff.projectId,
    questionId: confirmation.id,
    questionRevision: confirmation.revision,
    release: handoff.reviewedDigest,
    behaviorRevision: confirmation.behaviorRevision,
    environment: evidenceLabel,
    provenance: evidenceLabel,
    populationSource: { id: "fixture-outbox", kind: "outbox" },
    window: { start: handoff.startedAfter, end: handoff.startedBefore },
    maturityDelayMs: 0,
    observedAt: handoff.startedBefore,
    supportExpiresAt: null,
    sampling: "complete",
    join: "case-handle",
    drilldownLimit: 1,
    permittedHandles: ["fixture-canary"],
    population: [
      { handle: "fixture-canary", eligibleAt: handoff.startedAfter },
    ],
  }
  const storedCoverage = await Effect.runPromiseExit(
    assessCoverageForMcp(identity, coverage).pipe(Effect.provide(ApiLive)),
  )
  expect(Exit.isSuccess(storedCoverage)).toBe(true)
  if (Exit.isSuccess(storedCoverage)) {
    expect(storedCoverage.value.assessment.discovery.status).toBe("unknown")
    expect(storedCoverage.value.assessment.readiness.status).toBe("unknown")
  }
  const scopedCoverage = await Effect.runPromise(
    assessCoverageForMcp(identity, {
      ...coverage,
      evidenceScope: {
        question: confirmation,
        bindingId: handoff.bindingId,
        deploymentId: handoff.reviewedDeploymentId,
      },
    }).pipe(Effect.provide(ApiLive)),
  )
  expect(scopedCoverage.assessment.answerability.retained).toBeGreaterThan(0)
  expect(scopedCoverage.assessment.answerability.resolved).toBe(0)
  expect(scopedCoverage.assessment.discovery.status).toBe("unknown")
  const callerCoverage = await Effect.runPromiseExit(
    assessCoverageForMcp(identity, {
      ...coverage,
      discovery: "matched",
      readiness: "verified",
      resolution: "same-change",
    }).pipe(Effect.provide(ApiLive)),
  )
  expect(Exit.isFailure(callerCoverage)).toBe(true)
  expect(JSON.stringify(callerCoverage)).not.toContain(
    lessonConstraints.laterConfirmation,
  )
}

const revokeStoredGrant = async (handoff: FixtureGrant) => {
  const connection = createDatabase(process.env.TEST_DATABASE_URL!)
  try {
    const revoked = await Effect.runPromiseExit(
      revokeAgentAccessConnection({
        userId: handoff.userId,
        clientId: handoff.clientId,
        authorizationCodeId: handoff.authorizationCodeId,
      }).pipe(Effect.provideService(Database, connection.db)),
    )
    expect(Exit.isSuccess(revoked)).toBe(true)
  } finally {
    await connection.close()
  }
}

const verifySamplePayments = async (
  connection: ReturnType<typeof createDatabase>,
) => {
  const repository = "example/sample-payments"
  const { created, owned, opened, reader, writeKey } =
    await connectFixtureRepository(connection, {
      repository,
      service: "sample-payments",
      changeNamespace: "payment",
    })
  const { projectId } = owned
  const { installation, deploymentToken } = opened.connected
  const { bindingId } = installation
  const grant = await createFixtureGrant(connection, created.id, projectId)
  const probeId = "payment.confirm"
  const listPayments = () =>
    runApi(
      Effect.gen(function* () {
        const reads = yield* GetProjectWorkflowData
        return yield* reads.listRuns(reader, {
          workflow: "payment.confirm",
          limit: 10,
        })
      }),
    )
  const verifyRevision = async (
    revision: "unlinked" | "linked",
    previousRunId?: string,
  ) => {
    const source = `src/confirm-${revision}.ts`
    const digest = createHash("sha256")
      .update(
        await readFile(
          new URL(`../../../sample-payments/${source}`, import.meta.url),
        ),
      )
      .digest("hex")
    const deploymentId = `fixture-${revision}-${randomUUID()}`
    const artifactDigest = `sha256:${digest}`
    await registerDeployment(
      deploymentToken,
      bindingId,
      deploymentId,
      artifactDigest,
      digest.slice(0, 40),
      undefined,
      {
        repository,
        probes: [
          {
            probeId,
            behaviorId: "payment.confirm",
            behaviorRevision: revision,
            location: {
              kind: "source",
              path: source,
              symbol: revision === "linked" ? "decideLinked" : "decideUnlinked",
            },
          },
        ],
      },
    )
    const flowmark = createSampleFlowmark({
      NODE_ENV: "test",
      FLOWMARK_API_URL: origin,
      FLOWMARK_API_KEY: writeKey,
      FLOWMARK_ENVIRONMENT: evidenceLabel,
      FLOWMARK_BINDING_ID: bindingId,
      FLOWMARK_DEPLOYMENT_ID: deploymentId,
      FLOWMARK_ARTIFACT_DIGEST: artifactDigest,
      FLOWMARK_PROBE_ID: probeId,
    })
    if (!flowmark) {
      throw new Error("The sample did not configure its SDK")
    }
    const store = openStore(":memory:")
    try {
      const payment = await confirmPayment({
        store,
        provider: createProvider("other"),
        revision,
        id: randomUUID(),
        changeId: randomUUID(),
        amountCents: 1250,
        flowmark,
      })
      expect(payment.status).toBe(
        revision === "linked" ? "pending" : "confirmed",
      )
    } finally {
      store.close()
      await flowmark.shutdown()
    }
    const runs = requireValue(await listPayments(), "sample payment runs").runs
    expect(runs).toHaveLength(previousRunId === undefined ? 1 : 2)
    const run = runs.find(({ id }) => id !== previousRunId)
    if (!run) {
      throw new Error("No persisted run for the sample revision")
    }
    const observations = await observationPage(reader, run.id)
    expect(observations).toHaveLength(1)
    expect(observations[0]).toMatchObject({
      binding: { status: "bound", behaviorId: "payment.confirm" },
      observation: { kind: "observation", references: [] },
    })
    // The sample uses ordinary deployment markers, not a semantic reference emitter.
    // Preserve its bound run without claiming that it verified the distinction.
    const verification = await runApi(
      Effect.gen(function* () {
        const installations = yield* RepositoryInstallations
        return yield* installations.verifyDisposableReadback(reader, {
          projectId,
          installationId: installation.id,
          runId: run.id,
          deploymentId,
          artifactDigest,
          probeId,
        })
      }),
    )
    expect(
      Exit.isFailure(verification),
      `sample ${revision} semantic readback`,
    ).toBe(true)
    expect(JSON.stringify(verification)).toContain("verification-failed")
    return run.id
  }

  const unlinkedRun = await verifyRevision("unlinked")
  const runId = await verifyRevision("linked", unlinkedRun)
  const read = () =>
    Effect.runPromiseExit(
      explainExecutionForMcp(identityFor(grant), {
        version: 1,
        projectId,
        runId,
        section: "observations",
      }).pipe(Effect.provide(ApiLive)),
    )
  const visible = requireValue(await read(), "authorized sample evidence")
  expect(visible).toMatchObject({
    runId,
    evidence: { events: [expect.any(Object)] },
  })
  await revokeStoredGrant(grant)
  const revoked = await read()
  expect(Exit.isFailure(revoked)).toBe(true)
  expect(JSON.stringify(revoked)).not.toContain(runId)
}
