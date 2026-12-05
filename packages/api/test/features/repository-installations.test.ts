import { randomUUID } from "node:crypto"
import {
  containsSecretMaterial,
  type DeployedArtifactMapping,
  type StoredRuntimeObservation,
} from "@flowmarkdev/core"
import type {
  RecordInstallationDeliveryOutcome,
  RecordInstallationDeliveriesInput,
  StoredRepositoryInstallation,
} from "@flowmark/db/persistence"
import { Array, Deferred, Effect, Layer, Option, Result } from "effect"
import { describe, expect, it, vi } from "vitest"
import { Unauthorized, PersistenceError } from "../../src/errors.js"
import { User } from "../../src/features/workflows/models/project-reader.js"
import { AuthorizeProject } from "../../src/features/project-access/use-cases/authorize-project.js"
import { RepositoryInstallationRejected } from "../../src/features/repository-installations/errors.js"
import {
  createLocalGitHubAdapter,
  type LocalGitHubFixtureOptions,
  UnconfiguredRepositoryHostAdapterLive,
} from "../../src/features/repository-installations/adapters/local-github-adapter.js"
import { repositoryHostAdapterLayer } from "../../src/features/repository-installations/adapters/github-repository-writer.js"
import { RepositoryHostAdapter } from "../../src/features/repository-installations/ports/repository-host-adapter.js"
import { RepositoryInstallationRepository } from "../../src/features/repository-installations/ports/repository-installation-repository.js"
import { RepositoryInstallations } from "../../src/features/repository-installations/use-cases/repository-installations.js"
import { sealCoverageHandoff } from "../../src/features/workflows/use-cases/coverage-handoff.js"
import { Deployments } from "../../src/features/runtime-deployment/use-cases/deployments.js"
import type { ProjectReader } from "../../src/features/workflows/models/project-reader.js"
import {
  GetProjectWorkflowData,
  type GetProjectWorkflowDataService,
} from "../../src/features/workflows/use-cases/get-project-workflow-data.js"

const PROJECT_ID = "00000000-0000-4000-8000-000000000010"
const OWNER_ID = "user-owner"
const READER_ID = "user-diagnostic-reader"
const BINDING_ID = "00000000-0000-4000-8000-000000000020"
const RUN_ID = "00000000-0000-4000-8000-000000000030"
const ARTIFACT_DIGEST = `sha256:${"a".repeat(64)}`
const MANIFEST_DIGEST = `sha256:${"b".repeat(64)}`
const SOURCE_REVISION = "c".repeat(40)
const WEBHOOK_SECRET = "local-github-fixture-webhook-secret-1234"
const DEPLOYMENT_TOKEN = `fmd_${"d".repeat(64)}`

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

const narrowPermissions = {
  contents: "write" as const,
  pullRequests: "write" as const,
  metadata: "read" as const,
}

