import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto"
import { eq, sql } from "drizzle-orm"
import { Deferred, Effect, Exit } from "effect"
import {
  Key,
  maintainQuestionRepair,
  runApi,
  runApiWithHost,
  RepositoryInstallations,
  createLocalGitHubAdapter,
  repositoryHostAdapterLayer,
} from "@flowmark/api"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import {
  createDatabase,
  deploymentBindings,
  projectApiKeys,
  projects,
  repositoryInstallations,
  workspaces,
} from "@flowmark/db"
import {
  createOwnedProject,
  Database,
  hashApiKey,
  WorkflowStore,
} from "@flowmark/db/persistence"
import {
  createFlowmark,
  createRuntimeObservationEmitter,
} from "../../../../packages/sdk/src/index.js"
import { POST as deployment } from "../../app/v1/deployments/route"
import { POST as ingest } from "../../app/v1/events/route"
import { POST as githubWebhook } from "../../app/v1/installations/github/route"
import { getAuth } from "../../src/auth"
import { appRouter } from "../../src/adapters/trpc/router"

describe.skipIf(!process.env.TEST_DATABASE_URL)(
  "repository installation disposable readback and webhook boundary",
  () => {
    const projectId = randomUUID()
    const foreignProjectId = randomUUID()
    const workspaceId = randomUUID()
    const bindingId = randomUUID()
    const installationId = randomUUID()
    const writeKey = randomUUID()
    const readKey = randomUUID()
    const foreignReadKey = randomUUID()
    const referenceKey = randomUUID()
    const deploymentToken = `fmd_${randomBytes(32).toString("hex")}`
    const deploymentId = `bootstrap-${randomUUID()}`
    const artifactDigest = `sha256:${"a".repeat(64)}`
    const sourceRevision = "b".repeat(40)
    const repository = "example/bookings"
    const service = "worker"
    const environment = "staging"
    const probeId = "bootstrap.probe"

    const caller = (key: string) =>
      appRouter.createCaller({
        request: new Request("http://localhost/api/trpc", {
          headers: { authorization: `Bearer ${key}` },
        }),
      })

    let connection: ReturnType<typeof createDatabase>

    beforeAll(async () => {
      vi.stubEnv("DATABASE_URL", process.env.TEST_DATABASE_URL!)
      connection = createDatabase(process.env.TEST_DATABASE_URL!)
      const { db } = connection
      await db
        .insert(workspaces)
        .values({ id: workspaceId, name: "Install integration workspace" })
      await db.insert(projects).values([
        { id: projectId, workspaceId, name: "Install integration project" },
        { id: foreignProjectId, workspaceId, name: "Foreign project" },
      ])
      await db.insert(projectApiKeys).values([
        {
          projectId,
          name: "ingest",
          permission: "write",
          keyHash: hashApiKey(writeKey),
          keyPrefix: "write",
        },
        {
          projectId,
          name: "diagnostic-read",
          permission: "read",
          keyHash: hashApiKey(readKey),
          keyPrefix: "read",
        },
        {
          projectId: foreignProjectId,
          name: "foreign-read",
          permission: "read",
          keyHash: hashApiKey(foreignReadKey),
          keyPrefix: "foreign",
        },
      ])
      await db.insert(deploymentBindings).values({
        id: bindingId,
        projectId,
        repository,
        service,
        environment,
        secretHash: createHash("sha256").update(deploymentToken).digest("hex"),
      })
      await db.insert(repositoryInstallations).values({
        id: installationId,
        projectId,
        bindingId,
        host: "github",
        runtime: "node",
        repository,
        service,
        environment,
        externalInstallationId: `gh-${randomUUID().slice(0, 8)}`,
        policy: {
          allowedNamespaces: [
            { kind: "entity", namespace: "booking" },
            { kind: "change", namespace: "reschedule" },
          ],
          retentionDays: 30,
          maxEventBytes: 16_384,
          maxOverheadMs: 10,
          maxEventsPerMinute: 600,
          allowRawPayloads: false,
        },
        status: "pending-verification",
        coldStartStatus: "pending-deployment-receipt",
      })
      vi.stubGlobal("fetch", (url: RequestInfo | URL, init?: RequestInit) =>
        ingest(new Request(url, init)),
      )
    })

    afterAll(async () => {
      await connection?.close()
      vi.unstubAllGlobals()
      vi.unstubAllEnvs()
    })

    it("verifies one permitted observation with separate deploy, write and read identities", async () => {
      // 1. Deployment attestation identity posts the artifact manifest
      const deployResponse = await deployment(
        new Request("http://localhost/v1/deployments", {
          method: "POST",
          headers: {
            authorization: `Bearer ${deploymentToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            bindingId,
            deploymentId,
            manifest: {
              version: 1,
              repository,
              artifactDigest,
              revision: sourceRevision,
              probes: [
                {
                  probeId,
                  behaviorId: "booking.reschedule",
                  behaviorRevision: "1",
                  location: {
                    kind: "source",
                    path: "src/bookings/reschedule.ts",
                    symbol: "applyReschedule",
                  },
                },
              ],
            },
          }),
        }),
      )
      expect(deployResponse.status).toBe(200)

      // 2. Ingestion write identity records one permitted observation via SDK
      const flowmark = createFlowmark({
        apiUrl: "http://localhost",
        apiKey: writeKey,
        environment,
      })
      const emitter = createRuntimeObservationEmitter({
        key: referenceKey,
        namespaces: [
          { kind: "entity", namespace: "booking" },
          { kind: "change", namespace: "reschedule" },
        ],
        probe: { bindingId, deploymentId, artifactDigest, probeId },
      })
      const flow = flowmark.workflow("booking.reschedule")
      emitter.observe(flow, {
        entity: { booking: "B-100" },
        change: { reschedule: "C-100" },
      })
      flow.done()
      await flowmark.shutdown()

      // 3. Separate diagnostic read identity resolves the persisted run and verifies readback
      const readApi = caller(readKey)
      const listed = await readApi.run.list({
        workflow: "booking.reschedule",
        externalId: flow.runId,
      })
      expect(listed.runs).toHaveLength(1)
      const runId = listed.runs[0]!.id

      // Foreign read identity is denied
      await expect(
        caller(foreignReadKey).repositoryInstallation.verifyDisposableReadback({
          projectId,
          installationId,
          runId,
          deploymentId,
          artifactDigest,
          probeId,
        }),
      ).rejects.toThrow()

      const requiredReference = {
        kind: "change" as const,
        namespace: "reschedule",
        digest: `hmac-sha256:${createHmac("sha256", referenceKey)
          .update(JSON.stringify(["change", "reschedule", "C-100"]))
          .digest("hex")}`,
      }
      await expect(
        readApi.repositoryInstallation.verifyDisposableReadback({
          projectId,
          installationId,
          runId,
          deploymentId,
          artifactDigest,
          probeId,
          requiredReference: {
            ...requiredReference,
            digest: `hmac-sha256:${"0".repeat(64)}`,
          },
        }),
      ).rejects.toThrow()
      // A valid deployment marker binds the run but proves no semantic reference.
      const markerClient = createFlowmark({
        apiUrl: "http://localhost",
        apiKey: writeKey,
        environment,
        deployment: { bindingId, deploymentId, artifactDigest, probeId },
      })
      const marker = markerClient.workflow("marker.only")
      marker.done()
      await markerClient.shutdown()
      const markerRuns = await readApi.run.list({
        workflow: "marker.only",
        externalId: marker.runId,
      })
      const markerRunId = markerRuns.runs[0]!.id
      await expect(
        readApi.repositoryInstallation.verifyDisposableReadback({
          projectId,
          installationId,
          runId: markerRunId,
          deploymentId,
          artifactDigest,
          probeId,
        }),
      ).rejects.toThrow()
      // Rejected observations must not leak into an authorized read of the run.
      const invalidClient = createFlowmark({
        apiUrl: "http://localhost",
        apiKey: writeKey,
        environment,
      })
      const invalidFlow = invalidClient.workflow("policy.rejection")
      await invalidClient.flush()
      const deniedEventId = randomUUID()
      const response = await ingest(
        new Request("http://localhost/v1/events", {
          method: "POST",
          headers: {
            authorization: `Bearer ${writeKey}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            eventId: deniedEventId,
            event: {
              type: "step",
              workflow: "policy.rejection",
              runId: invalidFlow.runId,
              timestamp: new Date().toISOString(),
              step: "runtime.observation",
              observation: {
                kind: "observation",
                probe: { bindingId, deploymentId, artifactDigest, probeId },
                references: [{ ...requiredReference, namespace: "private" }],
              },
            },
          }),
        }),
      )
      expect(response.status).toBe(400)
      invalidFlow.done()
      await invalidClient.shutdown()
      const rejectedRun = await readApi.run.list({
        workflow: "policy.rejection",
        externalId: invalidFlow.runId,
      })
      const rejectedPage = await connection.db.query.workflowEvents.findFirst({
        where: (events, { eq }) => eq(events.eventId, deniedEventId),
      })
      expect(rejectedPage).toBeUndefined()
      expect(rejectedRun.runs).toHaveLength(1)
      // Authorized diagnostic read verifies the installation and updates cold-start state
      const verified =
        await readApi.repositoryInstallation.verifyDisposableReadback({
          projectId,
          installationId,
          runId,
          deploymentId,
          artifactDigest,
          probeId,
          requiredReference,
        })
      expect(verified.installation.status).toBe("active")
      expect(verified.installation.coldStartStatus).toBe(
        "pending-eligible-traffic",
      )
      expect(verified.verifiedEventIds.length).toBeGreaterThan(0)
    })

    it("preserves stable probes, identifies a semantic split and coalesces a stored repair", async () => {
      const workflow = "booking.maintenance"
      const question = {
        version: 1,
        id: "booking.confirmation-link",
        revision: 1,
        text: "Did the confirmation name the same change?",
        scope: { repository, service, workflow },
        behaviorId: "booking.reschedule",
        behaviorRevision: "1",
        choices: [
          "Reconcile the same change.",
          "Handle a different change separately.",
        ],
        eligibleUnit: "logical-request",
        predicate: "confirmation-for-same-change",
        attemptProbe: "maintenance.attempt",
        confirmationProbe: "maintenance.confirmation",
        changeNamespace: "reschedule",
        maturity: "completed-fixture-transaction",
        fixture: "maintenance.confirmation",
      }
      const deploy = async (
        id: string,
        letter: string,
        behaviorRevision: string,
        folder: string,
      ) => {
        const artifactDigest = `sha256:${letter.repeat(64)}`
        const response = await deployment(
          new Request("http://localhost/v1/deployments", {
            method: "POST",
            headers: { authorization: `Bearer ${deploymentToken}` },
            body: JSON.stringify({
              bindingId,
              deploymentId: id,
              manifest: {
                version: 1,
                repository,
                artifactDigest,
                revision: letter.repeat(40),
                probes: [question.attemptProbe, question.confirmationProbe].map(
                  (probeId) => ({
                    probeId,
                    behaviorId: question.behaviorId,
                    behaviorRevision,
                    location: {
                      kind: "source",
                      path: `src/${folder}/${probeId}.ts`,
                      symbol: probeId,
                    },
                  }),
                ),
              },
            }),
          }),
        )
        expect(response.status).toBe(200)
        return artifactDigest
      }
      const initial = `initial-${randomUUID()}`
      const moved = `moved-${randomUUID()}`
      const split = `split-${randomUUID()}`
      await deploy(initial, "c", "1", "payments")
      const movedArtifact = await deploy(moved, "d", "1", "settlements")
      await deploy(split, "e", "2", "settlements")
      const read = (request: object, key = readKey) =>
        runApi(
          maintainQuestionRepair(
            Key({ header: `Bearer ${key}` }),
            projectId,
            request,
          ),
        )
      const input = {
        installationId,
        question,
        deploymentId: moved,
        trigger: { kind: "deployment", deploymentId: moved },
      }
      const preserved = await read({ ...input, previousDeploymentId: initial })
      expect(Exit.isSuccess(preserved) && preserved.value).toMatchObject({
        decision: "preserve",
        readiness: "unknown",
        repair: null,
      })
      const changed = await read({
        ...input,
        previousDeploymentId: moved,
        deploymentId: split,
        trigger: { kind: "deployment", deploymentId: split },
      })
      expect(Exit.isSuccess(changed) && changed.value).toMatchObject({
        decision: "successor",
        meanings: {
          previous: { questionRevision: 1, behaviorRevision: "1" },
          current: { questionRevision: 2, behaviorRevision: "2" },
        },
      })
      const store = await Effect.runPromise(
        WorkflowStore.make.pipe(Effect.provideService(Database, connection.db)),
      )
      const now = Date.now()
      const at = (offset: number) => new Date(now + offset).toISOString()
      const handle = `hmac-sha256:${"a".repeat(64)}`
      const run = { workflow, runId: randomUUID(), timestamp: at(-6_000) }
      const append = (event: Parameters<typeof store.append>[2]) =>
        Effect.runPromise(store.append(projectId, randomUUID(), event))
      await append({ ...run, type: "started" })
      for (const [probeId, offset, references] of [
        [
          question.attemptProbe,
          -5_000,
          [{ kind: "change", namespace: "reschedule", digest: handle }],
        ],
        [question.confirmationProbe, -4_000, []],
      ] as const) {
        await append({
          ...run,
          timestamp: at(offset),
          type: "step",
          step: "runtime.observation",
          observation: {
            kind: "observation",
            references,
            probe: {
              bindingId,
              deploymentId: moved,
              artifactDigest: movedArtifact,
              probeId,
            },
          },
        })
      }
      await append({ ...run, timestamp: at(-3_000), type: "completed" })
      const request = {
        ...input,
        trigger: { kind: "traffic" },
        traffic: {
          window: { start: at(-10_000), end: at(-2_000) },
          populationSource: { id: "outbox", kind: "outbox" },
          population: [{ handle, eligibleAt: at(-6_000) }],
          sampling: "complete",
          join: "case-handle",
          maturityDelayMs: 0,
          supportExpiresAt: null,
        },
      }
      const repair = await read(request)
      expect(Exit.isSuccess(repair) && repair.value).toMatchObject({
        decision: "repair",
        opensInstrumentation: false,
        repair: { count: 1, write: "repair-branch" },
      })
      expect(await read(request)).toEqual(repair)
      const waiting = await read({
        ...request,
        traffic: { ...request.traffic, maturityDelayMs: 60_000 },
      })
      expect(Exit.isSuccess(waiting) && waiting.value).toMatchObject({
        decision: "wait",
        repair: null,
      })
      for (const invalid of [
        { fixtureReadback: "verified" },
        { live: { mature: true } },
      ]) {
        expect(Exit.isFailure(await read({ ...request, ...invalid }))).toBe(
          true,
        )
      }
      expect(Exit.isFailure(await read(request, foreignReadKey))).toBe(true)
      await connection.db
        .delete(projectApiKeys)
        .where(eq(projectApiKeys.keyHash, hashApiKey(readKey)))
      expect(Exit.isFailure(await read(request))).toBe(true)
    })

    it("rejects unsigned webhook delivery requests at the HTTP boundary", async () => {
      const response = await githubWebhook(
        new Request("http://localhost/v1/installations/github", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ deliveryId: "unsigned-1" }),
        }),
      )
      expect([401, 503]).toContain(response.status)
    })
  },
)

