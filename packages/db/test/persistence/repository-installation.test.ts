import { readFileSync } from "node:fs"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { test } from "node:test"
import { eq, sql } from "drizzle-orm"
import { Deferred, Effect } from "effect"
import { createDatabase } from "../../src/client.js"
import { Database } from "../../src/persistence/database.js"
import { DeploymentStore } from "../../src/persistence/runtime-deployment/deployment-store.js"
import { RepositoryInstallationStore } from "../../src/persistence/repository-installations/repository-installation-store.js"
import {
  deploymentBindings,
  repositoryInstallations,
  agentAccessGrantProjects,
  oauthClient,
  oauthRefreshToken,
  projectMembers,
  projects,
  user,
  workspaces,
} from "../../src/schema/index.js"

const url = process.env.TEST_DATABASE_URL

const policy = {
  allowedNamespaces: [
    { kind: "entity" as const, namespace: "booking" },
    { kind: "change" as const, namespace: "reschedule" },
  ],
  retentionDays: 30,
  maxEventBytes: 16_384,
  maxOverheadMs: 10,
  maxEventsPerMinute: 600,
  allowRawPayloads: false as const,
}

test(
  "repository installations deduplicate deliveries, reject stale and foreign events, and isolate revocation",
  { skip: !url },
  async () => {
    const client = createDatabase(url!)
    const { db } = client
    const workspaceId = randomUUID()
    const projectId = randomUUID()
    const owner = randomUUID()
    const foreignOwner = randomUUID()
    const clientId = `cursor-${randomUUID()}`
    const installGrantCode = `install-code-${randomUUID()}`
    const independentGrantCode = `independent-code-${randomUUID()}`

    try {
      await db.insert(user).values([
        { id: owner, name: "Owner", email: `${owner}@example.test` },
        {
          id: foreignOwner,
          name: "Foreign",
          email: `${foreignOwner}@example.test`,
        },
      ])
      await db
        .insert(workspaces)
        .values({ id: workspaceId, name: "Install workspace" })
      await db
        .insert(projects)
        .values({ id: projectId, workspaceId, name: "Install project" })
      await db
        .insert(projectMembers)
        .values({ projectId, userId: owner, role: "owner" })
      await db.insert(oauthClient).values({
        id: randomUUID(),
        clientId,
        name: "Test MCP client",
        redirectUris: ["http://127.0.0.1:4321/callback"],
        public: true,
        userId: owner,
      })
      await db.insert(oauthRefreshToken).values([
        {
          id: randomUUID(),
          token: `tok-${randomUUID()}`,
          clientId,
          userId: owner,
          authorizationCodeId: installGrantCode,
          scopes: ["mcp:read"],
          expiresAt: new Date(Date.now() + 86_400_000),
          createdAt: new Date(),
        },
        {
          id: randomUUID(),
          token: `tok-${randomUUID()}`,
          clientId,
          userId: owner,
          authorizationCodeId: independentGrantCode,
          scopes: ["mcp:read"],
          expiresAt: new Date(Date.now() + 86_400_000),
          createdAt: new Date(),
        },
      ])
      await db.insert(agentAccessGrantProjects).values([
        { authorizationCodeId: installGrantCode, projectId },
        { authorizationCodeId: independentGrantCode, projectId },
      ])

      const deployments = await Effect.runPromise(
        DeploymentStore.make.pipe(Effect.provideService(Database, db)),
      )
      const installations = await Effect.runPromise(
        RepositoryInstallationStore.make.pipe(
          Effect.provideService(Database, db),
        ),
      )

      const binding = await Effect.runPromise(
        deployments.rotateBinding(
          owner,
          {
            projectId,
            repository: "example/bookings",
            service: "worker",
            environment: "production",
          },
          "secret-hash",
        ),
      )

      const created = await Effect.runPromise(
        installations.upsert(owner, {
          projectId,
          bindingId: binding.id,
          host: "github",
          runtime: "node",
          repository: "example/bookings",
          service: "worker",
          environment: "production",
          externalInstallationId: "gh-inst-1",
          policy,
          delegatedGrantFamily: {
            authorizationCodeId: installGrantCode,
            clientId,
          },
        }),
      )
      assert.equal(created.status, "pending-verification")
      assert.equal(created.coldStartStatus, "pending-deployment-receipt")

      await assert.rejects(
        Effect.runPromise(installations.list(foreignOwner, projectId)),
      )

      const accepted = await Effect.runPromise(
        installations.recordDelivery({
          host: "github",
          externalInstallationId: "gh-inst-1",
          repository: "example/bookings",
          deliveryId: "delivery-1",
          action: "created",
          sentAt: new Date("2026-11-23T10:00:00.000Z"),
          revoke: false,
        }),
      )
      assert.equal(accepted.status, "accepted")

      const duplicate = await Effect.runPromise(
        installations.recordDelivery({
          host: "github",
          externalInstallationId: "gh-inst-1",
          repository: "example/bookings",
          deliveryId: "delivery-1",
          action: "created",
          sentAt: new Date("2026-11-23T10:00:00.000Z"),
          revoke: false,
        }),
      )
      assert.equal(duplicate.status, "duplicate")

      const stale = await Effect.runPromise(
        installations.recordDelivery({
          host: "github",
          externalInstallationId: "gh-inst-1",
          repository: "example/bookings",
          deliveryId: "delivery-stale",
          action: "updated",
          sentAt: new Date("2026-11-23T09:59:00.000Z"),
          revoke: false,
        }),
      )
      assert.equal(stale.status, "stale")

      const foreignRepo = await Effect.runPromise(
        installations.recordDelivery({
          host: "github",
          externalInstallationId: "gh-inst-1",
          repository: "foreign/other",
          deliveryId: "delivery-foreign",
          action: "created",
          sentAt: new Date("2026-11-23T10:01:00.000Z"),
          revoke: false,
        }),
      )
      assert.equal(foreignRepo.status, "foreign-repository")

      const uninstalled = await Effect.runPromise(
        installations.recordDelivery({
          host: "github",
          externalInstallationId: "gh-inst-1",
          repository: "example/bookings",
          deliveryId: "delivery-uninstall",
          action: "deleted",
          sentAt: new Date("2026-11-23T10:02:00.000Z"),
          revoke: true,
        }),
      )
      assert.equal(uninstalled.status, "revoked-now")

      const afterRevoke = await Effect.runPromise(
        installations.recordDelivery({
          host: "github",
          externalInstallationId: "gh-inst-1",
          repository: "example/bookings",
          deliveryId: "delivery-after-revoke",
          action: "updated",
          sentAt: new Date("2026-11-23T10:03:00.000Z"),
          revoke: false,
        }),
      )
      assert.equal(afterRevoke.status, "revoked")

      const remainingGrants = await db
        .select()
        .from(agentAccessGrantProjects)
        .where(eq(agentAccessGrantProjects.projectId, projectId))
      assert.deepEqual(
        remainingGrants.map((row) => row.authorizationCodeId),
        [independentGrantCode],
      )
    } finally {
      await client.close()
    }
  },
)