function makeHarness(options?: {
  readonly beforeVerification?: Effect.Effect<void>
  readonly beforePrRecord?: Effect.Effect<void, PersistenceError>
  readonly ownerAuthorized?: () => boolean
  readonly provider?: Pick<
    LocalGitHubFixtureOptions,
    | "afterBranchCreated"
    | "afterFilesCommitted"
    | "afterPullRequestCreated"
    | "beforeInstructionWrite"
    | "repositoryFiles"
  >
  readonly observations?: ReadonlyArray<StoredRuntimeObservation>
  readonly mappingPresent?: boolean
  readonly readerAuthorized?: boolean
  readonly host?: "local" | "unconfigured" | "write-fails" | "runtime"
}) {
  const rows = new Map<string, StoredRepositoryInstallation>()
  const deliveries = new Set<string>()
  const nativeDeliveries: RecordInstallationDeliveriesInput[] = []
  const activeGrantFamilies = new Set<string>([
    "install-grant-family",
    "independent-grant-family",
  ])
  const github = createLocalGitHubAdapter({
    webhookSecret: WEBHOOK_SECRET,
    authorizedRepositories: new Map([
      ["gh-inst-42", new Set(["example/bookings"])],
    ]),
    forbiddenSecretValues: [DEPLOYMENT_TOKEN, WEBHOOK_SECRET],
    ...options?.provider,
  })

  const repo = RepositoryInstallationRepository.of({
    listCoverage: () => Effect.succeed({ rows: [], truncated: false }),
    recordCoverage: () => Effect.die("Not used by this fixture"),
    list: (_userId, projectId) =>
      Effect.succeed(
        Array.filter(
          Array.fromIterable(rows.values()),
          (row) => row.projectId === projectId,
        ),
      ),
    listForBinding: (projectId, bindingId) =>
      Effect.succeed(
        Array.filter(
          Array.fromIterable(rows.values()),
          (row) => row.projectId === projectId && row.bindingId === bindingId,
        ),
      ),
    get: (_userId, projectId, installationId) => {
      const row = rows.get(installationId)
      return Effect.succeed(row && row.projectId === projectId ? row : null)
    },
    getForProject: (projectId, installationId) => {
      const row = rows.get(installationId)
      return Effect.succeed(row && row.projectId === projectId ? row : null)
    },
    upsert: (userId, input) => {
      const now = new Date()
      const existing = Array.findFirst(
        Array.fromIterable(rows.values()),
        (row) =>
          row.projectId === input.projectId &&
          row.host === input.host &&
          row.repository === input.repository &&
          row.service === input.service &&
          row.environment === input.environment,
      )
      const id = Option.match(existing, {
        onSome: (row) => row.id,
        onNone: () => randomUUID(),
      })
      const createdAt = Option.match(existing, {
        onSome: (row) => row.createdAt,
        onNone: () => now,
      })
      const stored: StoredRepositoryInstallation = {
        id,
        projectId: input.projectId,
        bindingId: input.bindingId ?? BINDING_ID,
        generation: randomUUID(),
        host: input.host,
        runtime: input.runtime,
        repository: input.repository,
        service: input.service,
        environment: input.environment,
        externalInstallationId: input.externalInstallationId,
        policy: input.policy,
        status: "pending-verification",
        coldStartStatus: "pending-deployment-receipt",
        prBranch: null,
        prNumber: null,
        prUrl: null,
        prHeadSha: null,
        verifiedRunId: null,
        verifiedAt: null,
        delegatedAuthorizationCodeId:
          input.delegatedGrantFamily?.authorizationCodeId ?? null,
        delegatedClientId: input.delegatedGrantFamily?.clientId ?? null,
        delegatedUserId: input.delegatedGrantFamily ? userId : null,
        lastEventAt: null,
        revokedAt: null,
        createdAt,
        updatedAt: now,
      }
      rows.set(id, stored)
      return Effect.succeed(stored)
    },
    recordDeliveries: (input) => {
      nativeDeliveries.push(input)
      return Effect.succeed([])
    },
    recordDelivery: (input) => {
      const candidates = Array.filter(
        Array.fromIterable(rows.values()),
        (row) =>
          row.host === input.host &&
          row.externalInstallationId === input.externalInstallationId,
      )
      if (candidates.length === 0) {
        return Effect.succeed({
          status: "not-found",
        } satisfies RecordInstallationDeliveryOutcome)
      }
      const match = Array.findFirst(
        candidates,
        (row) => row.repository === input.repository,
      )
      if (Option.isNone(match)) {
        return Effect.succeed({
          status: "foreign-repository",
          expectedRepository: candidates[0]!.repository,
        } satisfies RecordInstallationDeliveryOutcome)
      }
      const installation = match.value
      const deliveryKey = `${installation.id}:${input.deliveryId}`
      if (deliveries.has(deliveryKey)) {
        return Effect.succeed({
          status: "duplicate",
          installation,
        } satisfies RecordInstallationDeliveryOutcome)
      }
      if (installation.status === "revoked") {
        return Effect.succeed({
          status: "revoked",
          installation,
        } satisfies RecordInstallationDeliveryOutcome)
      }
      if (
        installation.lastEventAt !== null &&
        input.sentAt !== null &&
        input.sentAt.getTime() < installation.lastEventAt.getTime()
      ) {
        return Effect.succeed({
          status: "stale",
          installation,
        } satisfies RecordInstallationDeliveryOutcome)
      }
      deliveries.add(deliveryKey)
      if (input.revoke) {
        if (installation.delegatedAuthorizationCodeId) {
          activeGrantFamilies.delete(installation.delegatedAuthorizationCodeId)
        }
        const updated: StoredRepositoryInstallation = {
          ...installation,
          status: "revoked",
          revokedAt: new Date(),
          lastEventAt: input.sentAt,
          updatedAt: new Date(),
        }
        rows.set(updated.id, updated)
        return Effect.succeed({
          status: "revoked-now",
          installation: updated,
        } satisfies RecordInstallationDeliveryOutcome)
      }
      const updated: StoredRepositoryInstallation = {
        ...installation,
        lastEventAt: input.sentAt,
        updatedAt: new Date(),
      }
      rows.set(updated.id, updated)
      return Effect.succeed({
        status: "accepted",
        installation: updated,
      } satisfies RecordInstallationDeliveryOutcome)
    },
    recordPr: (input) =>
      Effect.gen(function* () {
        yield* options?.beforePrRecord ?? Effect.void
        if (
          input.userId !== OWNER_ID ||
          !(options?.ownerAuthorized?.() ?? true)
        ) {
          return yield* new PersistenceError({
            operation: "record-pr",
            cause: "Owner fence rejected recording",
          })
        }
        const existing = rows.get(input.installationId)
        if (
          !existing ||
          existing.projectId !== input.projectId ||
          existing.status === "revoked" ||
          existing.generation !== input.generation
        ) {
          return null
        }
        const updated: StoredRepositoryInstallation = {
          ...existing,
          prBranch: input.branch,
          prNumber: input.number,
          prUrl: input.url,
          prHeadSha: input.headSha,
          updatedAt: new Date(),
        }
        rows.set(updated.id, updated)
        return updated
      }),
    recordVerification: (input) =>
      Effect.gen(function* () {
        yield* options?.beforeVerification ?? Effect.void
        const existing = rows.get(input.installationId)
        if (
          !existing ||
          existing.projectId !== input.projectId ||
          existing.status === "revoked" ||
          existing.generation !== input.generation
        ) {
          return null
        }
        const updated: StoredRepositoryInstallation = {
          ...existing,
          status: "active",
          coldStartStatus: input.coldStartStatus,
          verifiedRunId: input.runId,
          verifiedAt: new Date(),
          updatedAt: new Date(),
        }
        rows.set(updated.id, updated)
        return updated
      }),
    revoke: (_userId, projectId, installationId) => {
      const existing = rows.get(installationId)
      if (!existing || existing.projectId !== projectId) {
        return Effect.succeed(null)
      }
      if (existing.delegatedAuthorizationCodeId) {
        activeGrantFamilies.delete(existing.delegatedAuthorizationCodeId)
      }
      const updated: StoredRepositoryInstallation = {
        ...existing,
        status: "revoked",
        revokedAt: new Date(),
        updatedAt: new Date(),
      }
      rows.set(updated.id, updated)
      return Effect.succeed(updated)
    },
  })

  const defaultObservations: ReadonlyArray<StoredRuntimeObservation> = [
    {
      binding: {
        status: "bound",
        revision: SOURCE_REVISION,
        manifestDigest: MANIFEST_DIGEST,
        behaviorId: "booking.reschedule",
        behaviorRevision: "1",
        environment: "production",
      },
      observation: {
        kind: "observation",
        probe: {
          bindingId: BINDING_ID,
          deploymentId: "deploy-1",
          artifactDigest: ARTIFACT_DIGEST,
          probeId: "bootstrap.probe",
        },
        references: [
          {
            kind: "entity",
            namespace: "booking",
            digest: `hmac-sha256:${"e".repeat(64)}`,
          },
          {
            kind: "change",
            namespace: "reschedule",
            digest: `hmac-sha256:${"f".repeat(64)}`,
          },
        ],
      },
    },
  ]

  const mapping: DeployedArtifactMapping = {
    bindingId: BINDING_ID,
    deploymentId: "deploy-1",
    environment: "production",
    service: "worker",
    manifestDigest: MANIFEST_DIGEST,
    manifest: {
      version: 1,
      repository: "example/bookings",
      revision: SOURCE_REVISION,
      artifactDigest: ARTIFACT_DIGEST,
      probes: [
        {
          probeId: "bootstrap.probe",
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
    receivedAt: "2026-11-23T10:00:00.000Z",
  }

  const workflowData = {
    runInvestigationSummary: (reader: ProjectReader, runId: string) =>
      options?.readerAuthorized === false
        ? Effect.fail(new Unauthorized({ permission: "read" }))
        : Effect.succeed({
            id: runId,
            workflow: "booking.reschedule",
            environment: "production",
            status: "Completed",
            reader,
          }),
    artifactMappings: () =>
      Effect.succeed({
        mappings: options?.mappingPresent === false ? [] : [mapping],
        truncated: false,
      }),
    runEventPage: () => {
      const observations = options?.observations ?? defaultObservations
      return Effect.succeed({
        events: Array.map(observations, (obs, index) => ({
          id: `evt-${index + 1}`,
          runtimeObservation: obs,
        })),
        totalEvents: observations.length,
        nextCursor: null,
      })
    },
  } as unknown as GetProjectWorkflowDataService

  const authLayer = Layer.succeed(AuthorizeProject, {
    authorizeOwner: (userId: string, projectId: string) =>
      userId === OWNER_ID &&
      projectId === PROJECT_ID &&
      (options?.ownerAuthorized?.() ?? true)
        ? Effect.void
        : Effect.fail(new Unauthorized({ permission: "write" })),
  } as unknown as typeof AuthorizeProject.Service)

  const deploymentsLayer = Layer.succeed(Deployments, {
    rotateBinding: () =>
      Effect.succeed({ bindingId: BINDING_ID, token: DEPLOYMENT_TOKEN }),
    record: () => Effect.die("unused"),
    read: () => Effect.die("unused"),
  })

  const layer = RepositoryInstallations.layer.pipe(
    Layer.provide(Layer.succeed(RepositoryInstallationRepository, repo)),
    Layer.provide(
      options?.host === "runtime"
        ? repositoryHostAdapterLayer({
            FLOWMARK_GITHUB_APP_ID: "42",
            FLOWMARK_GITHUB_APP_PRIVATE_KEY: "synthetic-key",
            FLOWMARK_GITHUB_WEBHOOK_SECRET: WEBHOOK_SECRET,
          })
        : options?.host === "unconfigured"
          ? UnconfiguredRepositoryHostAdapterLive
          : options?.host === "write-fails"
            ? Layer.succeed(
                RepositoryHostAdapter,
                RepositoryHostAdapter.of({
                  decodeWebhookDelivery: () =>
                    Effect.die("Not used by write-failure fixture"),
                  verifyWebhookSignature: () => Effect.void,
                  upsertBootstrapPullRequest: () =>
                    Effect.fail(
                      new RepositoryInstallationRejected({
                        reason: "verification-failed",
                        detail: "GitHub refused the bootstrap write.",
                      }),
                    ),
                }),
              )
            : github.layer,
    ),
    Layer.provide(deploymentsLayer),
    Layer.provide(authLayer),
    Layer.provide(Layer.succeed(GetProjectWorkflowData, workflowData)),
  )

  return {
    layer,
    github,
    activeGrantFamilies,
    nativeDeliveries,
    storedInstallation: (id: string) => rows.get(id),
    run: <A, E>(
      effect: Effect.Effect<A, E, RepositoryInstallations>,
    ): Promise<Result.Result<A, E>> =>
      Effect.runPromise(Effect.result(effect).pipe(Effect.provide(layer))),
  }
}

describe("RepositoryInstallations (RM-010 local GitHub adapter fixture)", () => {
  it("runs install, repeat delivery, grant narrowing, stale event, foreign repo, policy escalation, readback and uninstall", async () => {
    const harness = makeHarness()

    const connected = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.connect(OWNER_ID, {
          projectId: PROJECT_ID,
          host: "github",
          runtime: "node",
          repository: "example/bookings",
          service: "worker",
          environment: "production",
          externalInstallationId: "gh-inst-42",
          policy,
          delegatedGrantFamily: {
            authorizationCodeId: "install-grant-family",
            clientId: "cursor-mcp",
          },
        }),
      ),
    )
    expect(Result.isSuccess(connected)).toBe(true)
    if (Result.isFailure(connected)) {
      return
    }
    expect(connected.success.deploymentToken).toMatch(/^fmd_[a-f0-9]{64}$/)
    expect(connected.success.installation.coldStartStatus).toBe(
      "pending-deployment-receipt",
    )
    const installationId = connected.success.installation.id

    // Non-owner cannot connect or list
    const foreignOwner = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.list("stranger-user", PROJECT_ID),
      ),
    )
    expect(Result.isFailure(foreignOwner)).toBe(true)

    // 1. A signed delivery records lifecycle input; owner prepare creates the PR
    const createdBody = JSON.stringify({
      deliveryId: "deliv-1",
      sentAt: "2026-11-23T12:00:00.000Z",
      host: "github",
      externalInstallationId: "gh-inst-42",
      repository: "example/bookings",
      action: "created",
      repositories: ["example/bookings"],
      permissions: narrowPermissions,
    })
    const created = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.handleWebhookDelivery({
          signatureHeader: harness.github.sign(createdBody),
          rawBody: createdBody,
        }),
      ),
    )
    expect(Result.isSuccess(created)).toBe(true)
    if (Result.isFailure(created)) {
      return
    }
    expect(created.success.disposition).toBe("processed")
    expect(created.success.pullRequest).toBeNull()
    expect(harness.github.listPullRequests()).toHaveLength(0)
    const prepare = () =>
      harness.run(
        RepositoryInstallations.use((service) =>
          service.prepareBootstrapPr(OWNER_ID, {
            projectId: PROJECT_ID,
            installationId,
            apiOrigin: "https://api.flowmark.dev",
            permissions: narrowPermissions,
          }),
        ),
      )
    expect(Result.isSuccess(await prepare())).toBe(true)
    expect(harness.github.listPullRequests()).toHaveLength(1)
    const pr = harness.github.listPullRequests()[0]!
    expect(pr.merged).toBe(false)
    expect(
      containsSecretMaterial(
        [pr.title, pr.body, ...pr.files.map((f) => f.content)].join("\n"),
        [DEPLOYMENT_TOKEN, WEBHOOK_SECRET],
      ),
    ).toBe(false)

    // 2. Duplicate delivery ID is idempotent
    const duplicate = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.handleWebhookDelivery({
          signatureHeader: harness.github.sign(createdBody),
          rawBody: createdBody,
        }),
      ),
    )
    expect(Result.isSuccess(duplicate)).toBe(true)
    if (Result.isSuccess(duplicate)) {
      expect(duplicate.success.disposition).toBe("duplicate")
      expect(duplicate.success.pullRequest).toBeNull()
    }
    expect(harness.github.listPullRequests()).toHaveLength(1)

    // 3. Subsequent deliveries cannot mutate PRs; repeated owner prepare reuses it
    const updatedBody = JSON.stringify({
      deliveryId: "deliv-2",
      sentAt: "2026-11-23T12:05:00.000Z",
      host: "github",
      externalInstallationId: "gh-inst-42",
      repository: "example/bookings",
      action: "updated",
      repositories: ["example/bookings"],
      permissions: narrowPermissions,
    })
    const updated = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.handleWebhookDelivery({
          signatureHeader: harness.github.sign(updatedBody),
          rawBody: updatedBody,
        }),
      ),
    )
    expect(Result.isSuccess(updated)).toBe(true)
    if (Result.isSuccess(updated)) {
      expect(updated.success.pullRequest).toBeNull()
    }
    expect(harness.github.listPullRequests()).toHaveLength(1)
    expect(Result.isSuccess(await prepare())).toBe(true)
    expect(harness.github.listPullRequests()[0]?.updateCount).toBe(1)

    // 4. Invalid signature rejected
    const badSig = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.handleWebhookDelivery({
          signatureHeader: "sha256=" + "0".repeat(64),
          rawBody: updatedBody,
        }),
      ),
    )
    expect(Result.isFailure(badSig)).toBe(true)
    if (Result.isFailure(badSig)) {
      expect(badSig.failure).toMatchObject({ reason: "invalid-signature" })
    }

    // 5. Grant narrowing rejected explicitly without escalating
    const narrowedBody = JSON.stringify({
      deliveryId: "deliv-narrow",
      sentAt: "2026-11-23T12:06:00.000Z",
      host: "github",
      externalInstallationId: "gh-inst-42",
      repository: "example/bookings",
      action: "updated",
      repositories: ["example/bookings"],
      permissions: {
        contents: "read",
        pullRequests: "write",
        metadata: "read",
      },
    })
    const narrowed = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.handleWebhookDelivery({
          signatureHeader: harness.github.sign(narrowedBody),
          rawBody: narrowedBody,
        }),
      ),
    )
    expect(Result.isFailure(narrowed)).toBe(true)
    if (Result.isFailure(narrowed)) {
      expect(narrowed.failure).toMatchObject({ reason: "grant-narrowed" })
    }

    // 6. Excess PR writer authority (canMerge) rejected
    const escalatedBody = JSON.stringify({
      deliveryId: "deliv-escalate",
      sentAt: "2026-11-23T12:07:00.000Z",
      host: "github",
      externalInstallationId: "gh-inst-42",
      repository: "example/bookings",
      action: "updated",
      repositories: ["example/bookings"],
      permissions: { ...narrowPermissions, canMerge: true },
    })
    const escalated = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.handleWebhookDelivery({
          signatureHeader: harness.github.sign(escalatedBody),
          rawBody: escalatedBody,
        }),
      ),
    )
    expect(Result.isFailure(escalated)).toBe(true)
    if (Result.isFailure(escalated)) {
      expect(escalated.failure).toMatchObject({
        reason: "policy-escalation-rejected",
      })
    }

    // 7. Stale event rejected
    const staleBody = JSON.stringify({
      deliveryId: "deliv-stale",
      sentAt: "2026-11-23T11:55:00.000Z",
      host: "github",
      externalInstallationId: "gh-inst-42",
      repository: "example/bookings",
      action: "updated",
      repositories: ["example/bookings"],
      permissions: narrowPermissions,
    })
    const stale = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.handleWebhookDelivery({
          signatureHeader: harness.github.sign(staleBody),
          rawBody: staleBody,
        }),
      ),
    )
    expect(Result.isFailure(stale)).toBe(true)
    if (Result.isFailure(stale)) {
      expect(stale.failure).toMatchObject({ reason: "stale-event" })
    }

    // 8. Foreign repository attempt rejected
    const foreignRepoBody = JSON.stringify({
      deliveryId: "deliv-foreign",
      sentAt: "2026-11-23T12:08:00.000Z",
      host: "github",
      externalInstallationId: "gh-inst-42",
      repository: "other-org/foreign-repo",
      action: "created",
      repositories: ["other-org/foreign-repo"],
      permissions: narrowPermissions,
    })
    const foreignRepo = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.handleWebhookDelivery({
          signatureHeader: harness.github.sign(foreignRepoBody),
          rawBody: foreignRepoBody,
        }),
      ),
    )
    expect(Result.isFailure(foreignRepo)).toBe(true)
    if (Result.isFailure(foreignRepo)) {
      expect(foreignRepo.failure).toMatchObject({
        reason: "foreign-repository",
      })
    }

    // 9. Disposable readback verified using a separate diagnostic read identity
    const verified = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.verifyDisposableReadback(
          User({ userId: READER_ID, projectId: PROJECT_ID }),
          {
            projectId: PROJECT_ID,
            installationId,
            runId: RUN_ID,
            deploymentId: "deploy-1",
            artifactDigest: ARTIFACT_DIGEST,
            probeId: "bootstrap.probe",
          },
        ),
      ),
    )
    expect(Result.isSuccess(verified)).toBe(true)
    if (Result.isSuccess(verified)) {
      expect(verified.success.installation.status).toBe("active")
      expect(verified.success.installation.coldStartStatus).toBe(
        "pending-eligible-traffic",
      )
      expect(verified.success.verifiedEventIds).toEqual(["evt-1"])
    }

    // 10. Uninstall revokes the installation and ONLY its linked delegated grant family
    const uninstallBody = JSON.stringify({
      deliveryId: "deliv-uninstall",
      sentAt: "2026-11-23T12:10:00.000Z",
      host: "github",
      externalInstallationId: "gh-inst-42",
      repository: "example/bookings",
      action: "deleted",
      repositories: [],
      permissions: narrowPermissions,
    })
    const uninstalled = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.handleWebhookDelivery({
          signatureHeader: harness.github.sign(uninstallBody),
          rawBody: uninstallBody,
        }),
      ),
    )
    expect(Result.isSuccess(uninstalled)).toBe(true)
    if (Result.isSuccess(uninstalled)) {
      expect(uninstalled.success.disposition).toBe("revoked")
      expect(uninstalled.success.installation.status).toBe("revoked")
    }
    expect(harness.activeGrantFamilies.has("install-grant-family")).toBe(false)
    expect(harness.activeGrantFamilies.has("independent-grant-family")).toBe(
      true,
    )

    // Subsequent PR writes and deliveries are rejected after uninstall
    const afterUninstallBody = JSON.stringify({
      deliveryId: "deliv-after-uninstall",
      sentAt: "2026-11-23T12:11:00.000Z",
      host: "github",
      externalInstallationId: "gh-inst-42",
      repository: "example/bookings",
      action: "updated",
      repositories: ["example/bookings"],
      permissions: narrowPermissions,
    })
    const afterUninstall = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.handleWebhookDelivery({
          signatureHeader: harness.github.sign(afterUninstallBody),
          rawBody: afterUninstallBody,
        }),
      ),
    )
    expect(Result.isFailure(afterUninstall)).toBe(true)
    if (Result.isFailure(afterUninstall)) {
      expect(afterUninstall.failure).toMatchObject({
        reason: "installation-revoked",
      })
    }
  })

  it("rejects disposable readback when observation namespaces exceed policy or reader is unauthorized", async () => {
    const violatingHarness = makeHarness({
      observations: [
        {
          binding: {
            status: "bound",
            revision: SOURCE_REVISION,
            manifestDigest: MANIFEST_DIGEST,
            behaviorId: "booking.reschedule",
            behaviorRevision: "1",
            environment: "production",
          },
          observation: {
            kind: "observation",
            probe: {
              bindingId: BINDING_ID,
              deploymentId: "deploy-1",
              artifactDigest: ARTIFACT_DIGEST,
              probeId: "bootstrap.probe",
            },
            references: [
              {
                kind: "entity",
                namespace: "unapproved.pii",
                digest: `hmac-sha256:${"e".repeat(64)}`,
              },
            ],
          },
        },
      ],
    })
    const connected = await violatingHarness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.connect(OWNER_ID, {
          projectId: PROJECT_ID,
          host: "github",
          runtime: "node",
          repository: "example/bookings",
          service: "worker",
          environment: "production",
          externalInstallationId: "gh-inst-42",
          policy,
        }),
      ),
    )
    expect(Result.isSuccess(connected)).toBe(true)
    if (Result.isFailure(connected)) {
      return
    }

    const policyRejected = await violatingHarness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.verifyDisposableReadback(
          User({ userId: READER_ID, projectId: PROJECT_ID }),
          {
            projectId: PROJECT_ID,
            installationId: connected.success.installation.id,
            runId: RUN_ID,
            deploymentId: "deploy-1",
            artifactDigest: ARTIFACT_DIGEST,
            probeId: "bootstrap.probe",
          },
        ),
      ),
    )
    expect(Result.isFailure(policyRejected)).toBe(true)
    if (Result.isFailure(policyRejected)) {
      expect(policyRejected.failure).toMatchObject({
        reason: "verification-failed",
      })
    }

    const unauthorizedHarness = makeHarness({ readerAuthorized: false })
    const unauthConnected = await unauthorizedHarness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.connect(OWNER_ID, {
          projectId: PROJECT_ID,
          host: "github",
          runtime: "node",
          repository: "example/bookings",
          service: "worker",
          environment: "production",
          externalInstallationId: "gh-inst-42",
          policy,
        }),
      ),
    )
    expect(Result.isSuccess(unauthConnected)).toBe(true)
    if (Result.isFailure(unauthConnected)) {
      return
    }
    const denied = await unauthorizedHarness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.verifyDisposableReadback(
          User({ userId: "denied-user", projectId: PROJECT_ID }),
          {
            projectId: PROJECT_ID,
            installationId: unauthConnected.success.installation.id,
            runId: RUN_ID,
            deploymentId: "deploy-1",
            artifactDigest: ARTIFACT_DIGEST,
            probeId: "bootstrap.probe",
          },
        ),
      ),
    )
    expect(Result.isFailure(denied)).toBe(true)
    if (Result.isFailure(denied)) {
      expect(denied.failure).toBeInstanceOf(Unauthorized)
    }
  })

  it("stores one pull request from the local host and refuses a second installation write after revocation", async () => {
    const harness = makeHarness()
    const connected = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.connect(OWNER_ID, {
          projectId: PROJECT_ID,
          host: "github",
          runtime: "node",
          repository: "example/bookings",
          service: "worker",
          environment: "production",
          externalInstallationId: "gh-inst-42",
          policy,
        }),
      ),
    )
    expect(Result.isSuccess(connected)).toBe(true)
    if (Result.isFailure(connected)) {
      return
    }
    const installationId = connected.success.installation.id
    const prepare = (userId: string) =>
      harness.run(
        Effect.flatMap(RepositoryInstallations, (service) =>
          service.prepareBootstrapPr(userId, {
            projectId: PROJECT_ID,
            installationId,
            apiOrigin: "https://api.flowmark.test",
            permissions: narrowPermissions,
          }),
        ),
      )
    const opened = await prepare(OWNER_ID)
    expect(Result.isSuccess(opened)).toBe(true)
    if (Result.isFailure(opened)) {
      return
    }
    expect(opened.success.status).toBe("opened")
    if (opened.success.status !== "opened") {
      return
    }
    expect(opened.success.installation.bootstrapPr?.url).toBe(
      opened.success.pullRequest.url,
    )
    expect(
      opened.success.plan.files
        .map((file) => file.content)
        .join("\n")
        .includes(connected.success.deploymentToken),
    ).toBe(false)
    const repeated = await prepare(OWNER_ID)
    expect(Result.isSuccess(repeated)).toBe(true)
    if (Result.isFailure(repeated) || repeated.success.status !== "opened") {
      return
    }
    expect(repeated.success.pullRequest.number).toBe(
      opened.success.pullRequest.number,
    )
    expect(harness.github.listPullRequests()).toHaveLength(1)

    const stranger = await prepare("stranger-user")
    expect(Result.isFailure(stranger)).toBe(true)
    if (Result.isFailure(stranger)) {
      expect(stranger.failure).toBeInstanceOf(Unauthorized)
    }

    const revoked = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.revoke(OWNER_ID, {
          projectId: PROJECT_ID,
          installationId,
        }),
      ),
    )
    expect(Result.isSuccess(revoked)).toBe(true)
    const afterRevoke = await prepare(OWNER_ID)
    expect(Result.isFailure(afterRevoke)).toBe(true)
    if (Result.isFailure(afterRevoke)) {
      expect(afterRevoke.failure).toMatchObject({
        reason: "installation-revoked",
      })
    }
    expect(harness.github.listPullRequests()).toHaveLength(1)
  })

  it.each(["unconfigured", "runtime"] as const)(
    "returns the bootstrap files and no pull request when the host is unconfigured",
    async (host) => {
      const harness = makeHarness({ host })
      const connected = await harness.run(
        Effect.flatMap(RepositoryInstallations, (service) =>
          service.connect(OWNER_ID, {
            projectId: PROJECT_ID,
            host: "github",
            runtime: "node",
            repository: "example/bookings",
            service: "worker",
            environment: "production",
            externalInstallationId: "gh-inst-42",
            policy,
          }),
        ),
      )
      expect(Result.isSuccess(connected)).toBe(true)
      if (Result.isFailure(connected)) {
        return
      }
      const prepared = await harness.run(
        Effect.flatMap(RepositoryInstallations, (service) =>
          service.prepareBootstrapPr(OWNER_ID, {
            projectId: PROJECT_ID,
            installationId: connected.success.installation.id,
            apiOrigin: "https://api.flowmark.test",
            permissions: narrowPermissions,
          }),
        ),
      )
      expect(Result.isSuccess(prepared)).toBe(true)
      if (Result.isFailure(prepared)) {
        return
      }
      expect(prepared.success.status).toBe("pr-not-opened")
      if (prepared.success.status !== "pr-not-opened") {
        return
      }
      expect(prepared.success.installation.bootstrapPr).toBeNull()
      expect(prepared.success.plan.files.length).toBeGreaterThan(0)
      expect(prepared.success.reason).toBe("host-unconfigured")
      expect(
        prepared.success.plan.files
          .map((file) => file.content)
          .join("\n")
          .includes(connected.success.deploymentToken),
      ).toBe(false)
    },
  )

  it("reopens the safe setup plan without a token, writer call, or reconnect", async () => {
    const harness = makeHarness({ host: "unconfigured" })
    const connected = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.connect(OWNER_ID, {
          projectId: PROJECT_ID,
          host: "github",
          runtime: "node",
          repository: "example/bookings",
          service: "worker",
          environment: "production",
          externalInstallationId: "gh-inst-42",
          policy,
        }),
      ),
    )
    expect(Result.isSuccess(connected)).toBe(true)
    if (Result.isFailure(connected)) {
      return
    }
    const { installation, deploymentToken } = connected.success
    const readPlan = () =>
      harness.run(
        Effect.flatMap(RepositoryInstallations, (service) =>
          service.readBootstrapPlan(OWNER_ID, {
            projectId: PROJECT_ID,
            installationId: installation.id,
            generation: installation.generation,
            apiOrigin: "https://api.flowmark.test",
          }),
        ),
      )
    const first = await readPlan()
    const second = await readPlan()
    expect(Result.isSuccess(first)).toBe(true)
    expect(Result.isSuccess(second)).toBe(true)
    if (Result.isFailure(first) || Result.isFailure(second)) {
      return
    }
    expect(first.success.handoff).toBe("plan-only")
    expect(first.success.plan.body).toContain(
      "Select the path the installed SDK supports",
    )
    expect(first.success.plan.body).toContain("First bound question")
    expect(second.success.plan.body).toBe(first.success.plan.body)
    expect(second.success.installation.generation).toBe(installation.generation)
    expect(second.success.installation.repository).toBe(installation.repository)
    expect(second.success.installation.bindingId).toBe(installation.bindingId)
    expect(JSON.stringify(first.success)).not.toContain(deploymentToken)
    expect(harness.github.listPullRequests()).toHaveLength(0)
    const stale = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.readBootstrapPlan(OWNER_ID, {
          projectId: PROJECT_ID,
          installationId: installation.id,
          generation: "00000000-0000-4000-8000-000000000099",
          apiOrigin: "https://api.flowmark.test",
        }),
      ),
    )
    expect(Result.isFailure(stale)).toBe(true)
    if (Result.isFailure(stale)) {
      expect(stale.failure).toMatchObject({ reason: "generation-changed" })
    }
    await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.revoke(OWNER_ID, {
          projectId: PROJECT_ID,
          installationId: installation.id,
        }),
      ),
    )
    const revoked = await readPlan()
    expect(Result.isFailure(revoked)).toBe(true)
    if (Result.isFailure(revoked)) {
      expect(revoked.failure).toMatchObject({ reason: "installation-revoked" })
      expect(JSON.stringify(revoked.failure)).not.toContain("install.json")
    }
  })

  it("rejects a secret-bearing bootstrap plan before opening a pull request", async () => {
    const harness = makeHarness()
    const connected = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.connect(OWNER_ID, {
          projectId: PROJECT_ID,
          host: "github",
          runtime: "node",
          repository: "example/bookings",
          service: "worker",
          environment: "production",
          externalInstallationId: "gh-inst-42",
          policy,
        }),
      ),
    )
    expect(Result.isSuccess(connected)).toBe(true)
    if (Result.isFailure(connected)) {
      return
    }
    const leaked = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.prepareBootstrapPr(OWNER_ID, {
          projectId: PROJECT_ID,
          installationId: connected.success.installation.id,
          apiOrigin: `https://example.com/fmd_${"ab".repeat(16)}`,
          permissions: narrowPermissions,
        }),
      ),
    )
    expect(Result.isFailure(leaked)).toBe(true)
    if (Result.isFailure(leaked)) {
      expect(leaked.failure).toMatchObject({ reason: "secret-leak-blocked" })
    }
    expect(harness.github.listPullRequests()).toHaveLength(0)
  })

  it("stores no pull request when the repository host rejects the write", async () => {
    const harness = makeHarness({ host: "write-fails" })
    const connected = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.connect(OWNER_ID, {
          projectId: PROJECT_ID,
          host: "github",
          runtime: "node",
          repository: "example/bookings",
          service: "worker",
          environment: "production",
          externalInstallationId: "gh-inst-42",
          policy,
        }),
      ),
    )
    expect(Result.isSuccess(connected)).toBe(true)
    if (Result.isFailure(connected)) {
      return
    }
    const failed = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.prepareBootstrapPr(OWNER_ID, {
          projectId: PROJECT_ID,
          installationId: connected.success.installation.id,
          apiOrigin: "https://api.flowmark.test",
          permissions: narrowPermissions,
        }),
      ),
    )
    expect(Result.isFailure(failed)).toBe(true)
    const stored = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.get(OWNER_ID, PROJECT_ID, connected.success.installation.id),
      ),
    )
    expect(Result.isSuccess(stored)).toBe(true)
    if (Result.isSuccess(stored)) {
      expect(stored.success.bootstrapPr).toBeNull()
    }
  })
})

