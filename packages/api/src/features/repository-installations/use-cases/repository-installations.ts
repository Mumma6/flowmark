import { createHash, randomBytes } from "node:crypto"
import {
  RepositoryInstallationBootstrapInputSchema,
  RepositoryInstallationPlanReadSchema,
  RepositoryInstallationCreateSchema,
  RepositoryInstallationEventSchema,
  RepositoryInstallationRevokeSchema,
  RepositoryInstallationVerifyReadbackSchema,
  RuntimeProbeReferenceSchema,
  buildNodeBootstrapPrPlan,
  containsSecretMaterial,
  describeColdStartState,
  evaluateWriterPermissions,
  type BootstrapPullRequestPlan,
  type RepositoryCollectionPolicy,
} from "@flowmarkdev/core"
import type { StoredRepositoryInstallation } from "@flowmark/db/persistence"
import {
  Array,
  Context,
  Effect,
  Layer,
  Match,
  Option,
  Result,
  Schema,
} from "effect"
import { InvalidInput, Unauthorized } from "../../../errors.js"
import { AuthorizeProject } from "../../project-access/use-cases/authorize-project.js"
import {
  User,
  type ProjectReader,
} from "../../workflows/models/project-reader.js"
import {
  StoredCoverageInputSchema,
  assessCoverage,
} from "../../workflows/use-cases/assess-coverage.js"
import {
  OpenCoverageHandoffInput,
  openCoverageHandoff,
} from "../../workflows/use-cases/coverage-handoff.js"
import { GetProjectWorkflowData } from "../../workflows/use-cases/get-project-workflow-data.js"
import { RepositoryInstallationRejected } from "../errors.js"
import { RepositoryHostAdapter } from "../ports/repository-host-adapter.js"
import {
  policyFromInstallation,
  policyFromRows,
} from "../models/effective-policy.js"
import { RepositoryInstallationRepository } from "../ports/repository-installation-repository.js"

const presentInstallation = (row: StoredRepositoryInstallation) => ({
  id: row.id,
  projectId: row.projectId,
  bindingId: row.bindingId,
  host: row.host,
  runtime: row.runtime,
  repository: row.repository,
  service: row.service,
  environment: row.environment,
  externalInstallationId: row.externalInstallationId,
  policy: row.policy,
  status: row.status,
  coldStartStatus: row.coldStartStatus,
  generation: row.generation,
  coldStart: describeColdStartState(row.coldStartStatus),
  bootstrapPr:
    row.prBranch && row.prNumber !== null && row.prUrl && row.prHeadSha
      ? {
          branch: row.prBranch,
          number: row.prNumber,
          url: row.prUrl,
          headSha: row.prHeadSha,
        }
      : null,
  verifiedRunId: row.verifiedRunId,
  verifiedAt: row.verifiedAt?.toISOString() ?? null,
  hasLinkedDelegatedGrant: row.delegatedAuthorizationCodeId !== null,
  lastEventAt: row.lastEventAt?.toISOString() ?? null,
  revokedAt: row.revokedAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
})

export type RepositoryInstallationView = ReturnType<typeof presentInstallation>

export const RecordRepositoryCoverageInput = Schema.Struct({
  projectId: Schema.String.check(Schema.isUUID()),
  installationId: Schema.String.check(Schema.isUUID()),
  deploymentId: RuntimeProbeReferenceSchema.fields.deploymentId,
  assessment: StoredCoverageInputSchema,
})

export const RepositoryCoverageInput = Schema.Struct({
  projectId: Schema.String.check(Schema.isUUID()),
  question: Schema.optional(StoredCoverageInputSchema.fields.questionId),
})

export type BootstrapPreparation =
  | {
      readonly status: "opened"
      readonly installation: RepositoryInstallationView
      readonly pullRequest: {
        readonly branch: string
        readonly number: number
        readonly url: string
        readonly headSha: string
      }
      readonly plan: BootstrapPullRequestPlan
    }
  | {
      readonly status: "pr-not-opened"
      readonly installation: RepositoryInstallationView
      readonly plan: BootstrapPullRequestPlan
      readonly reason: "host-unconfigured"
      readonly detail: string
    }

