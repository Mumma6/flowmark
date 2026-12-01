import { decodeGitHubInstallationDelivery } from "./github-installation-delivery.js"
import { createHash, createHmac, timingSafeEqual } from "node:crypto"
import {
  containsSecretMaterial,
  mergeAgentEntryInstructionResult,
  REPOSITORY_INSTRUCTION_PATH,
  evaluateWriterPermissions,
  type BootstrapPullRequestFile,
} from "@flowmarkdev/core"
import { Array, Effect, Layer, Result } from "effect"
import { RepositoryInstallationRejected } from "../errors.js"
import {
  RepositoryHostAdapter,
  type UpsertBootstrapPullRequestRequest,
  type UpsertBootstrapPullRequestResult,
} from "../ports/repository-host-adapter.js"

export function signGitHubWebhook(
  secret: string,
  rawBody: string | Uint8Array,
): string {
  const digest = createHmac("sha256", secret).update(rawBody).digest("hex")
  return `sha256=${digest}`
}

export function verifyGitHubWebhookSignature(
  secret: string,
  signatureHeader: string | null,
  rawBody: string | Uint8Array,
): boolean {
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) {
    return false
  }
  const expected = signGitHubWebhook(secret, rawBody)
  const left = Buffer.from(signatureHeader, "utf8")
  const right = Buffer.from(expected, "utf8")
  if (left.length !== right.length) {
    return false
  }
  return timingSafeEqual(left, right)
}

export type LocalGitHubPullRequestRecord = Readonly<{
  readonly externalInstallationId: string
  readonly repository: string
  readonly branch: string
  readonly number: number
  readonly url: string
  readonly headSha: string
  readonly title: string
  readonly body: string
  readonly files: ReadonlyArray<BootstrapPullRequestFile>
  readonly updateCount: number
  readonly merged: false
}>

export interface LocalGitHubFixtureOptions {
  readonly webhookSecret: string
  readonly authorizedRepositories?: ReadonlyMap<string, ReadonlySet<string>>
  readonly forbiddenSecretValues?: ReadonlyArray<string>
  readonly repositoryFiles?: ReadonlyMap<string, ReadonlyMap<string, string>>
  readonly failInstructionRead?: boolean
  readonly afterBranchCreated?: Effect.Effect<
    void,
    RepositoryInstallationRejected
  >
  readonly afterFilesCommitted?: Effect.Effect<
    void,
    RepositoryInstallationRejected
  >
  readonly afterPullRequestCreated?: Effect.Effect<
    void,
    RepositoryInstallationRejected
  >
  readonly beforeInstructionWrite?: Effect.Effect<
    void,
    RepositoryInstallationRejected
  >
}

/**
 * Local GitHub adapter fixture for verifying install, repeat delivery, grant narrowing,
 * foreign-repository isolation and PR-only writer authority without hosted credentials.
 */