it("a signed lifecycle event cannot enable the runtime bootstrap writer", async () => {
  const harness = makeHarness({ host: "runtime" })
  const connected = await harness.run(
    Effect.flatMap(RepositoryInstallations, (service) =>
      service.connect(OWNER_ID, {
        projectId: PROJECT_ID,
        host: "github",
        runtime: "node",
        repository: "example/bookings",
        service: "worker",
        environment: "production",
        externalInstallationId: "gh-inst-42",
        policy,
      }),
    ),
  )
  expect(Result.isSuccess(connected)).toBe(true)
  const fetch = vi.fn()
  vi.stubGlobal("fetch", fetch)
  try {
    const body = JSON.stringify({
      deliveryId: "runtime-delivery",
      sentAt: "2026-11-23T10:00:00.000Z",
      host: "github",
      externalInstallationId: "gh-inst-42",
      repository: "example/bookings",
      action: "created",
      repositories: ["example/bookings"],
      permissions: narrowPermissions,
    })
    const result = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.handleWebhookDelivery({
          signatureHeader: harness.github.sign(body),
          rawBody: body,
        }),
      ),
    )
    expect(Result.isSuccess(result)).toBe(true)
    if (Result.isSuccess(result)) {
      expect(result.success.pullRequest).toBeNull()
    }
    expect(fetch).not.toHaveBeenCalled()
    expect(harness.github.listPullRequests()).toHaveLength(0)
  } finally {
    vi.unstubAllGlobals()
  }
})