test(
  "installation generations fence stale writes and reconnect atomically rotates only linked authority",
  { skip: !url },
  async () => {
    const client = createDatabase(url!)
    const { db } = client
    const owner = randomUUID()
    const projectId = randomUUID()
    const workspaceId = randomUUID()
    const clientId = `lifecycle-${randomUUID()}`
    const linked = `linked-${randomUUID()}`
    const independent = `independent-${randomUUID()}`
    try {
      await db.insert(user).values({
        id: owner,
        name: "Lifecycle owner",
        email: `${owner}@example.test`,
      })
      await db.insert(workspaces).values({ id: workspaceId, name: "Lifecycle" })
      await db
        .insert(projects)
        .values({ id: projectId, workspaceId, name: "Lifecycle" })
      await db
        .insert(projectMembers)
        .values({ projectId, userId: owner, role: "owner" })
      await db.insert(oauthClient).values({
        id: randomUUID(),
        clientId,
        name: "Lifecycle client",
        redirectUris: ["http://127.0.0.1/callback"],
        public: true,
        userId: owner,
      })
      await db.insert(oauthRefreshToken).values(
        [linked, independent].map((code) => ({
          id: randomUUID(),
          token: randomUUID(),
          userId: owner,
          clientId,
          authorizationCodeId: code,
          scopes: ["flowmark:read"],
          expiresAt: new Date(Date.now() + 86400000),
          createdAt: new Date(),
        })),
      )
      await db.insert(agentAccessGrantProjects).values(
        [linked, independent].map((authorizationCodeId) => ({
          authorizationCodeId,
          projectId,
        })),
      )
      const store = await Effect.runPromise(
        RepositoryInstallationStore.make.pipe(
          Effect.provideService(Database, db),
        ),
      )
      const input = {
        projectId,
        host: "github" as const,
        runtime: "node" as const,
        repository: "example/lifecycle",
        service: "worker",
        environment: "fixture",
        externalInstallationId: "lifecycle-provider",
        policy,
      }
      const initial = await Effect.runPromise(
        store.upsert(owner, {
          ...input,
          deploymentSecretHash: "initial-hash",
          delegatedGrantFamily: { authorizationCodeId: linked, clientId },
        }),
      )
      const verification = {
        projectId,
        installationId: initial.id,
        generation: initial.generation,
        runId: randomUUID(),
        coldStartStatus: "pending-eligible-traffic" as const,
      }
      await Effect.runPromise(store.recordVerification(verification))
      await Effect.runPromise(
        store.recordPr({
          userId: owner,
          projectId,
          installationId: initial.id,
          generation: initial.generation,
          branch: "synthetic",
          number: 1,
          url: "https://github.com/example/lifecycle/pull/1",
          headSha: "a".repeat(40),
        }),
      )
      const assessment = {
        projectId,
        installationId: initial.id,
        questionId: "lifecycle.question",
        summary: {
          status: "observed" as const,
          limitation: "none" as const,
          questionRevision: 1,
          release: `sha256:${"a".repeat(64)}`,
          window: {
            start: "2026-11-01T00:00:00Z",
            end: "2026-11-02T00:00:00Z",
          },
        },
        assessedAt: new Date(),
        supportExpiresAt: null,
      }
      await Effect.runPromise(
        store.recordCoverage(assessment, initial.bindingId, initial.generation),
      )

      // Fail after rotation and grant revocation but before the installation insert commits.
      await assert.rejects(
        Effect.runPromise(
          store.upsert(owner, {
            ...input,
            runtime: null as never,
            deploymentSecretHash: "failed-hash",
          }),
        ),
      )
      const [afterFailure] = await db
        .select()
        .from(deploymentBindings)
        .where(eq(deploymentBindings.id, initial.bindingId))
      assert.equal(afterFailure.secretHash, "initial-hash")
      assert.equal(
        (await Effect.runPromise(store.get(owner, projectId, initial.id)))
          ?.generation,
        initial.generation,
      )
      assert.deepEqual(
        (
          await db
            .select()
            .from(agentAccessGrantProjects)
            .where(eq(agentAccessGrantProjects.projectId, projectId))
        )
          .map((row) => row.authorizationCodeId)
          .sort(),
        [linked, independent].sort(),
      )

      const entered = Deferred.makeUnsafe<void>()
      const resume = Deferred.makeUnsafe<void>()
      const staleVerification = Effect.runPromise(
        Effect.gen(function* () {
          const snapshot = yield* store.get(owner, projectId, initial.id)
          assert.ok(snapshot)
          yield* Deferred.succeed(entered, undefined)
          yield* Deferred.await(resume)
          return yield* store.recordVerification({
            ...verification,
            generation: snapshot.generation,
          })
        }),
      )
      await Effect.runPromise(Deferred.await(entered))
      const reconnected = await Effect.runPromise(
        store.upsert(owner, {
          ...input,
          deploymentSecretHash: "reconnected-hash",
        }),
      )
      await Effect.runPromise(Deferred.succeed(resume, undefined))
      assert.equal(await staleVerification, null)
      assert.equal(reconnected.id, initial.id)
      assert.notEqual(reconnected.generation, initial.generation)
      assert.equal(reconnected.verifiedAt, null)
      assert.equal(reconnected.prUrl, null)
      assert.equal(reconnected.coldStartStatus, "pending-deployment-receipt")
      assert.equal(
        (await Effect.runPromise(store.listCoverage(projectId, undefined))).rows
          .length,
        0,
      )
      assert.equal(
        await Effect.runPromise(
          store.recordCoverage(
            assessment,
            initial.bindingId,
            initial.generation,
          ),
        ),
        "installation-unavailable",
      )
      assert.equal(
        await Effect.runPromise(
          store.recordPr({
            userId: owner,
            projectId,
            installationId: initial.id,
            generation: initial.generation,
            branch: "stale",
            number: 2,
            url: "https://github.com/example/lifecycle/pull/2",
            headSha: "b".repeat(40),
          }),
        ),
        null,
      )
      assert.deepEqual(
        (
          await db
            .select()
            .from(agentAccessGrantProjects)
            .where(eq(agentAccessGrantProjects.projectId, projectId))
        ).map((row) => row.authorizationCodeId),
        [independent],
      )
      const tokens = await db
        .select()
        .from(oauthRefreshToken)
        .where(eq(oauthRefreshToken.clientId, clientId))
      assert.ok(
        tokens.find((row) => row.authorizationCodeId === linked)?.revoked,
      )
      assert.equal(
        tokens.find((row) => row.authorizationCodeId === independent)?.revoked,
        null,
      )

      const rotations = await Promise.all(
        ["rotation-one", "rotation-two"].map((deploymentSecretHash) =>
          Effect.runPromise(
            store.upsert(owner, { ...input, deploymentSecretHash }),
          ),
        ),
      )
      const current = await Effect.runPromise(
        store.get(owner, projectId, initial.id),
      )
      assert.ok(current)
      const winner = rotations.findIndex(
        (row) => row.generation === current.generation,
      )
      assert.ok(winner >= 0)
      const [binding] = await db
        .select()
        .from(deploymentBindings)
        .where(eq(deploymentBindings.id, initial.bindingId))
      assert.equal(binding.secretHash, ["rotation-one", "rotation-two"][winner])
      const loser = rotations.find(
        (row) => row.generation !== current.generation,
      )!
      assert.equal(
        await Effect.runPromise(
          store.recordVerification({
            ...verification,
            generation: loser.generation,
          }),
        ),
        null,
      )
      assert.equal(
        (
          await Effect.runPromise(
            store.recordVerification({
              ...verification,
              generation: current.generation,
            }),
          )
        )?.status,
        "active",
      )

      // The final owner fence is enforced inside the recording transaction.
      const nonOwner = randomUUID()
      await db.insert(user).values({
        id: nonOwner,
        name: "Non-owner",
        email: `${nonOwner}@example.test`,
      })
      await assert.rejects(
        Effect.runPromise(
          store.recordPr({
            userId: nonOwner,
            projectId,
            installationId: current.id,
            generation: current.generation,
            branch: "unauthorized",
            number: 9,
            url: "https://github.com/example/lifecycle/pull/9",
            headSha: "c".repeat(40),
          }),
        ),
      )
      const [unchanged] = await db
        .select()
        .from(repositoryInstallations)
        .where(eq(repositoryInstallations.id, current.id))
      assert.notEqual(
        unchanged.prUrl,
        "https://github.com/example/lifecycle/pull/9",
      )

      const beforeRevoke = await Effect.runPromise(
        store.get(owner, projectId, initial.id),
      )
      assert.ok(beforeRevoke)
      await Effect.runPromise(store.revoke(owner, projectId, initial.id))
      await Effect.runPromise(store.revoke(owner, projectId, initial.id))
      assert.equal(
        await Effect.runPromise(
          store.recordVerification({
            ...verification,
            generation: beforeRevoke.generation,
          }),
        ),
        null,
      )
      assert.equal(
        (await Effect.runPromise(store.get(owner, projectId, initial.id)))
          ?.status,
        "revoked",
      )
    } finally {
      await client.close()
    }
  },
)

