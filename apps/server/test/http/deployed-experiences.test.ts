import { createHash, randomUUID } from "node:crypto"
import {
  Deployments,
  Key,
  User,
  contextForChange,
  ManageProject,
  RepositoryInstallations,
  readDeployedExperiences,
  runApi,
} from "@flowmark/api"
import {
  createDatabase,
  projectMembers,
  projects,
  repositoryInstallations,
  user,
  workspaces,
} from "@flowmark/db"
import { Array, Effect, Exit } from "effect"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

import orderedImport from "../../../../examples/experience/ordered-import.json"

const declaration = JSON.stringify({
  ...orderedImport,
  id: "preserve-order",
  repository: "example/payments",
})
const digest = (digit: string) => `sha256:${digit.repeat(64)}`
const experience = {
  id: "preserve-order",
  logicalId: "ordering",
  revision: 1,
  contentDigest: `sha256:${createHash("sha256").update(declaration).digest("hex")}`,
  provenance: "reviewed-source" as const,
}
const scope = {
  repository: "example/payments",
  service: "worker",
  environment: "production",
}
const privatePath = "src/checkout-only.ts"

const api = async <A, E>(operation: Parameters<typeof runApi<A, E>>[0]) => {
  const result = await runApi(operation)
  if (Exit.isFailure(result)) {
    throw new Error("Experience fixture API operation failed", {
      cause: result.cause,
    })
  }
  return result.value
}