it.each(["revoke", "reconnect"] as const)(
  "rejects verification when %s commits after the evidence read",
  async (action) => {
    const entered = Deferred.makeUnsafe<void>()
    const resume = Deferred.makeUnsafe<void>()
    const harness = makeHarness({
      beforeVerification: Deferred.succeed(entered, undefined).pipe(
        Effect.andThen(Deferred.await(resume)),
      ),
    })
    const input = {
      projectId: PROJECT_ID,
      host: "github",
      runtime: "node",
      repository: "example/bookings",
      service: "worker",
      environment: "production",
      externalInstallationId: "gh-inst-42",
      policy,
    }
    const connected = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.connect(OWNER_ID, input),
      ),
    )
    expect(Result.isSuccess(connected)).toBe(true)
    if (Result.isFailure(connected)) {
      throw new Error("Fixture connection failed")
    }
    const installationId = connected.success.installation.id
    const verifying = harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.verifyDisposableReadback(
          User({ userId: READER_ID, projectId: PROJECT_ID }),
          {
            projectId: PROJECT_ID,
            installationId,
            runId: RUN_ID,
            deploymentId: "deploy-1",
            artifactDigest: ARTIFACT_DIGEST,
            probeId: "bootstrap.probe",
          },
        ),
      ),
    )
    await Effect.runPromise(Deferred.await(entered))
    const changed = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        action === "revoke"
          ? service
              .revoke(OWNER_ID, { projectId: PROJECT_ID, installationId })
              .pipe(Effect.asVoid)
          : service.connect(OWNER_ID, input).pipe(Effect.asVoid),
      ),
    )
    expect(Result.isSuccess(changed)).toBe(true)
    await Effect.runPromise(Deferred.succeed(resume, undefined))
    const result = await verifying
    expect(Result.isFailure(result)).toBe(true)
    if (Result.isFailure(result)) {
      expect(result.failure).toMatchObject({ reason: "verification-failed" })
    }
  },
)