test(
  "installation generation migration preserves populated rows and assigns distinct generations",
  { skip: !url },
  async () => {
    const client = createDatabase(url!)
    try {
      await client.db.transaction(async (tx) => {
        await tx.execute(
          sql`CREATE TEMP TABLE repository_installations (id uuid PRIMARY KEY, label text NOT NULL) ON COMMIT DROP`,
        )
        const first = randomUUID()
        const second = randomUUID()
        await tx.execute(
          sql`INSERT INTO repository_installations(id, label) VALUES (${first}, 'first'), (${second}, 'second')`,
        )
        const migration = readFileSync(
          new URL(
            "../../migrations/0043_installation-generation.sql",
            import.meta.url,
          ),
          "utf8",
        )
        await tx.execute(sql.raw(migration))
        const rows = await tx.execute<{
          id: string
          label: string
          generation: string
        }>(
          sql`SELECT id, label, generation::text FROM repository_installations ORDER BY label`,
        )
        assert.deepEqual(
          rows.map(({ id, label }) => ({ id, label })),
          [
            { id: first, label: "first" },
            { id: second, label: "second" },
          ],
        )
        assert.match(rows[0].generation, /^[a-f0-9-]{36}$/)
        assert.notEqual(rows[0].generation, rows[1].generation)
      })
    } finally {
      await client.close()
    }
  },
)