export function createLocalGitHubAdapter(options: LocalGitHubFixtureOptions) {
  const pullRequests = new Map<string, LocalGitHubPullRequestRecord>()
  const nextNumberByRepo = new Map<string, number>()

  const branches = new Map<
    string,
    {
      readonly revision: number
      readonly updates: number
      readonly files: ReadonlyMap<string, string>
    }
  >()
  const branchKey = (repository: string, branch: string) =>
    `${repository}::${branch}`
  const readBranch = (repository: string, branch: string) => {
    const key = branchKey(repository, branch)
    const snapshot = branches.get(key) ?? {
      revision: 0,
      updates: 0,
      files: new Map(options.repositoryFiles?.get(repository)),
    }
    branches.set(key, snapshot)
    return snapshot
  }
  const editFile = (
    repository: string,
    branch: string,
    path: string,
    content: string,
  ) => {
    const snapshot = readBranch(repository, branch)
    branches.set(branchKey(repository, branch), {
      ...snapshot,
      revision: snapshot.revision + 1,
      files: new Map(snapshot.files).set(path, content),
    })
  }

  const adapter = RepositoryHostAdapter.of({
    decodeWebhookDelivery: decodeGitHubInstallationDelivery,
    verifyWebhookSignature: (signatureHeader, rawBody) =>
      verifyGitHubWebhookSignature(
        options.webhookSecret,
        signatureHeader,
        rawBody,
      )
        ? Effect.void
        : Effect.fail(
            new RepositoryInstallationRejected({
              reason: "invalid-signature",
              detail: "Webhook delivery signature verification failed.",
            }),
          ),
    upsertBootstrapPullRequest: (request: UpsertBootstrapPullRequestRequest) =>
      Effect.suspend(() => {
        const permissionCheck = evaluateWriterPermissions(request.permissions)
        if (permissionCheck.status === "policy-escalation-rejected") {
          return Effect.fail(
            new RepositoryInstallationRejected({
              reason: "policy-escalation-rejected",
              detail: `PR writer cannot hold excess repository permissions: ${permissionCheck.excess.join(", ")}.`,
            }),
          )
        }
        if (permissionCheck.status === "grant-narrowed") {
          return Effect.fail(
            new RepositoryInstallationRejected({
              reason: "grant-narrowed",
              detail: `Repository installation grant is missing required permissions: ${permissionCheck.missing.join(", ")}.`,
            }),
          )
        }
        const allowedRepos = options.authorizedRepositories?.get(
          request.externalInstallationId,
        )
        if (allowedRepos && !allowedRepos.has(request.repository)) {
          return Effect.fail(
            new RepositoryInstallationRejected({
              reason: "foreign-repository",
              detail: `Installation ${request.externalInstallationId} is not authorized for ${request.repository}.`,
            }),
          )
        }
        const combined = [
          request.title,
          request.body,
          request.agentEntry.instruction,
          ...Array.map(request.files, (file) => file.content),
        ].join("\n")
        if (containsSecretMaterial(combined, options.forbiddenSecretValues)) {
          return Effect.fail(
            new RepositoryInstallationRejected({
              reason: "secret-leak-blocked",
              detail: "Bootstrap PR content must not contain secret values.",
            }),
          )
        }
        return Effect.gen(function* () {
          if (options.failInstructionRead) {
            return yield* new RepositoryInstallationRejected({
              reason: "verification-failed",
              detail:
                "Repository instructions could not be read; no replacement was attempted.",
            })
          }
          if (
            Array.some(
              request.files,
              (file) => file.path === REPOSITORY_INSTRUCTION_PATH,
            )
          ) {
            return yield* new RepositoryInstallationRejected({
              reason: "verification-failed",
              detail:
                "Repository instructions must be a marked merge, never a replacement file.",
            })
          }
          yield* request.assertCurrent
          const branchExisted = branches.has(
            branchKey(request.repository, request.branch),
          )
          const snapshot = readBranch(request.repository, request.branch)
          if (!branchExisted) {
            yield* options.afterBranchCreated ?? Effect.void
          }
          yield* request.assertCurrent
          const merged = yield* Result.match(
            mergeAgentEntryInstructionResult(
              snapshot.files.get(REPOSITORY_INSTRUCTION_PATH) ?? "",
              request.agentEntry.instruction,
            ),
            {
              onFailure: () =>
                Effect.fail(
                  new RepositoryInstallationRejected({
                    reason: "verification-failed",
                    detail:
                      "Repository instruction markers require review; no replacement was attempted.",
                  }),
                ),
              onSuccess: Effect.succeed,
            },
          )
          const files = [
            ...request.files,
            { path: REPOSITORY_INSTRUCTION_PATH, content: merged },
          ]
          const content = [
            request.title,
            request.body,
            ...Array.map(files, (file) => file.content),
          ].join("\n")
          if (containsSecretMaterial(content, options.forbiddenSecretValues)) {
            return yield* new RepositoryInstallationRejected({
              reason: "secret-leak-blocked",
              detail: "Bootstrap PR content must not contain secret values.",
            })
          }
          const changed = Array.some(
            files,
            (file) => snapshot.files.get(file.path) !== file.content,
          )
          if (changed) {
            yield* options.beforeInstructionWrite ?? Effect.void
          }
          yield* request.assertCurrent
          if (
            readBranch(request.repository, request.branch).revision !==
            snapshot.revision
          ) {
            return yield* new RepositoryInstallationRejected({
              reason: "verification-failed",
              detail:
                "Repository revision changed during preparation; reread before retrying.",
            })
          }
          const committed = changed
            ? {
                revision: snapshot.revision + 1,
                updates: snapshot.updates + 1,
                files: new Map([
                  ...snapshot.files,
                  ...Array.map(
                    files,
                    (file) => [file.path, file.content] as const,
                  ),
                ]),
              }
            : snapshot
          branches.set(branchKey(request.repository, request.branch), committed)
          if (changed) {
            yield* options.afterFilesCommitted ?? Effect.void
          }
          yield* request.assertCurrent
          if (
            readBranch(request.repository, request.branch).revision !==
            committed.revision
          ) {
            return yield* new RepositoryInstallationRejected({
              reason: "verification-failed",
              detail:
                "Repository changed before PR confirmation; reread before retrying.",
            })
          }
          const key = `${request.externalInstallationId}::${request.repository}::${request.branch}`
          const existing = pullRequests.get(key)
          const number =
            existing?.number ??
            (nextNumberByRepo.get(request.repository) ?? 0) + 1
          nextNumberByRepo.set(
            request.repository,
            Math.max(nextNumberByRepo.get(request.repository) ?? 0, number),
          )
          const headSha = createHash("sha256")
            .update(`${key}:${committed.revision}`)
            .digest("hex")
            .slice(0, 40)
          const record: LocalGitHubPullRequestRecord = {
            externalInstallationId: request.externalInstallationId,
            repository: request.repository,
            branch: request.branch,
            number,
            url: `https://github.com/${request.repository}/pull/${number}`,
            headSha,
            title: request.title,
            body: request.body,
            files,
            updateCount: committed.updates,
            merged: false,
          }
          pullRequests.set(key, record)
          if (!existing) {
            yield* options.afterPullRequestCreated ?? Effect.void
          }
          yield* request.assertCurrent
          return {
            action: existing ? ("updated" as const) : ("created" as const),
            branch: record.branch,
            number: record.number,
            url: record.url,
            headSha: record.headSha,
          } satisfies UpsertBootstrapPullRequestResult
        })
      }),
  })

  return {
    adapter,
    layer: Layer.succeed(RepositoryHostAdapter, adapter),
    editFile,
    listBranches: () => Array.fromIterable(branches.keys()),
    readFile: (repository: string, branch: string, path: string) =>
      readBranch(repository, branch).files.get(path) ?? null,
    listPullRequests: () => Array.fromIterable(pullRequests.values()),
    sign: (rawBody: string) =>
      signGitHubWebhook(options.webhookSecret, rawBody),
  }
}