describe("native GitHub installation deliveries", () => {
  const repository = { id: 101, full_name: "example/bookings", private: true }
  const installation = {
    id: 42,
    updated_at: "2026-11-01T00:00:00Z",
    permissions: { contents: "write" },
  }
  const cases = [
    {
      name: "created",
      eventHeader: "installation",
      body: { action: "created", installation, repositories: [repository] },
      repositories: [repository.full_name],
      revoke: false,
    },
    {
      name: "uninstall",
      eventHeader: "installation",
      body: { action: "deleted", installation },
      repositories: null,
      revoke: true,
    },
    {
      name: "suspend",
      eventHeader: "installation",
      body: { action: "suspend", installation },
      repositories: null,
      revoke: true,
    },
    {
      name: "repository removal",
      eventHeader: "installation_repositories",
      body: {
        action: "removed",
        installation,
        repository_selection: "selected",
        repositories_added: [],
        repositories_removed: [repository],
      },
      repositories: [repository.full_name],
      revoke: true,
    },
    {
      name: "repository addition",
      eventHeader: "installation_repositories",
      body: {
        action: "added",
        installation,
        repository_selection: "selected",
        repositories_added: [repository],
        repositories_removed: [],
      },
      repositories: [repository.full_name],
      revoke: false,
    },
  ]
  it.each(cases)(
    "authenticates and adapts $name without repository writes or fabricated timestamps",
    async ({ eventHeader, body, repositories, revoke }) => {
      const harness = makeHarness()
      const rawBody = JSON.stringify(body)
      const result = await harness.run(
        RepositoryInstallations.use((service) =>
          service.handleNativeWebhookDelivery({
            rawBody: new TextEncoder().encode(rawBody),
            signatureHeader: harness.github.sign(rawBody),
            eventHeader,
            deliveryHeader: "provider-delivery-1",
          }),
        ),
      )
      expect(Result.isSuccess(result)).toBe(true)
      expect(harness.nativeDeliveries).toEqual([
        expect.objectContaining({
          host: "github",
          externalInstallationId: "42",
          repositories,
          revoke,
          deliveryId: "provider-delivery-1",
          sentAt: null,
        }),
      ])
      expect(harness.github.listPullRequests()).toEqual([])
    },
  )
  it.each([
    {
      name: "invalid signature before JSON decoding",
      eventHeader: "installation",
      rawBody: "not-json",
      signature: "sha256=bad",
      deliveryHeader: "delivery-1",
    },
    {
      name: "missing event header",
      eventHeader: null,
      rawBody: JSON.stringify(cases[0].body),
      deliveryHeader: "delivery-1",
    },
    {
      name: "missing delivery header",
      eventHeader: "installation",
      rawBody: JSON.stringify(cases[0].body),
      deliveryHeader: null,
    },
    {
      name: "unsupported event",
      eventHeader: "push",
      rawBody: JSON.stringify(cases[0].body),
      deliveryHeader: "delivery-1",
    },
    {
      name: "unsupported unsuspend",
      eventHeader: "installation",
      rawBody: JSON.stringify({ action: "unsuspend", installation }),
      deliveryHeader: "delivery-1",
    },
    {
      name: "unsafe provider ID",
      eventHeader: "installation",
      rawBody: JSON.stringify({ action: "deleted", installation: { id: -1 } }),
      deliveryHeader: "delivery-1",
    },
    {
      name: "unresolvable empty removal",
      eventHeader: "installation_repositories",
      rawBody: JSON.stringify({
        action: "removed",
        installation,
        repository_selection: "selected",
        repositories_added: [],
        repositories_removed: [],
      }),
      deliveryHeader: "delivery-1",
    },
    {
      name: "legacy fixture over HTTP",
      eventHeader: "installation",
      rawBody: JSON.stringify({
        host: "github",
        action: "deleted",
        externalInstallationId: "42",
        repository: "example/bookings",
        deliveryId: "spoof",
        sentAt: "2026-11-23T00:00:00Z",
      }),
      deliveryHeader: "delivery-1",
    },
  ])(
    "rejects $name before persistence",
    async ({ eventHeader, rawBody, deliveryHeader, ...options }) => {
      const harness = makeHarness()
      const result = await harness.run(
        RepositoryInstallations.use((service) =>
          service.handleNativeWebhookDelivery({
            rawBody: new TextEncoder().encode(rawBody),
            eventHeader,
            deliveryHeader,
            signatureHeader:
              "signature" in options
                ? (options.signature ?? null)
                : harness.github.sign(rawBody),
          }),
        ),
      )
      expect(Result.isFailure(result)).toBe(true)
      if (Result.isFailure(result) && "signature" in options) {
        expect(result.failure).toMatchObject({ reason: "invalid-signature" })
      }
      expect(harness.nativeDeliveries).toEqual([])
      expect(harness.github.listPullRequests()).toEqual([])
    },
  )
})