describe.skipIf(!process.env.TEST_DATABASE_URL)(
  "repository installation bootstrap preparation",
  () => {
    let connection: ReturnType<typeof createDatabase>
    const permissions = {
      contents: "write" as const,
      pullRequests: "write" as const,
      metadata: "read" as const,
    }
    const caller = (cookie?: string) =>
      appRouter.createCaller({
        request: new Request("http://localhost:3001/api/trpc", {
          headers: {
            origin: "http://localhost:3001",
            ...(cookie ? { cookie } : {}),
          },
        }),
      })

    beforeAll(() => {
      vi.stubEnv("DATABASE_URL", process.env.TEST_DATABASE_URL!)
      connection = createDatabase(process.env.TEST_DATABASE_URL!)
    })

    afterAll(async () => {
      await connection.close()
      vi.unstubAllEnvs()
    })

    const recoveryFixture = async (
      options: Omit<
        Parameters<typeof createLocalGitHubAdapter>[0],
        "webhookSecret" | "authorizedRepositories"
      > = {},
    ) => {
      const auth = await Effect.runPromise(getAuth())
      const context = await auth.$context
      const owner = await context.internalAdapter.createUser(
        {
          email: `bootstrap-recovery-${randomUUID()}@example.test`,
          name: "Bootstrap recovery",
          emailVerified: true,
        },
        { method: "email-password" },
      )
      const owned = await Effect.runPromise(
        createOwnedProject(owner.id, {
          workspace: "Bootstrap recovery",
          project: "Bootstrap recovery",
        }).pipe(Effect.provideService(Database, connection.db)),
      )
      const host = createLocalGitHubAdapter({
        webhookSecret: "synthetic-bootstrap-secret",
        authorizedRepositories: new Map([
          ["42", new Set(["example/bookings"])],
        ]),
        repositoryFiles: new Map([
          [
            "example/bookings",
            new Map([["AGENTS.md", "# Owner policy\nKeep this guidance.\n"]]),
          ],
        ]),
        ...options,
      })
      const input = {
        projectId: owned.projectId,
        host: "github",
        runtime: "node",
        repository: "example/bookings",
        service: "worker",
        environment: "staging",
        externalInstallationId: "42",
        policy: {
          allowedNamespaces: [{ kind: "change", namespace: "booking" }],
          retentionDays: 30,
          maxEventBytes: 16384,
          maxOverheadMs: 10,
          maxEventsPerMinute: 600,
          allowRawPayloads: false,
        },
      }
      const connected = await runApiWithHost(
        RepositoryInstallations.use((service) =>
          service.connect(owner.id, input),
        ),
        host.layer,
      )
      if (Exit.isFailure(connected)) {
        throw new Error("Recovery fixture connection failed")
      }
      const id = connected.value.installation.id
      const prepare = () =>
        runApiWithHost(
          RepositoryInstallations.use((service) =>
            service.prepareBootstrapPr(owner.id, {
              projectId: owned.projectId,
              installationId: id,
              apiOrigin: "https://api.flowmark.test",
              permissions,
            }),
          ),
          host.layer,
        )
      const stored = async () =>
        (
          await connection.db
            .select()
            .from(repositoryInstallations)
            .where(eq(repositoryInstallations.id, id))
        )[0]
      return { owner, owned, host, input, id, prepare, stored }
    }

    it("reconciles a provider PR after an actual final persistence failure", async () => {
      const fixture = await recoveryFixture()
      const name = sql.identifier(
        `reject_bootstrap_${randomUUID().replaceAll("-", "")}`,
      )
      await connection.db.execute(
        sql`CREATE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic bootstrap recording failure'; END; $$`,
      )
      let installed = false
      try {
        await connection.db.execute(
          sql`CREATE TRIGGER ${name} BEFORE UPDATE ON repository_installations FOR EACH ROW WHEN (OLD.id = ${sql.raw(`'${fixture.id}'::uuid`)} AND NEW.pr_url IS NOT NULL) EXECUTE FUNCTION ${name}()`,
        )
        installed = true
        expect(Exit.isFailure(await fixture.prepare())).toBe(true)
        expect(fixture.host.listPullRequests()).toHaveLength(1)
        expect((await fixture.stored()).prUrl).toBeNull()
      } finally {
        if (installed) {
          await connection.db.execute(
            sql`DROP TRIGGER ${name} ON repository_installations`,
          )
        }
        await connection.db.execute(sql`DROP FUNCTION ${name}()`)
      }
      const provider = fixture.host.listPullRequests()[0]
      const retried = await fixture.prepare()
      expect(Exit.isSuccess(retried) && retried.value.status).toBe("opened")
      expect((await fixture.stored()).prUrl).toBe(provider.url)
      expect(fixture.host.listPullRequests()).toHaveLength(1)
      expect(fixture.host.listPullRequests()[0].headSha).toBe(provider.headSha)
      expect(fixture.host.listPullRequests()[0].updateCount).toBe(1)
      expect(fixture.host.listBranches()).toHaveLength(1)
      expect(
        fixture.host
          .readFile(
            "example/bookings",
            "flowmark/connect-worker-staging",
            "AGENTS.md",
          )
          ?.startsWith("# Owner policy\nKeep this guidance.\n"),
      ).toBe(true)
    })

    it.each(["revoke", "reconnect"] as const)(
      "rejects a paused provider write after persisted %s",
      async (action) => {
        const entered = Deferred.makeUnsafe<void>()
        const resume = Deferred.makeUnsafe<void>()
        const fixture = await recoveryFixture({
          beforeInstructionWrite: Deferred.succeed(entered, undefined).pipe(
            Effect.andThen(Deferred.await(resume)),
          ),
        })
        const initial = await fixture.stored()
        const pending = fixture.prepare()
        await Effect.runPromise(Deferred.await(entered))
        const mutation = await runApiWithHost(
          RepositoryInstallations.use((service) =>
            action === "revoke"
              ? service
                  .revoke(fixture.owner.id, {
                    projectId: fixture.owned.projectId,
                    installationId: fixture.id,
                  })
                  .pipe(Effect.asVoid)
              : service
                  .connect(fixture.owner.id, fixture.input)
                  .pipe(Effect.asVoid),
          ),
          fixture.host.layer,
        )
        expect(Exit.isSuccess(mutation)).toBe(true)
        await Effect.runPromise(Deferred.succeed(resume, undefined))
        expect(Exit.isFailure(await pending)).toBe(true)
        const current = await fixture.stored()
        expect(current.prUrl).toBeNull()
        expect(fixture.host.listPullRequests()).toEqual([])
        expect(
          fixture.host.readFile(
            "example/bookings",
            "flowmark/connect-worker-staging",
            "AGENTS.md",
          ),
        ).toBe("# Owner policy\nKeep this guidance.\n")
        if (action === "reconnect") {
          expect(current.generation).not.toBe(initial.generation)
        } else {
          expect(current.status).toBe("revoked")
        }
      },
    )

    it.each(["first", "second"])(
      "returns files for the %s owner despite configured GitHub credentials",
      async (label) => {
        const auth = await Effect.runPromise(getAuth())
        const context = await auth.$context
        const user = await context.internalAdapter.createUser(
          {
            email: `${label}-${randomUUID()}@example.test`,
            name: label,
            emailVerified: true,
          },
          { method: "email-password" },
        )
        const owned = await Effect.runPromise(
          createOwnedProject(user.id, {
            workspace: label,
            project: "Bootstrap authority",
          }).pipe(Effect.provideService(Database, connection.db)),
        )
        const host = repositoryHostAdapterLayer({
          FLOWMARK_GITHUB_APP_ID: "42",
          FLOWMARK_GITHUB_APP_PRIVATE_KEY: "synthetic-key",
          FLOWMARK_GITHUB_WEBHOOK_SECRET: "synthetic-webhook-secret",
        })
        const connected = await runApiWithHost(
          Effect.flatMap(RepositoryInstallations, (service) =>
            service.connect(user.id, {
              projectId: owned.projectId,
              host: "github",
              runtime: "node",
              repository: "example/bookings",
              service: "worker",
              environment: "staging",
              externalInstallationId: "42",
              policy: {
                allowedNamespaces: [{ kind: "change", namespace: "booking" }],
                retentionDays: 30,
                maxEventBytes: 16384,
                maxOverheadMs: 10,
                maxEventsPerMinute: 600,
                allowRawPayloads: false,
              },
            }),
          ),
          host,
        )
        expect(Exit.isSuccess(connected)).toBe(true)
        if (Exit.isFailure(connected)) {
          throw new Error("Fixture connect failed")
        }
        const fetch = vi.spyOn(globalThis, "fetch")
        try {
          const result = await runApiWithHost(
            Effect.flatMap(RepositoryInstallations, (service) =>
              service.prepareBootstrapPr(user.id, {
                projectId: owned.projectId,
                installationId: connected.value.installation.id,
                apiOrigin: "https://api.flowmark.test",
                permissions,
              }),
            ),
            host,
          )
          expect(Exit.isSuccess(result)).toBe(true)
          if (Exit.isFailure(result)) {
            throw new Error("Fixture preparation failed")
          }
          expect(result.value.status).toBe("pr-not-opened")
          expect(result.value.installation.bootstrapPr).toBeNull()
          expect(result.value.plan.files.length).toBeGreaterThan(0)
          const [stored] = await connection.db
            .select()
            .from(repositoryInstallations)
            .where(
              eq(repositoryInstallations.id, connected.value.installation.id),
            )
          expect(stored?.prUrl).toBeNull()
          expect(
            result.value.plan.files.some((file) => file.path === "AGENTS.md"),
          ).toBe(false)
          expect(result.value.plan.agentEntry.operation).toBe(
            "merge-marked-section",
          )
          const prepare = Effect.flatMap(RepositoryInstallations, (service) =>
            service.prepareBootstrapPr(user.id, {
              projectId: owned.projectId,
              installationId: connected.value.installation.id,
              apiOrigin: "https://api.flowmark.test",
              permissions,
            }),
          )
          const failedRead = createLocalGitHubAdapter({
            webhookSecret: "fixture-secret",
            failInstructionRead: true,
          })
          expect(
            Exit.isFailure(await runApiWithHost(prepare, failedRead.layer)),
          ).toBe(true)
          const [afterFailure] = await connection.db
            .select()
            .from(repositoryInstallations)
            .where(
              eq(repositoryInstallations.id, connected.value.installation.id),
            )
          expect(afterFailure.prUrl).toBeNull()
          const original =
            "# Owner policy\r\nPreserve this repository guidance.  \r\n"
          const local = createLocalGitHubAdapter({
            webhookSecret: "fixture-secret",
            authorizedRepositories: new Map([
              ["42", new Set(["example/bookings"])],
            ]),
            repositoryFiles: new Map([
              ["example/bookings", new Map([["AGENTS.md", original]])],
            ]),
          })
          const opened = await runApiWithHost(prepare, local.layer)
          expect(Exit.isSuccess(opened) && opened.value.status).toBe("opened")
          expect(
            local
              .listPullRequests()[0]
              .files.find((file) => file.path === "AGENTS.md")
              ?.content.startsWith(original),
          ).toBe(true)
          expect(
            Exit.isSuccess(await runApiWithHost(prepare, local.layer)),
          ).toBe(true)
          expect(local.listPullRequests()[0].updateCount).toBe(1)
          const [confirmed] = await connection.db
            .select()
            .from(repositoryInstallations)
            .where(
              eq(repositoryInstallations.id, connected.value.installation.id),
            )
          expect(confirmed.prUrl).toBe(local.listPullRequests()[0].url)
          expect(fetch).not.toHaveBeenCalled()
        } finally {
          fetch.mockRestore()
        }
      },
    )

    it("returns the file plan and stores no pull request when the host is unconfigured", async () => {
      const auth = await Effect.runPromise(getAuth())
      const context = await auth.$context
      const email = `install-${randomUUID()}@example.test`
      const password = `${randomUUID()}${randomUUID()}`
      const created = await context.internalAdapter.createUser(
        {
          email,
          name: "Install owner",
          emailVerified: true,
        },
        { method: "email-password" },
      )
      const hash = await context.password.hash(password)
      await context.internalAdapter.linkAccount({
        userId: created.id,
        providerId: "credential",
        accountId: created.id,
        password: hash,
      })
      const signedIn = await auth.handler(
        new Request("http://localhost:3001/api/auth/sign-in/email", {
          method: "POST",
          headers: {
            origin: "http://localhost:3001",
            "content-type": "application/json",
          },
          body: JSON.stringify({ email, password }),
        }),
      )
      expect(signedIn.status).toBe(200)
      const cookie = signedIn.headers
        .getSetCookie()
        .map((value) => value.split(";")[0])
        .join("; ")
      const owned = await Effect.runPromise(
        createOwnedProject(created.id, {
          workspace: "Installation bootstrap",
          project: "Booking service",
        }).pipe(Effect.provideService(Database, connection.db)),
      )
      const api = caller(cookie)
      const connected = await api.repositoryInstallation.connect({
        projectId: owned.projectId,
        host: "github",
        runtime: "node",
        repository: "example/bookings",
        service: "worker",
        environment: "staging",
        externalInstallationId: "gh-local-1",
        policy: {
          allowedNamespaces: [
            { kind: "entity", namespace: "booking" },
            { kind: "change", namespace: "reschedule" },
          ],
          retentionDays: 30,
          maxEventBytes: 16_384,
          maxOverheadMs: 10,
          maxEventsPerMinute: 600,
          allowRawPayloads: false,
        },
      })
      expect(connected.deploymentToken.startsWith("fmd_")).toBe(true)
      const prepared = await api.repositoryInstallation.prepareBootstrapPr({
        projectId: owned.projectId,
        installationId: connected.installation.id,
        apiOrigin: "https://api.flowmark.test",
        permissions,
      })
      expect(prepared.status).toBe("pr-not-opened")
      if (prepared.status !== "pr-not-opened") {
        return
      }
      expect(prepared.installation.bootstrapPr).toBeNull()
      expect(prepared.plan.body).toContain(
        "plan-only output does not create files",
      )
      expect(prepared.plan.body).toContain(
        "provision each credential separately",
      )
      expect(prepared.plan.files.length).toBeGreaterThan(0)
      expect(
        prepared.plan.files
          .map((file) => file.content)
          .join("\n")
          .includes(connected.deploymentToken),
      ).toBe(false)

      const selection = {
        projectId: owned.projectId,
        question: "booking.confirmation",
      }
      expect(
        await api.repositoryInstallation.coverage(selection),
      ).toMatchObject({
        installations: [
          {
            coldStartStatus: "pending-deployment-receipt",
            bootstrapPr: null,
            assessments: [],
          },
        ],
      })
      await expect(
        caller().repositoryInstallation.coverage(selection),
      ).rejects.toMatchObject({ code: "UNAUTHORIZED" })
      await expect(
        api.repositoryInstallation.coverage({
          ...selection,
          projectId: randomUUID(),
        }),
      ).rejects.toThrow()
      const release = `sha256:${"a".repeat(64)}`
      const deployed = await deployment(
        new Request("http://localhost/v1/deployments", {
          method: "POST",
          headers: {
            authorization: `Bearer ${connected.deploymentToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            bindingId: connected.installation.bindingId,
            deploymentId: "coverage-fixture",
            manifest: {
              version: 1,
              repository: "example/bookings",
              revision: "b".repeat(40),
              artifactDigest: release,
              probes: [
                {
                  probeId: "confirmation",
                  behaviorId: "booking.confirmation",
                  behaviorRevision: "1",
                  location: {
                    kind: "source",
                    path: "src/bookings.ts",
                    symbol: "confirm",
                  },
                },
              ],
            },
          }),
        }),
      )
      expect(deployed.status).toBe(200)
      const start = new Date(Date.now() - 86_400_000).toISOString()
      const end = new Date().toISOString()
      const assessment = {
        questionId: selection.question,
        questionRevision: 1,
        release,
        environment: "staging",
        behaviorRevision: "1",
        provenance: "fixture" as const,
        populationSource: { id: "coverage-outbox", kind: "outbox" as const },
        window: { start, end },
        maturityDelayMs: 0,
        observedAt: end,
        supportExpiresAt: null,
        sampling: "complete" as const,
        join: "case-handle" as const,
        drilldownLimit: 1,
        permittedHandles: ["coverage-private-canary"],
        population: [{ handle: "coverage-private-canary", eligibleAt: start }],
      }
      const record = {
        projectId: selection.projectId,
        installationId: connected.installation.id,
        deploymentId: "coverage-fixture",
        assessment,
      }
      await expect(
        caller().repositoryInstallation.recordCoverage(record),
      ).rejects.toMatchObject({ code: "UNAUTHORIZED" })
      await expect(
        api.repositoryInstallation.recordCoverage({
          ...record,
          deploymentId: "other-receipt",
        }),
      ).rejects.toThrow()
      await expect(
        api.repositoryInstallation.recordCoverage(record),
      ).resolves.toEqual({ status: "recorded" })
      const coverage = await api.repositoryInstallation.coverage(selection)
      expect(coverage).toMatchObject({
        installations: [
          {
            assessments: [
              {
                questionId: selection.question,
                status: "unsupported",
                limitation: "unsupported-join",
              },
            ],
          },
        ],
      })
      expect(JSON.stringify(coverage)).not.toContain("coverage-private-canary")
      expect(JSON.stringify(coverage)).not.toContain("coverage-outbox")
      expect(
        await api.repositoryInstallation.coverage({
          ...selection,
          question: "absent",
        }),
      ).toMatchObject({ installations: [{ assessments: [] }] })
      await connection.db
        .update(repositoryInstallations)
        .set({
          prBranch: "flowmark/connect-worker-staging",
          prNumber: 17,
          prUrl: "https://github.com/example/bookings/pull/17",
          prHeadSha: "c".repeat(40),
        })
        .where(eq(repositoryInstallations.id, connected.installation.id))
      expect(
        await api.repositoryInstallation.coverage(selection),
      ).toMatchObject({
        installations: [
          {
            bootstrapPr: {
              url: "https://github.com/example/bookings/pull/17",
              number: 17,
            },
          },
        ],
      })

      await expect(
        caller().repositoryInstallation.prepareBootstrapPr({
          projectId: owned.projectId,
          installationId: connected.installation.id,
          apiOrigin: "https://api.flowmark.test",
          permissions,
        }),
      ).rejects.toMatchObject({ code: "UNAUTHORIZED" })

      await api.repositoryInstallation.revoke({
        projectId: owned.projectId,
        installationId: connected.installation.id,
      })
      expect(
        await api.repositoryInstallation.coverage(selection),
      ).toMatchObject({
        installations: [
          { status: "revoked", bootstrapPr: null, assessments: [] },
        ],
      })
      await expect(
        api.repositoryInstallation.recordCoverage(record),
      ).rejects.toThrow()
      await expect(
        api.repositoryInstallation.prepareBootstrapPr({
          projectId: owned.projectId,
          installationId: connected.installation.id,
          apiOrigin: "https://api.flowmark.test",
          permissions,
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" })
    })
  },
)
