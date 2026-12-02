import { createHash, randomBytes, randomUUID } from "node:crypto"
import { eq } from "drizzle-orm"
import { Exit } from "effect"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { Key, proposeObservationRepair, runApi } from "@flowmark/api"
import confirmation from "../../../../examples/questions/later-confirmation.json"
import {
  createDatabase,
  deploymentBindings,
  repositoryInstallations,
  projectApiKeys,
  projects,
  workspaces,
} from "@flowmark/db"
import { hashApiKey } from "@flowmark/db/persistence"
import {
  createFlowmark,
  createRuntimeObservationEmitter,
} from "../../../../packages/sdk/src/index.js"
import { POST as deployment } from "../../app/v1/deployments/route"
import { POST as ingest } from "../../app/v1/events/route"

describe.skipIf(!process.env.TEST_DATABASE_URL)(
  "repair proposal from a stored confirmation gap",
  () => {
    const projectId = randomUUID()
    const workspaceId = randomUUID()
    const bindingId = randomUUID()
    const writeKey = randomUUID()
    const readKey = randomUUID()
    const referenceKey = randomUUID()
    const token = "fmd_" + randomBytes(32).toString("hex")
    const installationId = randomUUID()
    const deploymentId = "repair-" + randomUUID()
    const artifactDigest = "sha256:" + "e".repeat(64)
    const reader = Key({ header: `Bearer ${readKey}` })
    let connection: ReturnType<typeof createDatabase>

    beforeAll(async () => {
      vi.stubEnv("DATABASE_URL", process.env.TEST_DATABASE_URL!)
      vi.stubEnv("FLOWMARK_DEMO_MODE", "false")
      connection = createDatabase(process.env.TEST_DATABASE_URL!)
      const { db } = connection
      await db
        .insert(workspaces)
        .values({ id: workspaceId, name: "Repair fixture" })
      await db
        .insert(projects)
        .values({ id: projectId, workspaceId, name: "Repair fixture" })
      await db.insert(projectApiKeys).values([
        { projectId, keyHash: hashApiKey(writeKey), permission: "write" },
        { projectId, keyHash: hashApiKey(readKey), permission: "read" },
      ])
      await db.insert(deploymentBindings).values({
        id: bindingId,
        projectId,
        repository: confirmation.scope.repository,
        service: confirmation.scope.service,
        environment: "fixture",
        secretHash: createHash("sha256").update(token).digest("hex"),
      })
      await db.insert(repositoryInstallations).values({
        id: installationId,
        projectId,
        bindingId,
        host: "github",
        runtime: "node",
        repository: confirmation.scope.repository,
        service: confirmation.scope.service,
        environment: "fixture",
        externalInstallationId: "repair-install",
        policy: {
          allowedNamespaces: [{ kind: "change", namespace: "payment.request" }],
          retentionDays: 30,
          maxEventBytes: 16_384,
          maxOverheadMs: 10,
          maxEventsPerMinute: 600,
          allowRawPayloads: false,
        },
        status: "active",
      })
      const registered = await deployment(
        new Request("http://localhost/v1/deployments", {
          method: "POST",
          headers: { authorization: "Bearer " + token },
          body: JSON.stringify({
            bindingId,
            deploymentId,
            manifest: {
              version: 1,
              repository: confirmation.scope.repository,
              artifactDigest,
              revision: "a".repeat(40),
              probes: [
                {
                  probeId: confirmation.attemptProbe,
                  behaviorId: confirmation.behaviorId,
                  behaviorRevision: confirmation.behaviorRevision,
                  location: {
                    kind: "source",
                    path: "src/attempt.ts",
                    symbol: "attempt",
                  },
                },
                {
                  probeId: confirmation.confirmationProbe,
                  behaviorId: confirmation.behaviorId,
                  behaviorRevision: confirmation.behaviorRevision,
                  location: {
                    kind: "source",
                    path: "src/confirm.ts",
                    symbol: "confirm",
                  },
                },
              ],
            },
          }),
        }),
      )
      expect(registered.status).toBe(200)
      vi.stubGlobal("fetch", (url: RequestInfo | URL, init?: RequestInit) =>
        ingest(new Request(url, init)),
      )
      const client = createFlowmark({
        apiUrl: "http://localhost",
        apiKey: writeKey,
        environment: "fixture",
      })
      const flow = client.workflow(confirmation.scope.workflow)
      const emitter = (probeId: string) =>
        createRuntimeObservationEmitter({
          key: referenceKey,
          namespaces: [{ kind: "change", namespace: "payment.request" }],
          probe: {
            bindingId,
            deploymentId,
            artifactDigest,
            probeId,
          },
        })
      emitter(confirmation.attemptProbe).observe(flow, {
        change: { "payment.request": randomUUID() },
      })
      emitter(confirmation.confirmationProbe).observe(flow, {})
      flow.done()
      await client.shutdown()
    })

    afterAll(async () => {
      await connection?.close()
      vi.unstubAllGlobals()
      vi.unstubAllEnvs()
    })

    it("reads the stored missing link and proposes the confirmation site", async () => {
      const result = await runApi(
        proposeObservationRepair(reader, projectId, {
          question: confirmation,
          repository: confirmation.scope.repository,
          branch: "feature/confirm-link",
          access: "authorized",
          traffic: "fixture-ready",
          approvedNamespaces: ["payment.request"],
          reportingSites: ["src/confirm.ts"],
          maxOverheadMs: 10,
          attempt: 1,
          startedAfter: new Date(Date.now() - 60_000).toISOString(),
          startedBefore: new Date(Date.now() + 60_000).toISOString(),
          environment: "fixture",
        }),
      )
      expect(Exit.isSuccess(result)).toBe(true)
      if (Exit.isSuccess(result)) {
        expect(result.value).toMatchObject({
          remedy: "add-permitted-reference",
          branch: "feature/confirm-link",
          merged: false,
        })
        expect(result.value.files.map((file) => file.path)).toEqual([
          "src/confirm.ts",
          "test/flowmark-payments.confirmation-for-attempt.test.ts",
        ])
        expect(result.value.explanation).toContain(
          "Estimated overhead is not an enforced limit",
        )
      }
    })

    it("refuses capture after the owner narrows the namespace and for a foreign binding", async () => {
      const request = {
        question: confirmation,
        repository: confirmation.scope.repository,
        branch: "feature/confirm-link",
        access: "authorized" as const,
        traffic: "fixture-ready" as const,
        approvedNamespaces: ["payment.request"],
        reportingSites: ["src/confirm.ts"],
        maxOverheadMs: 10,
        attempt: 2,
        startedAfter: new Date(Date.now() - 60_000).toISOString(),
        startedBefore: new Date(Date.now() + 60_000).toISOString(),
        environment: "fixture",
      }
      await connection.db
        .update(repositoryInstallations)
        .set({
          policy: {
            allowedNamespaces: [{ kind: "entity", namespace: "account" }],
            retentionDays: 30,
            maxEventBytes: 16_384,
            maxOverheadMs: 1,
            maxEventsPerMinute: 10,
            allowRawPayloads: false,
          },
        })
        .where(eq(repositoryInstallations.id, installationId))
      const narrowed = await runApi(
        proposeObservationRepair(reader, projectId, request),
      )
      expect(Exit.isSuccess(narrowed)).toBe(true)
      if (Exit.isSuccess(narrowed)) {
        expect(narrowed.value).toMatchObject({ remedy: "none", fields: [] })
      }
      const foreignBinding = randomUUID()
      await connection.db.insert(deploymentBindings).values({
        id: foreignBinding,
        projectId,
        repository: confirmation.scope.repository,
        service: confirmation.scope.service,
        environment: "foreign",
        secretHash: createHash("sha256")
          .update(token + "foreign")
          .digest("hex"),
      })
      await connection.db
        .update(repositoryInstallations)
        .set({ bindingId: foreignBinding, environment: "foreign" })
        .where(eq(repositoryInstallations.id, installationId))
      const foreign = await runApi(
        proposeObservationRepair(reader, projectId, {
          ...request,
          installationId,
        }),
      )
      expect(Exit.isSuccess(foreign)).toBe(true)
      if (Exit.isSuccess(foreign)) {
        expect(foreign.value.explanation).toContain(
          "does not match the installation",
        )
        expect(foreign.value.fields).toEqual([])
      }
    })
  },
)