it("authenticates original bytes before UTF-8 replacement or JSON adaptation", async () => {
  const harness = makeHarness()
  const signedText = JSON.stringify({
    action: "deleted",
    installation: { id: 42 },
    note: "\ufffd",
  })
  const signedBytes = Buffer.from(signedText)
  const position = signedBytes.indexOf(Buffer.from("\ufffd"))
  const changedBytes = Buffer.concat([
    signedBytes.subarray(0, position),
    Buffer.from([0xff]),
    signedBytes.subarray(position + 3),
  ])
  expect(new TextDecoder().decode(changedBytes)).toBe(signedText)
  const result = await harness.run(
    RepositoryInstallations.use((service) =>
      service.handleNativeWebhookDelivery({
        rawBody: changedBytes,
        signatureHeader: harness.github.sign(signedText),
        eventHeader: "installation",
        deliveryHeader: "byte-tampering",
      }),
    ),
  )
  expect(Result.isFailure(result)).toBe(true)
  if (Result.isFailure(result)) {
    expect(result.failure).toMatchObject({ reason: "invalid-signature" })
  }
  expect(harness.nativeDeliveries).toEqual([])
})

const recoveryConnection = {
  projectId: PROJECT_ID,
  host: "github",
  runtime: "node",
  repository: "example/bookings",
  service: "worker",
  environment: "production",
  externalInstallationId: "gh-inst-42",
  policy,
}
const connectRecovery = async (harness: ReturnType<typeof makeHarness>) => {
  const result = await harness.run(
    RepositoryInstallations.use((service) =>
      service.connect(OWNER_ID, recoveryConnection),
    ),
  )
  if (Result.isFailure(result)) {
    throw new Error("Recovery fixture connection failed")
  }
  return result.success.installation.id
}
const prepareRecovery = (
  harness: ReturnType<typeof makeHarness>,
  installationId: string,
) =>
  harness.run(
    RepositoryInstallations.use((service) =>
      service.prepareBootstrapPr(OWNER_ID, {
        projectId: PROJECT_ID,
        installationId,
        apiOrigin: "https://api.flowmark.test",
        permissions: narrowPermissions,
      }),
    ),
  )

