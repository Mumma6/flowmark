import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { and, eq, sql } from "drizzle-orm"
import { Effect } from "effect"
import { createDatabase } from "../../src/client.js"
import { Database } from "../../src/persistence/database.js"
import { RepositoryInstallationStore } from "../../src/persistence/repository-installations/repository-installation-store.js"
import { recordInstallationDeliveryForTarget } from "../../src/persistence/repository-installations/writes/record-installation-delivery-for-target.js"
import {
  agentAccessGrantProjects,
  deploymentBindings,
  oauthClient,
  oauthRefreshToken,
  projectMembers,
  projects,
  repositoryInstallationDeliveries,
  repositoryInstallations,
  user,
  workspaces,
} from "../../src/schema/index.js"

const url = process.env.TEST_DATABASE_URL
const policy = {
  allowedNamespaces: [{ kind: "entity" as const, namespace: "booking" }],
  retentionDays: 30,
  maxEventBytes: 16384,
  maxOverheadMs: 10,
  maxEventsPerMinute: 600,
  allowRawPayloads: false as const,
}

test(
  "native lifecycle deliveries fan out, deduplicate races and retain independent authority",
  { skip: !url },
  async () => {
    const client = createDatabase(url!)
    const { db } = client
    try {
      const owner = randomUUID()
      const workspaceId = randomUUID()
      const projectIds = [randomUUID(), randomUUID(), randomUUID()]
      const oauthClientId = randomUUID()
      const linked = [randomUUID(), randomUUID()]
      const independent = randomUUID()
      await db.insert(user).values({
        id: owner,
        name: "Native lifecycle owner",
        email: `${owner}@example.test`,
      })
      await db
        .insert(workspaces)
        .values({ id: workspaceId, name: "Native lifecycle" })
      await db.insert(projects).values(
        projectIds.map((id) => ({
          id,
          workspaceId,
          name: "Native lifecycle",
        })),
      )
      await db.insert(projectMembers).values(
        projectIds.map((projectId) => ({
          projectId,
          userId: owner,
          role: "owner" as const,
        })),
      )
      await db.insert(oauthClient).values({
        id: randomUUID(),
        clientId: oauthClientId,
        name: "Native lifecycle",
        redirectUris: ["http://127.0.0.1/callback"],
        public: true,
        userId: owner,
      })
      await db.insert(oauthRefreshToken).values(
        [...linked, independent].map((authorizationCodeId) => ({
          id: randomUUID(),
          token: randomUUID(),
          clientId: oauthClientId,
          userId: owner,
          authorizationCodeId,
          scopes: ["mcp:read"],
          expiresAt: new Date(Date.now() + 86400000),
          createdAt: new Date(),
        })),
      )
      await db.insert(agentAccessGrantProjects).values([
        { authorizationCodeId: linked[0], projectId: projectIds[0] },
        { authorizationCodeId: linked[1], projectId: projectIds[1] },
        { authorizationCodeId: independent, projectId: projectIds[0] },
      ])
      const store = await Effect.runPromise(
        RepositoryInstallationStore.make.pipe(
          Effect.provideService(Database, db),
        ),
      )
      const connect = (
        projectId: string,
        service: string,
        repository = "example/bookings",
        externalInstallationId = "42",
        authorizationCodeId?: string,
      ) =>
        Effect.runPromise(
          store.upsert(owner, {
            projectId,
            service,
            repository,
            externalInstallationId,
            environment: "fixture",
            host: "github",
            runtime: "node",
            deploymentSecretHash: randomUUID(),
            policy,
            ...(authorizationCodeId
              ? {
                  delegatedGrantFamily: {
                    authorizationCodeId,
                    clientId: oauthClientId,
                  },
                }
              : {}),
          }),
        )
      const first = await connect(
        projectIds[0],
        "worker",
        undefined,
        undefined,
        linked[0],
      )
      const second = await connect(
        projectIds[0],
        "api",
        undefined,
        undefined,
        linked[0],
      )
      const third = await connect(
        projectIds[1],
        "worker",
        undefined,
        undefined,
        linked[1],
      )
      const otherRepository = await connect(
        projectIds[0],
        "worker",
        "example/other",
      )
      const foreignInstallation = await connect(
        projectIds[2],
        "worker",
        undefined,
        "99",
      )
      const delivery = {
        host: "github" as const,
        externalInstallationId: "42",
        repositories: ["example/bookings"],
        deliveryId: randomUUID(),
        action: "created",
        sentAt: null,
        revoke: false,
      }
      const created = await Effect.runPromise(store.recordDeliveries(delivery))
      assert.deepEqual(
        created.map((row) => row.status),
        ["accepted", "accepted", "accepted"],
      )
      const receiptRows = await db
        .select()
        .from(repositoryInstallationDeliveries)
        .where(
          eq(repositoryInstallationDeliveries.deliveryId, delivery.deliveryId),
        )
      assert.equal(receiptRows.length, 3)
      assert.ok(receiptRows.every((row) => row.sentAt === null))
      assert.deepEqual(
        await Effect.runPromise(
          store.recordDeliveries({
            ...delivery,
            externalInstallationId: "unknown",
          }),
        ),
        [],
      )
      assert.deepEqual(
        await Effect.runPromise(
          store.recordDeliveries({
            ...delivery,
            repositories: ["foreign/repo"],
          }),
        ),
        [],
      )

      const removal = {
        ...delivery,
        deliveryId: randomUUID(),
        action: "repositories_removed",
        revoke: true,
      }
      const concurrent = await Promise.all([
        Effect.runPromise(store.recordDeliveries(removal)),
        Effect.runPromise(store.recordDeliveries(removal)),
      ])
      assert.equal(
        concurrent.flat().filter((row) => row.status === "revoked-now").length,
        3,
      )
      assert.equal(
        concurrent.flat().filter((row) => row.status === "duplicate").length,
        3,
      )
      assert.ok(
        (await Effect.runPromise(store.recordDeliveries(removal))).every(
          (row) => row.status === "duplicate",
        ),
      )
      const late = await Effect.runPromise(
        store.recordDeliveries({ ...delivery, deliveryId: randomUUID() }),
      )
      assert.ok(late.every((row) => row.status === "revoked"))
      const states = await db.select().from(repositoryInstallations)
      assert.ok(
        [first, second, third].every(
          (expected) =>
            states.find((row) => row.id === expected.id)?.status === "revoked",
        ),
      )
      assert.equal(
        states.find((row) => row.id === otherRepository.id)?.status,
        "pending-verification",
      )
      assert.equal(
        states.find((row) => row.id === foreignInstallation.id)?.status,
        "pending-verification",
      )
      const grants = await db
        .select()
        .from(oauthRefreshToken)
        .where(eq(oauthRefreshToken.clientId, oauthClientId))
      assert.ok(
        grants
          .filter((row) => linked.includes(row.authorizationCodeId!))
          .every((row) => row.revoked),
      )
      assert.equal(
        grants.find((row) => row.authorizationCodeId === independent)?.revoked,
        null,
      )
      assert.equal(
        (
          await db
            .select()
            .from(agentAccessGrantProjects)
            .where(
              and(
                eq(agentAccessGrantProjects.authorizationCodeId, independent),
                eq(agentAccessGrantProjects.projectId, projectIds[0]),
              ),
            )
        ).length,
        1,
      )

      const uninstall = {
        ...removal,
        repositories: null,
        action: "deleted",
        deliveryId: randomUUID(),
      }
      await Promise.all([
        Effect.runPromise(store.recordDeliveries(uninstall)),
        Effect.runPromise(
          store.revoke(owner, projectIds[0], otherRepository.id),
        ),
      ])
      assert.equal(
        (
          await Effect.runPromise(
            store.get(owner, projectIds[0], otherRepository.id),
          )
        )?.status,
        "revoked",
      )
      assert.equal(
        (
          await Effect.runPromise(
            store.get(owner, projectIds[2], foreignInstallation.id),
          )
        )?.status,
        "pending-verification",
      )

      // A snapshot selected before an owner reconnect cannot mutate its replacement.
      const replacement = await connect(projectIds[0], "api", undefined, "99")
      const stale = await Effect.runPromise(
        recordInstallationDeliveryForTarget(
          { ...removal, repository: second.repository },
          second,
        ).pipe(Effect.provideService(Database, db)),
      )
      assert.equal(stale.status, "not-found")
      assert.equal(
        (
          await Effect.runPromise(
            store.get(owner, projectIds[0], replacement.id),
          )
        )?.status,
        "pending-verification",
      )
      const [binding] = await db
        .select()
        .from(deploymentBindings)
        .where(eq(deploymentBindings.id, replacement.bindingId))
      assert.ok(binding.secretHash)
    } finally {
      await client.close()
    }
  },
)

test(
  "native delivery migration preserves historical timestamps and permits unknown provider order",
  { skip: !url },
  async () => {
    const client = createDatabase(url!)
    try {
      await client.db.transaction(async (tx) => {
        await tx.execute(
          sql`CREATE TEMP TABLE repository_installation_deliveries(id integer, sent_at timestamptz NOT NULL) ON COMMIT DROP`,
        )
        await tx.execute(
          sql`INSERT INTO repository_installation_deliveries VALUES (1, '2026-11-23T00:00:00Z')`,
        )
        await tx.execute(
          sql.raw(
            readFileSync(
              new URL(
                "../../migrations/0044_installation-delivery-ordering.sql",
                import.meta.url,
              ),
              "utf8",
            ),
          ),
        )
        await tx.execute(
          sql`INSERT INTO repository_installation_deliveries VALUES (2, null)`,
        )
        const rows = await tx.execute(
          sql`SELECT id, sent_at IS NULL AS unknown FROM repository_installation_deliveries ORDER BY id`,
        )
        assert.deepEqual(Array.from(rows), [
          { id: 1, unknown: false },
          { id: 2, unknown: true },
        ])
      })
    } finally {
      await client.close()
    }
  },
)