describe.skipIf(!process.env.TEST_DATABASE_URL)(
  "deployed experiences from disposable PostgreSQL",
  () => {
    const workspaceId = randomUUID()
    const projectId = randomUUID()
    const otherProjectId = randomUUID()
    const userId = randomUUID()
    let connection: ReturnType<typeof createDatabase>

    beforeAll(async () => {
      vi.stubEnv("DATABASE_URL", process.env.TEST_DATABASE_URL!)
      vi.stubEnv("FLOWMARK_DEMO_MODE", "false")
      connection = createDatabase(process.env.TEST_DATABASE_URL!)
      const db = connection.db
      await db
        .insert(workspaces)
        .values({ id: workspaceId, name: "Experience fixture" })
      await db.insert(projects).values([
        { id: projectId, workspaceId, name: "Experience scope" },
        { id: otherProjectId, workspaceId, name: "Another scope" },
      ])
      await db.insert(user).values({
        id: userId,
        name: "Experience owner",
        email: `${userId}@example.test`,
      })
      await db.insert(projectMembers).values([
        { projectId, userId, role: "owner" },
        { projectId: otherProjectId, userId, role: "owner" },
      ])
    })

    afterAll(async () => {
      await connection?.close()
      vi.unstubAllEnvs()
    })

    it("reopens exact scoped support in a fresh read and hides foreign and revoked receipts", async () => {
      const fixture = await api(
        Effect.gen(function* () {
          const deployments = yield* Deployments
          const manage = yield* ManageProject
          const binding = yield* deployments.rotateBinding(userId, {
            ...scope,
            projectId,
          })
          const otherTenant = yield* deployments.rotateBinding(userId, {
            ...scope,
            projectId: otherProjectId,
          })
          const otherRepo = yield* deployments.rotateBinding(userId, {
            ...scope,
            projectId,
            repository: "other/payments",
          })
          const otherService = yield* deployments.rotateBinding(userId, {
            ...scope,
            projectId,
            service: "web",
          })
          const record = (
            target: typeof binding,
            deploymentId: string,
            revision: string,
            repository = scope.repository,
            experiences: readonly (typeof experience)[] = [experience],
          ) =>
            deployments.record(
              `Bearer ${target.token}`,
              Effect.succeed({
                bindingId: target.bindingId,
                deploymentId,
                manifest: {
                  version: 1,
                  repository,
                  artifactDigest: digest(revision),
                  revision: revision.repeat(40),
                  experiences,
                  probes: [
                    {
                      probeId: "probe",
                      behaviorId: "payment",
                      behaviorRevision: "v1",
                      location: {
                        kind: "source",
                        path: privatePath,
                        symbol: "settle",
                      },
                    },
                  ],
                },
              }),
            )
          const original = yield* record(binding, "original", "a")
          const retried = yield* record(binding, "original", "a")
          yield* record(binding, "split", "b")
          yield* record(binding, "rollback", "a")
          yield* record(binding, "no-support", "c", scope.repository, [])
          yield* record(otherTenant, "original", "e")
          yield* record(otherRepo, "original", "f", "other/payments")
          yield* Effect.forEach(
            Array.makeBy(13, (index) => `noise-${index}`),
            (id) => record(otherService, id, "e"),
            { discard: true },
          )
          const key = yield* manage.createReadKey(
            userId,
            projectId,
            "Experience reader",
          )
          const foreignKey = yield* manage.createReadKey(
            userId,
            otherProjectId,
            "Other experience reader",
          )
          return {
            binding,
            otherRepo,
            otherService,
            key,
            foreignKey,
            original,
            retried,
          }
        }),
      )
      expect(fixture.original).toEqual(fixture.retried)
      const { binding, otherRepo, otherService, key, foreignKey } = fixture
      const handoff = {
        ...scope,
        bindingId: binding.bindingId,
        deploymentIds: [
          "original",
          "split",
          "rollback",
          "no-support",
          "unknown",
        ],
      }
      const reader = Key({ header: `Bearer ${key.secret}` })
      const reopened = await api(readDeployedExperiences(reader, handoff))
      expect(reopened).toMatchObject({
        status: "available",
        experiences: [
          {
            ...experience,
            artifacts: expect.arrayContaining([
              expect.objectContaining({
                deploymentId: "original",
                artifactDigest: digest("a"),
                sourceRevision: "a".repeat(40),
              }),
              expect.objectContaining({
                deploymentId: "split",
                artifactDigest: digest("b"),
                sourceRevision: "b".repeat(40),
              }),
              expect.objectContaining({
                deploymentId: "rollback",
                artifactDigest: digest("a"),
                sourceRevision: "a".repeat(40),
              }),
            ]),
          },
        ],
        limitations: {
          unavailableDeploymentIds: ["unknown"],
          deploymentsWithoutExperience: ["no-support"],
          receiptsTruncated: false,
        },
      })
      expect(reopened.experiences[0]?.artifacts).toHaveLength(3)
      expect(JSON.stringify(reopened)).not.toContain(privatePath)
      expect(await api(readDeployedExperiences(reader, handoff))).toEqual(
        reopened,
      )
      const latest = await api(
        readDeployedExperiences(reader, {
          ...handoff,
          deploymentIds: undefined,
        }),
      )
      expect(latest.limitations.receiptsTruncated).toBe(false)
      expect(latest.experiences).toEqual(reopened.experiences)
      const truncated = await api(
        readDeployedExperiences(reader, {
          ...scope,
          service: "web",
          bindingId: otherService.bindingId,
        }),
      )
      expect(truncated.limitations.receiptsTruncated).toBe(true)
      expect(truncated.experiences[0]?.artifacts).toHaveLength(12)
      expect(
        await api(
          readDeployedExperiences(
            Key({ header: `Bearer ${foreignKey.secret}` }),
            handoff,
          ),
        ),
      ).toMatchObject({ status: "unavailable", experiences: [] })
      expect(
        await api(
          readDeployedExperiences(reader, {
            ...handoff,
            bindingId: otherRepo.bindingId,
          }),
        ),
      ).toMatchObject({ status: "unavailable", experiences: [] })
      expect(
        await api(
          Effect.flip(readDeployedExperiences(Key({ header: null }), handoff)),
        ),
      ).toMatchObject({ _tag: "Unauthorized" })

      const readDecision = (
        declarations: readonly string[],
        activeProject = projectId,
      ) =>
        api(
          contextForChange(
            User({ userId, projectId: activeProject }),
            {
              version: 1,
              projectId: activeProject,
              repository: scope.repository,
              environment: scope.environment,
              startedAfter: "2026-11-01T00:00:00.000Z",
              startedBefore: "2026-11-02T00:00:00.000Z",
              plan: "Investigate import-concurrency",
              decision: {
                binding: {
                  bindingId: binding.bindingId,
                  service: scope.service,
                  environment: scope.environment,
                },
                declarations,
              },
            },
            {
              citationSecret: Effect.succeed("fixture-secret"),
              citationHref: (handle) => `citation:${handle}`,
            },
          ),
        )
      expect(await readDecision([declaration, declaration])).toMatchObject({
        decision: {
          status: "choice",
          choice: {
            id: experience.logicalId,
            source: "accepted-manifest",
            alternative: null,
            observedSupport: "unavailable",
          },
        },
      })
      expect(await readDecision([declaration + " "])).toMatchObject({
        decision: { status: "silent", choice: null },
      })
      expect(await readDecision([declaration], otherProjectId)).toMatchObject({
        decision: { status: "unavailable", choice: null },
      })
      await api(
        Effect.flatMap(Deployments, (deployments) =>
          deployments.record(
            `Bearer ${binding.token}`,
            Effect.succeed({
              bindingId: binding.bindingId,
              deploymentId: "conflicting-copy",
              manifest: {
                version: 1,
                repository: scope.repository,
                artifactDigest: digest("f"),
                revision: "f".repeat(40),
                experiences: [{ ...experience, contentDigest: digest("d") }],
                probes: [],
              },
            }),
          ),
        ),
      )
      expect(await readDecision([declaration])).toMatchObject({
        decision: { status: "conflicting-experience", choice: null },
      })

      const installationId = randomUUID()
      await connection.db.insert(repositoryInstallations).values({
        id: installationId,
        ...scope,
        projectId,
        bindingId: binding.bindingId,
        host: "github",
        runtime: "node",
        externalInstallationId: "fixture-installation",
        policy: {
          allowedNamespaces: [],
          retentionDays: 30,
          maxEventBytes: 4096,
          maxOverheadMs: 10,
          maxEventsPerMinute: 60,
          allowRawPayloads: false,
        },
      })
      await api(
        Effect.flatMap(RepositoryInstallations, (installations) =>
          installations.revoke(userId, { projectId, installationId }),
        ),
      )
      expect(await readDecision([declaration])).toMatchObject({
        decision: { status: "unavailable", choice: null },
      })
      expect(await api(readDeployedExperiences(reader, handoff))).toMatchObject(
        {
          status: "unavailable",
          experiences: [],
          limitations: { unavailableDeploymentIds: handoff.deploymentIds },
        },
      )
    })
  },
)