describe("owner-controlled bootstrap recovery", () => {
  it.each(["branch", "partial-file", "files", "pull-request"] as const)(
    "recovers after %s interruption without duplicate provider work",
    async (stage) => {
      const failure = Effect.fail(
        new RepositoryInstallationRejected({
          reason: "verification-failed",
          detail: "Synthetic provider interruption.",
        }),
      )
      const hook =
        stage === "partial-file"
          ? Effect.sync(() =>
              harness.github.editFile(
                "example/bookings",
                "flowmark/connect-worker-production",
                ".flowmark/install.json",
                "partially updated file",
              ),
            ).pipe(Effect.andThen(failure))
          : failure
      const hookName =
        stage === "files"
          ? "afterFilesCommitted"
          : stage === "pull-request"
            ? "afterPullRequestCreated"
            : "afterBranchCreated"
      const original = "# Owner policy\nKeep these engineering constraints.  \n"
      const harness: ReturnType<typeof makeHarness> = makeHarness({
        provider: {
          repositoryFiles: new Map([
            ["example/bookings", new Map([["AGENTS.md", original]])],
          ]),
          [hookName]: hook,
        },
      })
      const id = await connectRecovery(harness)
      expect(Result.isFailure(await prepareRecovery(harness, id))).toBe(true)
      expect(harness.storedInstallation(id)?.prUrl).toBeNull()
      expect(harness.github.listPullRequests()).toHaveLength(
        stage === "pull-request" ? 1 : 0,
      )
      const retried = await prepareRecovery(harness, id)
      expect(Result.isSuccess(retried)).toBe(true)
      if (Result.isFailure(retried) || retried.success.status !== "opened") {
        throw new Error("Recovery fixture did not complete")
      }
      expect(harness.github.listBranches()).toHaveLength(1)
      expect(harness.github.listPullRequests()).toHaveLength(1)
      expect(harness.github.listPullRequests()[0].updateCount).toBe(1)
      expect(harness.storedInstallation(id)?.prUrl).toBe(
        retried.success.pullRequest.url,
      )
      expect(
        harness.github
          .readFile(
            "example/bookings",
            "flowmark/connect-worker-production",
            "AGENTS.md",
          )
          ?.startsWith(original),
      ).toBe(true)
      expect(Result.isSuccess(await prepareRecovery(harness, id))).toBe(true)
      expect(harness.github.listPullRequests()[0].updateCount).toBe(1)
    },
  )

  it("recovers a provider-confirmed PR after final persistence fails", async () => {
    let fail = true
    const beforePrRecord = Effect.suspend(() => {
      if (fail) {
        fail = false
        return Effect.fail(
          new PersistenceError({
            operation: "record-pr",
            cause: "Synthetic persistence failure",
          }),
        )
      }
      return Effect.void
    })
    const harness = makeHarness({ beforePrRecord })
    const id = await connectRecovery(harness)
    expect(Result.isFailure(await prepareRecovery(harness, id))).toBe(true)
    const provider = harness.github.listPullRequests()[0]
    expect(provider).toBeDefined()
    expect(harness.storedInstallation(id)?.prUrl).toBeNull()
    expect(Result.isSuccess(await prepareRecovery(harness, id))).toBe(true)
    expect(harness.storedInstallation(id)?.prUrl).toBe(provider.url)
    expect(harness.github.listPullRequests()).toHaveLength(1)
    expect(harness.github.listPullRequests()[0].headSha).toBe(provider.headSha)
    expect(harness.github.listPullRequests()[0].updateCount).toBe(1)
  })

  it("reconciles concurrent confirmations to one branch and PR", async () => {
    const entered = Deferred.makeUnsafe<void>()
    const resume = Deferred.makeUnsafe<void>()
    const harness = makeHarness({
      provider: {
        afterPullRequestCreated: Deferred.succeed(entered, undefined).pipe(
          Effect.andThen(Deferred.await(resume)),
        ),
      },
    })
    const id = await connectRecovery(harness)
    const first = prepareRecovery(harness, id)
    await Effect.runPromise(Deferred.await(entered))
    expect(Result.isSuccess(await prepareRecovery(harness, id))).toBe(true)
    await Effect.runPromise(Deferred.succeed(resume, undefined))
    expect(Result.isSuccess(await first)).toBe(true)
    expect(harness.github.listBranches()).toHaveLength(1)
    expect(harness.github.listPullRequests()).toHaveLength(1)
    expect(harness.github.listPullRequests()[0].updateCount).toBe(1)
  })

  it.each([
    ["beforeInstructionWrite", "revoke"],
    ["afterFilesCommitted", "revoke"],
    ["afterPullRequestCreated", "revoke"],
    ["beforeInstructionWrite", "reconnect"],
    ["afterFilesCommitted", "reconnect"],
    ["afterPullRequestCreated", "reconnect"],
    ["beforeInstructionWrite", "unauthorize"],
    ["afterFilesCommitted", "unauthorize"],
    ["afterPullRequestCreated", "unauthorize"],
  ] as const)(
    "stops at %s if %s changes current authority",
    async (hookName, action) => {
      const entered = Deferred.makeUnsafe<void>()
      const resume = Deferred.makeUnsafe<void>()
      let authorized = true
      const harness = makeHarness({
        ownerAuthorized: () => authorized,
        provider: {
          [hookName]: Deferred.succeed(entered, undefined).pipe(
            Effect.andThen(Deferred.await(resume)),
          ),
        },
      })
      const id = await connectRecovery(harness)
      const pending = prepareRecovery(harness, id)
      await Effect.runPromise(Deferred.await(entered))
      if (action === "unauthorize") {
        authorized = false
      } else if (action === "revoke") {
        await harness.run(
          RepositoryInstallations.use((service) =>
            service.revoke(OWNER_ID, {
              projectId: PROJECT_ID,
              installationId: id,
            }),
          ),
        )
      } else {
        await connectRecovery(harness)
      }
      await Effect.runPromise(Deferred.succeed(resume, undefined))
      const result = await pending
      expect(Result.isFailure(result)).toBe(true)
      if (Result.isFailure(result)) {
        if (action === "unauthorize") {
          expect(result.failure).toBeInstanceOf(Unauthorized)
        } else {
          expect(result.failure).toMatchObject({
            reason: "installation-revoked",
          })
        }
      }
      expect(harness.storedInstallation(id)?.prUrl).toBeNull()
      expect(harness.github.listPullRequests()).toHaveLength(
        hookName === "afterPullRequestCreated" ? 1 : 0,
      )
      if (hookName === "beforeInstructionWrite") {
        expect(
          harness.github.readFile(
            "example/bookings",
            "flowmark/connect-worker-production",
            ".flowmark/install.json",
          ),
        ).toBeNull()
      }
      if (action !== "reconnect") {
        expect(Result.isFailure(await prepareRecovery(harness, id))).toBe(true)
      }
    },
  )
})