/**
 * Default runtime adapter when hosted GitHub App credentials have not been provisioned.
 * Verifies webhook signatures only if FLOWMARK_GITHUB_WEBHOOK_SECRET is configured,
 * and explicitly refuses unconfigured outbound PR writes.
 */
export const UnconfiguredRepositoryHostAdapterLive = Layer.succeed(
  RepositoryHostAdapter,
  RepositoryHostAdapter.of({
    decodeWebhookDelivery: decodeGitHubInstallationDelivery,
    verifyWebhookSignature: (signatureHeader, rawBody) => {
      const secret = process.env.FLOWMARK_GITHUB_WEBHOOK_SECRET?.trim()
      if (!secret) {
        return Effect.fail(
          new RepositoryInstallationRejected({
            reason: "host-unconfigured",
            detail:
              "GitHub installation webhook secret is not configured in this environment.",
          }),
        )
      }
      return verifyGitHubWebhookSignature(secret, signatureHeader, rawBody)
        ? Effect.void
        : Effect.fail(
            new RepositoryInstallationRejected({
              reason: "invalid-signature",
              detail: "Webhook delivery signature verification failed.",
            }),
          )
    },
    upsertBootstrapPullRequest: () =>
      Effect.fail(
        new RepositoryInstallationRejected({
          reason: "host-unconfigured",
          detail:
            "GitHub repository PR adapter is not configured in this environment.",
        }),
      ),
  }),
)