const namespaceAllowed = (
  policy: RepositoryCollectionPolicy,
  kind: string,
  namespace: string,
) =>
  Array.some(
    policy.allowedNamespaces,
    (entry) => entry.kind === kind && entry.namespace === namespace,
  )

const isRevokingAction = (
  event: typeof RepositoryInstallationEventSchema.Type,
) =>
  event.action === "deleted" ||
  event.action === "suspend" ||
  (event.action === "repositories_removed" &&
    !event.repositories.includes(event.repository))

export class RepositoryInstallations extends Context.Service<RepositoryInstallations>()(
  "@flowmark/api/RepositoryInstallations",
  {
    make: Effect.gen(function* () {
      const repo = yield* RepositoryInstallationRepository
      const hostAdapter = yield* RepositoryHostAdapter
      const authorization = yield* AuthorizeProject
      const workflowData = yield* GetProjectWorkflowData

      const runBootstrapPr = Effect.fn(
        "RepositoryInstallations.runBootstrapPr",
      )(function* (
        installation: StoredRepositoryInstallation,
        input: {
          readonly userId: string
          readonly apiOrigin: string
          readonly mcpOrigin: string
          readonly permissions: (typeof RepositoryInstallationBootstrapInputSchema.Type)["permissions"]
        },
      ) {
        if (installation.status === "revoked") {
          return yield* new RepositoryInstallationRejected({
            reason: "installation-revoked",
            detail: "Revoked repository installation cannot update PRs.",
          })
        }
        const permissionCheck = evaluateWriterPermissions(input.permissions)
        if (permissionCheck.status === "policy-escalation-rejected") {
          return yield* new RepositoryInstallationRejected({
            reason: "policy-escalation-rejected",
            detail: `PR writer cannot hold excess repository permissions: ${permissionCheck.excess.join(", ")}.`,
          })
        }
        if (permissionCheck.status === "grant-narrowed") {
          return yield* new RepositoryInstallationRejected({
            reason: "grant-narrowed",
            detail: `Repository installation grant is missing required permissions: ${permissionCheck.missing.join(", ")}.`,
          })
        }
        const assertCurrent = Effect.gen(function* () {
          yield* authorization.authorizeOwner(
            input.userId,
            installation.projectId,
          )
          const current = yield* repo.get(
            input.userId,
            installation.projectId,
            installation.id,
          )
          if (
            !current ||
            current.status === "revoked" ||
            current.generation !== installation.generation
          ) {
            return yield* new RepositoryInstallationRejected({
              reason: "installation-revoked",
              detail:
                "Installation changed during bootstrap preparation. Start a fresh owner-authorized attempt.",
            })
          }
        })
        yield* assertCurrent
        const plan = yield* safeBootstrapPlan(
          installation,
          input.apiOrigin,
          input.mcpOrigin,
        )
        const attempted = yield* hostAdapter
          .upsertBootstrapPullRequest({
            externalInstallationId: installation.externalInstallationId,
            repository: installation.repository,
            branch: plan.branch,
            title: plan.title,
            body: plan.body,
            files: plan.files,
            agentEntry: plan.agentEntry,
            permissions: input.permissions,
            assertCurrent,
          })
          .pipe(Effect.result)
        return yield* Result.match(attempted, {
          onFailure: (error) =>
            error instanceof RepositoryInstallationRejected &&
            error.reason === "host-unconfigured"
              ? Effect.succeed({
                  status: "pr-not-opened" as const,
                  installation: presentInstallation(installation),
                  plan,
                  reason: error.reason,
                  detail: error.detail,
                })
              : Effect.fail(error),
          onSuccess: (pullRequest) =>
            Effect.gen(function* () {
              yield* assertCurrent
              const updated = yield* repo.recordPr({
                userId: input.userId,
                projectId: installation.projectId,
                installationId: installation.id,
                generation: installation.generation,
                branch: pullRequest.branch,
                number: pullRequest.number,
                url: pullRequest.url,
                headSha: pullRequest.headSha,
              })
              if (!updated) {
                return yield* new RepositoryInstallationRejected({
                  reason: "installation-revoked",
                  detail: "Installation changed during bootstrap preparation.",
                })
              }
              return {
                status: "opened" as const,
                installation: presentInstallation(updated),
                pullRequest,
                plan,
              }
            }),
        })
      })

      const safeBootstrapPlan = Effect.fn(
        "RepositoryInstallations.safeBootstrapPlan",
      )(function* (
        installation: StoredRepositoryInstallation,
        apiOrigin: string,
        mcpOrigin: string,
      ) {
        const plan = buildNodeBootstrapPrPlan({
          projectId: installation.projectId,
          installationId: installation.id,
          bindingId: installation.bindingId,
          repository: installation.repository,
          service: installation.service,
          environment: installation.environment,
          policy: installation.policy,
          coldStartStatus: installation.coldStartStatus,
          apiOrigin,
          mcpOrigin,
        })
        const combined = [
          plan.title,
          plan.body,
          plan.agentEntry.instruction,
          ...Array.map(plan.files, (file) => file.content),
        ].join("\n")
        if (containsSecretMaterial(combined)) {
          return yield* new RepositoryInstallationRejected({
            reason: "secret-leak-blocked",
            detail: "Bootstrap plan contained prohibited secret material.",
          })
        }
        return plan
      })

      return {
        connect: Effect.fn("RepositoryInstallations.connect")(function* (
          userId: string,
          rawInput: unknown,
        ) {
          const input = yield* Schema.decodeUnknownEffect(
            RepositoryInstallationCreateSchema,
            { onExcessProperty: "error" },
          )(rawInput).pipe(
            Effect.mapError((cause) => new InvalidInput({ cause })),
          )
          yield* authorization.authorizeOwner(userId, input.projectId)
          const token = `fmd_${randomBytes(32).toString("hex")}`
          const stored = yield* repo.upsert(userId, {
            projectId: input.projectId,
            deploymentSecretHash: createHash("sha256")
              .update(token)
              .digest("hex"),
            host: input.host,
            runtime: input.runtime,
            repository: input.repository,
            service: input.service,
            environment: input.environment,
            externalInstallationId: input.externalInstallationId,
            policy: input.policy,
            delegatedGrantFamily: input.delegatedGrantFamily,
          })
          return {
            installation: presentInstallation(stored),
            deploymentToken: token,
          }
        }),

        list: Effect.fn("RepositoryInstallations.list")(function* (
          userId: string,
          projectId: string,
        ) {
          yield* authorization.authorizeOwner(userId, projectId)
          const rows = yield* repo.list(userId, projectId)
          return Array.map(rows, presentInstallation)
        }),

        coverage: Effect.fn("RepositoryInstallations.coverage")(function* (
          userId: string,
          input: typeof RepositoryCoverageInput.Type,
        ) {
          yield* authorization.authorizeOwner(userId, input.projectId)
          const { rows, truncated } = yield* repo.listCoverage(
            input.projectId,
            input.question,
          )
          const installed = yield* repo.list(userId, input.projectId)
          const now = Date.now()
          return {
            truncated,
            installations: Array.map(installed, (entry) => {
              const {
                id,
                repository,
                service,
                environment,
                status,
                coldStartStatus,
                coldStart,
                bootstrapPr,
              } = presentInstallation(entry)
              return {
                id,
                repository,
                service,
                environment,
                status,
                coldStartStatus,
                coldStart,
                bootstrapPr: status === "revoked" ? null : bootstrapPr,
                assessments:
                  status === "revoked"
                    ? []
                    : Array.map(
                        Array.filter(rows, (row) => row.installationId === id),
                        (row) => ({
                          questionId: row.questionId,
                          ...row.summary,
                          status:
                            row.supportExpiresAt &&
                            row.supportExpiresAt.getTime() <= now
                              ? ("stale" as const)
                              : row.summary.status,
                          assessedAt: row.assessedAt.toISOString(),
                        }),
                      ),
              }
            }),
          }
        }),

        openCoverageHandoff: Effect.fn(
          "RepositoryInstallations.openCoverageHandoff",
        )(function* (
          userId: string,
          secret: string,
          input: typeof OpenCoverageHandoffInput.Type,
        ) {
          const opened = yield* openCoverageHandoff(secret, input.handle)
          if (opened.status === "unavailable") {
            return { status: "unavailable" as const }
          }
          const projectId =
            opened.status === "open"
              ? opened.selection.projectId
              : opened.projectId
          if (projectId !== input.projectId) {
            return { status: "unavailable" as const }
          }
          const allowed = yield* authorization
            .authorizeOwner(userId, projectId)
            .pipe(
              Effect.as(true),
              Effect.catchTag("Unauthorized", () => Effect.succeed(false)),
            )
          if (!allowed) {
            return { status: "unavailable" as const }
          }
          const questionId =
            opened.status === "open"
              ? opened.selection.questionId
              : opened.recoverable.questionId
          if (
            input.questionId !== undefined &&
            input.questionId !== questionId
          ) {
            return { status: "unavailable" as const }
          }
          if (opened.status === "expired") {
            return {
              status: "expired" as const,
              recorded: false as const,
              recoverable: opened.recoverable,
            }
          }
          const selection = opened.selection
          const installed = yield* repo.list(userId, projectId)
          const matches = selection.bindingId
            ? Array.filter(
                installed,
                (entry) =>
                  entry.bindingId === selection.bindingId &&
                  entry.status !== "revoked",
              )
            : []
          const installation = matches.length === 1 ? matches[0] : undefined
          const stored = yield* repo.listCoverage(
            projectId,
            selection.questionId,
          )
          const saved = installation
            ? Array.findFirst(
                stored.rows,
                (row) =>
                  row.installationId === installation.id &&
                  row.questionId === selection.questionId,
              )
            : Option.none()
          return {
            status: "computed" as const,
            recorded: false as const,
            asOf: selection.asOf,
            scope: {
              questionId: selection.questionId,
              questionRevision: selection.questionRevision,
              environment: selection.environment,
              window: selection.window,
              bindingId: selection.bindingId ?? null,
              deploymentId: selection.deploymentId ?? null,
            },
            saved: Option.match(saved, {
              onNone: () => null,
              onSome: (row) => ({
                source: "saved" as const,
                questionId: row.questionId,
                questionRevision: row.summary.questionRevision,
                status:
                  row.supportExpiresAt &&
                  row.supportExpiresAt.getTime() <= Date.now()
                    ? ("stale" as const)
                    : row.summary.status,
                limitation: row.summary.limitation,
                assessedAt: row.assessedAt.toISOString(),
              }),
            }),
          }
        }),

        recordCoverage: Effect.fn("RepositoryInstallations.recordCoverage")(
          function* (
            userId: string,
            input: typeof RecordRepositoryCoverageInput.Type,
          ) {
            yield* authorization.authorizeOwner(userId, input.projectId)
            const assessedAt = new Date()
            const installation = yield* repo.get(
              userId,
              input.projectId,
              input.installationId,
            )
            const reader = User({ userId, projectId: input.projectId })
            if (
              !installation ||
              installation.status === "revoked" ||
              installation.environment !== input.assessment.environment
            ) {
              return yield* new InvalidInput({
                cause:
                  "Coverage requires an available installation in the assessed environment.",
              })
            }
            const receipt = {
              bindingId: installation.bindingId,
              deploymentId: input.deploymentId,
            }
            const {
              mappings: [mapping],
            } = yield* workflowData.artifactMappings(reader, {
              repository: installation.repository,
              environment: installation.environment,
              receipt,
            })
            if (
              !mapping ||
              mapping.manifest.artifactDigest !== input.assessment.release ||
              !mapping.manifest.probes.some(
                ({ behaviorRevision }) =>
                  behaviorRevision === input.assessment.behaviorRevision,
              )
            ) {
              return yield* new InvalidInput({
                cause:
                  "Coverage requires the installation's accepted artifact and behavior revision.",
              })
            }
            const {
              answerability: {
                status,
                limitation,
                questionRevision,
                release,
                window,
              },
            } = yield* assessCoverage(
              reader,
              { ...input.assessment, observedAt: assessedAt.toISOString() },
              receipt,
            ).pipe(Effect.provideService(GetProjectWorkflowData, workflowData))
            const saved = yield* repo.recordCoverage(
              {
                projectId: input.projectId,
                installationId: input.installationId,
                questionId: input.assessment.questionId,
                summary: {
                  status,
                  limitation,
                  questionRevision,
                  release,
                  window,
                },
                assessedAt,
                supportExpiresAt: input.assessment.supportExpiresAt
                  ? new Date(input.assessment.supportExpiresAt)
                  : null,
              },
              installation.bindingId,
              installation.generation,
            )
            if (saved === "installation-unavailable") {
              return yield* new InvalidInput({
                cause: "Coverage installation is unavailable.",
              })
            }
            return { status: saved }
          },
        ),

        get: Effect.fn("RepositoryInstallations.get")(function* (
          userId: string,
          projectId: string,
          installationId: string,
        ) {
          yield* authorization.authorizeOwner(userId, projectId)
          const row = yield* repo.get(userId, projectId, installationId)
          if (!row) {
            return yield* new RepositoryInstallationRejected({
              reason: "installation-not-found",
              detail: "Repository installation was not found for this project.",
            })
          }
          return presentInstallation(row)
        }),

        readBootstrapPlan: Effect.fn(
          "RepositoryInstallations.readBootstrapPlan",
        )(function* (userId: string, rawInput: unknown) {
          const input = yield* Schema.decodeUnknownEffect(
            RepositoryInstallationPlanReadSchema,
            { onExcessProperty: "error" },
          )(rawInput).pipe(
            Effect.mapError((cause) => new InvalidInput({ cause })),
          )
          yield* authorization.authorizeOwner(userId, input.projectId)
          const installation = yield* repo.get(
            userId,
            input.projectId,
            input.installationId,
          )
          if (!installation) {
            return yield* new RepositoryInstallationRejected({
              reason: "installation-not-found",
              detail: "Repository installation was not found for this project.",
            })
          }
          if (installation.status === "revoked") {
            return yield* new RepositoryInstallationRejected({
              reason: "installation-revoked",
              detail: "A revoked installation does not reveal its setup plan.",
            })
          }
          if (installation.generation !== input.generation) {
            return yield* new RepositoryInstallationRejected({
              reason: "generation-changed",
              detail:
                "The installation generation changed. The previous setup plan is not returned.",
            })
          }
          const mcpOrigin =
            input.mcpOrigin ?? new URL("/mcp", input.apiOrigin).href
          const plan = yield* safeBootstrapPlan(
            installation,
            input.apiOrigin,
            mcpOrigin,
          )
          const recorded = installation.prUrl !== null
          return {
            installation: presentInstallation(installation),
            plan,
            handoff: recorded
              ? ("recorded-pr" as const)
              : ("plan-only" as const),
            detail: recorded
              ? "A pull request is already recorded. This read does not update it. In-scope edits use normal pull request review. Expanding collection scope still requires the owner."
              : "Plan-only: this read does not open a pull request. Apply the files and merge the marked instructions through normal review. Expanding collection scope still requires the owner.",
          }
        }),

        prepareBootstrapPr: Effect.fn(
          "RepositoryInstallations.prepareBootstrapPr",
        )(function* (userId: string, rawInput: unknown) {
          const input = yield* Schema.decodeUnknownEffect(
            RepositoryInstallationBootstrapInputSchema,
            { onExcessProperty: "error" },
          )(rawInput).pipe(
            Effect.mapError((cause) => new InvalidInput({ cause })),
          )
          yield* authorization.authorizeOwner(userId, input.projectId)
          const installation = yield* repo.get(
            userId,
            input.projectId,
            input.installationId,
          )
          if (!installation) {
            return yield* new RepositoryInstallationRejected({
              reason: "installation-not-found",
              detail: "Repository installation was not found for this project.",
            })
          }
          const mcpOrigin =
            input.mcpOrigin ?? new URL("/mcp", input.apiOrigin).href
          return yield* runBootstrapPr(installation, {
            userId,
            apiOrigin: input.apiOrigin,
            mcpOrigin,
            permissions: input.permissions,
          })
        }),

        handleNativeWebhookDelivery: Effect.fn(
          "RepositoryInstallations.handleNativeWebhookDelivery",
        )(function* (input: {
          readonly signatureHeader: string | null
          readonly eventHeader: string | null
          readonly deliveryHeader: string | null
          readonly rawBody: Uint8Array
        }) {
          yield* hostAdapter.verifyWebhookSignature(
            input.signatureHeader,
            input.rawBody,
          )
          const event = yield* hostAdapter.decodeWebhookDelivery(
            input.eventHeader,
            input.deliveryHeader,
            input.rawBody,
          )
          const outcomes = yield* repo.recordDeliveries(event)
          // Public webhook receipts expose counts, never protected installation records.
          return {
            disposition:
              outcomes.length === 0
                ? ("unmatched" as const)
                : ("processed" as const),
            affected: outcomes.length,
            revoked: Array.filter(
              outcomes,
              (outcome) => outcome.status === "revoked-now",
            ).length,
            duplicates: Array.filter(
              outcomes,
              (outcome) => outcome.status === "duplicate",
            ).length,
          }
        }),

        /** Normalized internal fixture input: acknowledge lifecycle only, never bootstrap. */
        handleWebhookDelivery: Effect.fn(
          "RepositoryInstallations.handleWebhookDelivery",
        )(function* (input: {
          readonly signatureHeader: string | null
          readonly rawBody: string
        }) {
          yield* hostAdapter.verifyWebhookSignature(
            input.signatureHeader,
            input.rawBody,
          )
          const decodedJson = yield* Effect.try({
            try: () => JSON.parse(input.rawBody) as unknown,
            catch: (cause) => new InvalidInput({ cause }),
          })
          const event = yield* Schema.decodeUnknownEffect(
            RepositoryInstallationEventSchema,
            { onExcessProperty: "error" },
          )(decodedJson).pipe(
            Effect.mapError((cause) => new InvalidInput({ cause })),
          )
          const revoke = isRevokingAction(event)
          if (!revoke && !event.repositories.includes(event.repository)) {
            return yield* new RepositoryInstallationRejected({
              reason: "foreign-repository",
              detail:
                "Target repository is not included in the authorized installation event.",
            })
          }
          if (!revoke) {
            const permissionCheck = evaluateWriterPermissions(event.permissions)
            if (permissionCheck.status === "policy-escalation-rejected") {
              return yield* new RepositoryInstallationRejected({
                reason: "policy-escalation-rejected",
                detail: `PR writer cannot hold excess repository permissions: ${permissionCheck.excess.join(", ")}.`,
              })
            }
            if (permissionCheck.status === "grant-narrowed") {
              return yield* new RepositoryInstallationRejected({
                reason: "grant-narrowed",
                detail: `Installation grant narrowed; missing ${permissionCheck.missing.join(", ")}.`,
              })
            }
          }
          const outcome = yield* repo.recordDelivery({
            host: event.host,
            externalInstallationId: event.externalInstallationId,
            repository: event.repository,
            deliveryId: event.deliveryId,
            action: event.action,
            sentAt: new Date(event.sentAt),
            revoke,
          })
          return yield* Match.value(outcome).pipe(
            Match.when({ status: "not-found" }, () =>
              Effect.fail(
                new RepositoryInstallationRejected({
                  reason: "installation-not-found",
                  detail: "No matching repository installation is connected.",
                }),
              ),
            ),
            Match.when({ status: "foreign-repository" }, () =>
              Effect.fail(
                new RepositoryInstallationRejected({
                  reason: "foreign-repository",
                  detail:
                    "Delivery repository does not match the authorized installation repository.",
                }),
              ),
            ),
            Match.when({ status: "revoked" }, () =>
              Effect.fail(
                new RepositoryInstallationRejected({
                  reason: "installation-revoked",
                  detail: "Installation is revoked and rejects further events.",
                }),
              ),
            ),
            Match.when({ status: "stale" }, () =>
              Effect.fail(
                new RepositoryInstallationRejected({
                  reason: "stale-event",
                  detail:
                    "Delivery timestamp is older than the latest processed event.",
                }),
              ),
            ),
            Match.when({ status: "duplicate" }, ({ installation }) =>
              Effect.succeed({
                disposition: "duplicate" as const,
                installation: presentInstallation(installation),
                pullRequest: null,
              }),
            ),
            Match.when({ status: "revoked-now" }, ({ installation }) =>
              Effect.succeed({
                disposition: "revoked" as const,
                installation: presentInstallation(installation),
                pullRequest: null,
              }),
            ),
            Match.when({ status: "accepted" }, ({ installation }) =>
              Effect.succeed({
                disposition: "processed" as const,
                installation: presentInstallation(installation),
                pullRequest: null,
              }),
            ),
            Match.exhaustive,
          )
        }),

        verifyDisposableReadback: Effect.fn(
          "RepositoryInstallations.verifyDisposableReadback",
        )(function* (reader: ProjectReader, rawInput: unknown) {
          const input = yield* Schema.decodeUnknownEffect(
            RepositoryInstallationVerifyReadbackSchema,
            { onExcessProperty: "error" },
          )(rawInput).pipe(
            Effect.mapError((cause) => new InvalidInput({ cause })),
          )
          // Exercises the caller's diagnostic read authority on the target project first.
          const summary = yield* workflowData.runInvestigationSummary(
            reader,
            input.runId,
          )
          const installation = yield* repo.getForProject(
            input.projectId,
            input.installationId,
          )
          if (!installation) {
            return yield* new RepositoryInstallationRejected({
              reason: "installation-not-found",
              detail: "Repository installation was not found for this project.",
            })
          }
          if (installation.status === "revoked") {
            return yield* new RepositoryInstallationRejected({
              reason: "installation-revoked",
              detail: "Revoked repository installation cannot be verified.",
            })
          }
          if (summary.environment !== installation.environment) {
            return yield* new RepositoryInstallationRejected({
              reason: "verification-failed",
              detail:
                "Persisted verification run environment does not match the installation environment.",
            })
          }
          const mappings = yield* workflowData.artifactMappings(reader, {
            repository: installation.repository,
            environment: installation.environment,
            receipt: {
              bindingId: installation.bindingId,
              deploymentId: input.deploymentId,
            },
          })
          const [mapping] = mappings.mappings
          if (
            !mapping ||
            mapping.service !== installation.service ||
            mapping.manifest.artifactDigest !== input.artifactDigest
          ) {
            return yield* new RepositoryInstallationRejected({
              reason: "verification-failed",
              detail:
                "Deployment receipt for the installation binding and artifact digest was not found.",
            })
          }
          const page = yield* workflowData.runEventPage(reader, {
            runId: input.runId,
            observationsOnly: true,
            limit: 25,
          })
          if (page.nextCursor !== null || page.events.length === 0) {
            return yield* new RepositoryInstallationRejected({
              reason: "verification-failed",
              detail:
                "Disposable verification run does not have a complete bounded set of runtime observations.",
            })
          }
          const observations = Array.getSomes(
            Array.map(page.events, (event) =>
              Option.fromNullishOr(event.runtimeObservation).pipe(
                Option.map((stored) => ({ eventId: event.id, stored })),
              ),
            ),
          )
          if (
            Array.some(
              observations,
              ({ stored }) => stored.observation.kind === "loss",
            )
          ) {
            return yield* new RepositoryInstallationRejected({
              reason: "verification-failed",
              detail:
                "Disposable verification run reported capture loss and cannot be verified.",
            })
          }
          const boundMatches = Array.filter(observations, ({ stored }) => {
            if (
              stored.binding.status !== "bound" ||
              stored.observation.kind !== "observation" ||
              !stored.observation.probe
            ) {
              return false
            }
            const probe = stored.observation.probe
            return (
              probe.bindingId === installation.bindingId &&
              probe.deploymentId === input.deploymentId &&
              probe.artifactDigest === input.artifactDigest &&
              probe.probeId === input.probeId &&
              stored.binding.environment === installation.environment &&
              stored.binding.manifestDigest === mapping.manifestDigest
            )
          })
          if (boundMatches.length === 0) {
            return yield* new RepositoryInstallationRejected({
              reason: "verification-failed",
              detail:
                "No bound runtime observation matched the installation binding, artifact and probe.",
            })
          }
          const policyViolation = Array.some(boundMatches, ({ stored }) => {
            if (stored.observation.kind !== "observation") {
              return true
            }
            return Array.some(
              stored.observation.references,
              (ref) =>
                !namespaceAllowed(installation.policy, ref.kind, ref.namespace),
            )
          })
          if (policyViolation) {
            return yield* new RepositoryInstallationRejected({
              reason: "verification-failed",
              detail:
                "Observation references exceeded the installation collection policy allowlist.",
            })
          }
          const semanticMatches = Array.filter(
            boundMatches,
            ({ stored }) =>
              stored.observation.kind === "observation" &&
              Array.some(
                stored.observation.references,
                (reference) =>
                  input.requiredReference === undefined ||
                  (reference.kind === input.requiredReference.kind &&
                    reference.namespace === input.requiredReference.namespace &&
                    reference.digest === input.requiredReference.digest),
              ),
          )
          if (semanticMatches.length === 0) {
            return yield* new RepositoryInstallationRejected({
              reason: "verification-failed",
              detail:
                "Semantic verification requires an allowed reference matching the requested distinction. A deployment marker alone is insufficient.",
            })
          }
          const updated = yield* repo.recordVerification({
            projectId: installation.projectId,
            installationId: installation.id,
            runId: input.runId,
            generation: installation.generation,
            coldStartStatus: "pending-eligible-traffic",
          })
          if (!updated) {
            return yield* new RepositoryInstallationRejected({
              reason: "verification-failed",
              detail:
                "Installation changed during verification. Start a fresh readback.",
            })
          }
          return {
            installation: presentInstallation(updated),
            verifiedEventIds: Array.map(
              semanticMatches,
              ({ eventId }) => eventId,
            ),
          }
        }),

        effectiveCollectionPolicy: Effect.fn(
          "RepositoryInstallations.effectiveCollectionPolicy",
        )(function* (
          reader: ProjectReader,
          projectId: string,
          scope: {
            readonly installationId?: string
            readonly bindingId: string
            readonly repository: string
            readonly service: string
            readonly environment: string
          },
        ) {
          const authorizedProject = yield* Match.value(reader).pipe(
            Match.tag("Key", ({ header }) =>
              authorization.authorize(header, "read"),
            ),
            Match.tag("User", ({ userId, projectId: scoped }) =>
              authorization.authorizeDiagnosticUser(
                userId,
                scoped ?? projectId,
              ),
            ),
            Match.tag("DelegatedUser", (delegated) =>
              authorization.authorizeDelegatedReader(delegated),
            ),
            Match.exhaustive,
          )
          if (authorizedProject !== projectId) {
            return yield* new Unauthorized({ permission: "read" })
          }
          if (scope.installationId) {
            return policyFromInstallation(
              yield* repo.getForProject(projectId, scope.installationId),
              scope,
            )
          }
          return policyFromRows(
            yield* repo.listForBinding(projectId, scope.bindingId),
            scope,
          )
        }),

        revoke: Effect.fn("RepositoryInstallations.revoke")(function* (
          userId: string,
          rawInput: unknown,
        ) {
          const input = yield* Schema.decodeUnknownEffect(
            RepositoryInstallationRevokeSchema,
            { onExcessProperty: "error" },
          )(rawInput).pipe(
            Effect.mapError((cause) => new InvalidInput({ cause })),
          )
          yield* authorization.authorizeOwner(userId, input.projectId)
          const updated = yield* repo.revoke(
            userId,
            input.projectId,
            input.installationId,
          )
          if (!updated) {
            return yield* new RepositoryInstallationRejected({
              reason: "installation-not-found",
              detail: "Repository installation was not found for this project.",
            })
          }
          return presentInstallation(updated)
        }),
      }
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make)
}