it("a duplicate lifecycle receipt neither masks pending owner work nor retries a provider write", async () => {
  const harness = makeHarness({
    provider: {
      afterBranchCreated: Effect.fail(
        new RepositoryInstallationRejected({
          reason: "verification-failed",
          detail: "Synthetic interruption after branch creation.",
        }),
      ),
    },
  })
  const id = await connectRecovery(harness)
  const rawBody = JSON.stringify({
    deliveryId: "recovery-receipt",
    sentAt: "2026-11-30T00:00:00Z",
    host: "github",
    externalInstallationId: "gh-inst-42",
    repository: "example/bookings",
    action: "created",
    repositories: ["example/bookings"],
    permissions: narrowPermissions,
  })
  const deliver = () =>
    harness.run(
      RepositoryInstallations.use((service) =>
        service.handleWebhookDelivery({
          signatureHeader: harness.github.sign(rawBody),
          rawBody,
        }),
      ),
    )
  expect(Result.isSuccess(await deliver())).toBe(true)
  expect(harness.github.listBranches()).toEqual([])
  expect(Result.isFailure(await prepareRecovery(harness, id))).toBe(true)
  const duplicate = await deliver()
  expect(Result.isSuccess(duplicate)).toBe(true)
  if (Result.isSuccess(duplicate)) {
    expect(duplicate.success).toMatchObject({
      disposition: "duplicate",
      pullRequest: null,
    })
  }
  expect(harness.github.listBranches()).toHaveLength(1)
  expect(harness.github.listPullRequests()).toEqual([])
  expect(harness.storedInstallation(id)?.prUrl).toBeNull()
  expect(Result.isSuccess(await prepareRecovery(harness, id))).toBe(true)
  expect(harness.github.listPullRequests()).toHaveLength(1)
})

it("does not record completion if owner authority is denied after the last API check", async () => {
  let authorized = true
  const harness = makeHarness({
    ownerAuthorized: () => authorized,
    beforePrRecord: Effect.sync(() => {
      authorized = false
    }),
  })
  const id = await connectRecovery(harness)
  const result = await prepareRecovery(harness, id)
  expect(Result.isFailure(result)).toBe(true)
  expect(harness.github.listPullRequests()).toHaveLength(1)
  expect(harness.storedInstallation(id)?.prUrl).toBeNull()
})

describe("semantic installation verification", () => {
  it.each(["empty", "wrong", "correct", "loss"] as const)(
    "checks the required reference: %s",
    async (variant) => {
      const requiredReference = {
        kind: "change" as const,
        namespace: "reschedule",
        digest: `hmac-sha256:${"f".repeat(64)}`,
      }
      const harness = makeHarness({
        observations: [
          {
            binding: {
              status: "bound",
              revision: SOURCE_REVISION,
              manifestDigest: MANIFEST_DIGEST,
              behaviorId: "booking.reschedule",
              behaviorRevision: "1",
              environment: "production",
            },
            observation:
              variant === "loss"
                ? {
                    kind: "loss",
                    count: 1,
                    probe: {
                      bindingId: BINDING_ID,
                      deploymentId: "deploy-1",
                      artifactDigest: ARTIFACT_DIGEST,
                      probeId: "bootstrap.probe",
                    },
                  }
                : {
                    kind: "observation",
                    probe: {
                      bindingId: BINDING_ID,
                      deploymentId: "deploy-1",
                      artifactDigest: ARTIFACT_DIGEST,
                      probeId: "bootstrap.probe",
                    },
                    references:
                      variant === "empty"
                        ? []
                        : [
                            {
                              ...requiredReference,
                              digest:
                                variant === "wrong"
                                  ? `hmac-sha256:${"e".repeat(64)}`
                                  : requiredReference.digest,
                            },
                          ],
                  },
          },
        ],
      })
      const connected = await harness.run(
        Effect.flatMap(RepositoryInstallations, (service) =>
          service.connect(OWNER_ID, {
            projectId: PROJECT_ID,
            host: "github",
            runtime: "node",
            repository: "example/bookings",
            service: "worker",
            environment: "production",
            externalInstallationId: "gh-inst-42",
            policy,
          }),
        ),
      )
      expect(Result.isSuccess(connected)).toBe(true)
      if (Result.isFailure(connected)) {
        return
      }
      const verified = await harness.run(
        Effect.flatMap(RepositoryInstallations, (service) =>
          service.verifyDisposableReadback(
            User({ userId: READER_ID, projectId: PROJECT_ID }),
            {
              projectId: PROJECT_ID,
              installationId: connected.success.installation.id,
              runId: RUN_ID,
              deploymentId: "deploy-1",
              artifactDigest: ARTIFACT_DIGEST,
              probeId: "bootstrap.probe",
              requiredReference,
            },
          ),
        ),
      )
      expect(Result.isSuccess(verified)).toBe(variant === "correct")
      if (Result.isFailure(verified)) {
        expect(verified.failure).toMatchObject({
          reason: "verification-failed",
        })
      }
    },
  )
})

describe("coverage handoff reopen", () => {
  it("shows a computed selection without recording it", async () => {
    const harness = makeHarness()
    const connected = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.connect(OWNER_ID, {
          projectId: PROJECT_ID,
          host: "github",
          runtime: "node",
          repository: "example/bookings",
          service: "worker",
          environment: "production",
          externalInstallationId: "gh-inst-42",
          policy,
        }),
      ),
    )
    expect(Result.isSuccess(connected)).toBe(true)
    if (Result.isFailure(connected)) {
      return
    }
    const handle = sealCoverageHandoff("coverage-secret", {
      version: 1,
      projectId: PROJECT_ID,
      questionId: "booking.receipt-link",
      questionRevision: 2,
      environment: "production",
      window: {
        start: "2026-11-01T00:00:00.000Z",
        end: "2026-11-02T00:00:00.000Z",
      },
      bindingId: connected.success.installation.bindingId,
      asOf: Date.now(),
    })
    const opened = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.openCoverageHandoff(OWNER_ID, "coverage-secret", {
          projectId: PROJECT_ID,
          handle,
        }),
      ),
    )
    expect(Result.isSuccess(opened)).toBe(true)
    if (Result.isFailure(opened)) {
      return
    }
    expect(opened.success).toMatchObject({
      status: "computed",
      recorded: false,
      saved: null,
      scope: { questionId: "booking.receipt-link" },
    })
    const denied = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.openCoverageHandoff(READER_ID, "coverage-secret", {
          projectId: PROJECT_ID,
          handle,
        }),
      ),
    )
    expect(Result.isSuccess(denied)).toBe(true)
    if (Result.isSuccess(denied)) {
      expect(denied.success).toEqual({ status: "unavailable" })
    }
    const foreign = await harness.run(
      Effect.flatMap(RepositoryInstallations, (service) =>
        service.openCoverageHandoff(OWNER_ID, "coverage-secret", {
          projectId: PROJECT_ID,
          handle,
          questionId: "other.question",
        }),
      ),
    )
    expect(Result.isSuccess(foreign)).toBe(true)
    if (Result.isSuccess(foreign)) {
      expect(foreign.success).toEqual({ status: "unavailable" })
    }
  })
})
