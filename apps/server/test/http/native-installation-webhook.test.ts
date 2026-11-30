import { createHmac, randomUUID } from "node:crypto"
import { eq, inArray } from "drizzle-orm"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import {
  createDatabase,
  deploymentBindings,
  projects,
  repositoryInstallationDeliveries,
  repositoryInstallations,
  workspaces,
} from "@flowmark/db"

// Keep the real request runtime, API use case, signature verifier and persistence;
// inject only the host's synthetic webhook configuration.
vi.mock("@flowmark/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@flowmark/api")>()
  return {
    ...actual,
    runApi: (
      operation: Parameters<typeof actual.runApi>[0],
      signal?: AbortSignal,
    ) =>
      actual.runApiWithHost(
        operation,
        actual.repositoryHostAdapterLayer({
          FLOWMARK_GITHUB_WEBHOOK_SECRET: "native-fixture-secret",
        }),
        signal,
      ),
  }
})
import { POST } from "../../app/v1/installations/github/route"

const secret = "native-fixture-secret"
describe.skipIf(!process.env.TEST_DATABASE_URL)(
  "native GitHub webhook HTTP and stored lifecycle",
  () => {
    let connection: ReturnType<typeof createDatabase>
    const projectId = randomUUID()
    const workspaceId = randomUUID()
    const providerId = Math.floor(Math.random() * 1_000_000_000) + 1
    const installationIds = [randomUUID(), randomUUID(), randomUUID()]
    const send = (
      event: string,
      body: object,
      delivery = randomUUID(),
      signature?: string,
    ) => {
      const rawBody = JSON.stringify(body)
      return POST(
        new Request("http://localhost/v1/installations/github", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-github-event": event,
            "x-github-delivery": delivery,
            "x-hub-signature-256":
              signature ??
              `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`,
          },
          body: rawBody,
        }),
      )
    }
    beforeAll(async () => {
      vi.stubEnv("DATABASE_URL", process.env.TEST_DATABASE_URL!)
      connection = createDatabase(process.env.TEST_DATABASE_URL!)
      await connection.db
        .insert(workspaces)
        .values({ id: workspaceId, name: "Native webhook" })
      await connection.db
        .insert(projects)
        .values({ id: projectId, workspaceId, name: "Native webhook" })
      await Promise.all(
        installationIds.map(async (id, index) => {
          const repository =
            index === 2 ? "example/unrelated" : "example/bookings"
          const bindingId = randomUUID()
          await connection.db.insert(deploymentBindings).values({
            id: bindingId,
            projectId,
            repository,
            service: "worker",
            environment: `fixture-${index}`,
            secretHash: randomUUID(),
          })
          await connection.db.insert(repositoryInstallations).values({
            id,
            projectId,
            bindingId,
            repository,
            service: "worker",
            environment: `fixture-${index}`,
            host: "github",
            runtime: "node",
            externalInstallationId: String(providerId),
            policy: {
              allowedNamespaces: [{ kind: "entity", namespace: "booking" }],
              retentionDays: 30,
              maxEventBytes: 16384,
              maxOverheadMs: 10,
              maxEventsPerMinute: 600,
              allowRawPayloads: false,
            },
          })
        }),
      )
    })
    afterAll(async () => {
      await connection?.close()
      vi.unstubAllEnvs()
    })

    it("authenticates provider payloads, updates both environments, and confines removal before app-wide uninstall", async () => {
      const installation = {
        id: providerId,
        updated_at: "2026-11-01T00:00:00Z",
      }
      const repository = { id: 101, full_name: "EXAMPLE/BOOKINGS" }
      const created = {
        action: "created",
        installation,
        repositories: [repository],
      }
      const bad = await send(
        "installation",
        created,
        randomUUID(),
        "sha256=invalid",
      )
      expect(bad.status).toBe(401)
      const unsupported = await send("push", created)
      expect(unsupported.status).toBe(400)
      const malformed = await send("installation", {
        action: "deleted",
        installation: { id: "forged" },
      })
      expect(malformed.status).toBe(400)
      const before = await connection.db
        .select()
        .from(repositoryInstallationDeliveries)
        .where(eq(repositoryInstallationDeliveries.projectId, projectId))
      expect(before).toHaveLength(0)
      const accepted = await send("installation", created)
      expect(accepted.status).toBe(200)
      expect(await accepted.json()).toEqual({
        disposition: "processed",
        affected: 2,
        revoked: 0,
        duplicates: 0,
      })
      const createdRows = await connection.db
        .select()
        .from(repositoryInstallations)
        .where(inArray(repositoryInstallations.id, installationIds))
      expect(
        createdRows.every(
          (row) =>
            row.status === "pending-verification" &&
            row.prUrl === null &&
            row.lastEventAt === null,
        ),
      ).toBe(true)
      const foreign = await send("installation_repositories", {
        action: "removed",
        installation,
        repository_selection: "selected",
        repositories_added: [],
        repositories_removed: [{ id: 102, full_name: "foreign/repo" }],
      })
      expect(await foreign.json()).toMatchObject({
        disposition: "unmatched",
        affected: 0,
      })
      const removalId = randomUUID()
      const removal = {
        action: "removed",
        installation,
        repository_selection: "selected",
        repositories_added: [],
        repositories_removed: [repository],
      }
      const removed = await send(
        "installation_repositories",
        removal,
        removalId,
      )
      expect(removed.status).toBe(200)
      expect(await removed.json()).toMatchObject({ affected: 2, revoked: 2 })
      const duplicate = await send(
        "installation_repositories",
        removal,
        removalId,
      )
      expect(await duplicate.json()).toMatchObject({
        affected: 2,
        duplicates: 2,
      })
      const remaining = await connection.db
        .select()
        .from(repositoryInstallations)
        .where(eq(repositoryInstallations.id, installationIds[2]))
      expect(remaining[0].status).toBe("pending-verification")
      const deleted = await send("installation", {
        action: "deleted",
        installation,
      })
      expect(deleted.status).toBe(200)
      expect(await deleted.json()).toMatchObject({ affected: 3, revoked: 1 })
      const final = await connection.db
        .select()
        .from(repositoryInstallations)
        .where(inArray(repositoryInstallations.id, installationIds))
      expect(final.every((row) => row.status === "revoked")).toBe(true)
    })
  },
)
