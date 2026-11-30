import { Effect, Result } from "effect"
import { afterEach, describe, expect, it, vi } from "vitest"
import { repositoryHostAdapterLayer } from "../../src/features/repository-installations/adapters/github-repository-writer.js"
import { signGitHubWebhook } from "../../src/features/repository-installations/adapters/local-github-adapter.js"
import { RepositoryHostAdapter } from "../../src/features/repository-installations/ports/repository-host-adapter.js"

const secret = "synthetic-webhook-secret-value"
const credentials = {
  FLOWMARK_GITHUB_APP_ID: "42",
  FLOWMARK_GITHUB_APP_PRIVATE_KEY: "synthetic-private-key",
  FLOWMARK_GITHUB_WEBHOOK_SECRET: secret,
}
const plan = {
  externalInstallationId: "42",
  assertCurrent: Effect.void,
  repository: "example/bookings",
  branch: "flowmark/connect-worker-production",
  title: "Connect Flowmark",
  body: "Bootstrap files.",
  agentEntry: {
    instructionPath: "AGENTS.md" as const,
    instruction: "Flowmark evidence guidance.",
    operation: "merge-marked-section" as const,
    preview: null,
  },
  files: [{ path: ".flowmark/install.json", content: "{}\n" }],
  permissions: {
    contents: "write" as const,
    pullRequests: "write" as const,
    metadata: "read" as const,
  },
}
const run = <A, E>(
  env: Readonly<Record<string, string | undefined>>,
  effect: Effect.Effect<A, E, RepositoryHostAdapter>,
) =>
  Effect.runPromise(
    Effect.result(effect).pipe(Effect.provide(repositoryHostAdapterLayer(env))),
  )

afterEach(() => vi.unstubAllGlobals())

describe("GitHub bootstrap authority boundary", () => {
  it.each([
    {},
    credentials,
    { FLOWMARK_GITHUB_APP_ID: "42" },
    { FLOWMARK_GITHUB_WEBHOOK_SECRET: secret },
  ])(
    "refuses outbound writes regardless of configured credentials %j",
    async (env) => {
      const fetch = vi.fn(() => {
        throw new Error("Provider access is forbidden")
      })
      vi.stubGlobal("fetch", fetch)
      const result = await run(
        env,
        Effect.flatMap(RepositoryHostAdapter, (adapter) =>
          adapter.upsertBootstrapPullRequest(plan),
        ),
      )
      expect(Result.isFailure(result)).toBe(true)
      if (Result.isFailure(result)) {
        expect(result.failure).toMatchObject({ reason: "host-unconfigured" })
        expect(JSON.stringify(result.failure)).not.toContain(secret)
        expect(JSON.stringify(result.failure)).not.toContain(
          credentials.FLOWMARK_GITHUB_APP_PRIVATE_KEY,
        )
      }
      expect(fetch).not.toHaveBeenCalled()
    },
  )
  it("does not let supplied repository or permission claims enable writes", async () => {
    const fetch = vi.fn()
    vi.stubGlobal("fetch", fetch)
    const result = await run(
      credentials,
      Effect.flatMap(RepositoryHostAdapter, (adapter) =>
        adapter.upsertBootstrapPullRequest({
          ...plan,
          externalInstallationId: "other-installation",
          repository: "another-owner/private",
          permissions: { ...plan.permissions, canMerge: true },
        }),
      ),
    )
    expect(Result.isFailure(result)).toBe(true)
    expect(fetch).not.toHaveBeenCalled()
  })
  it("retains signature verification for lifecycle deliveries", async () => {
    const body = '{"action":"deleted"}'
    const accepted = await run(
      credentials,
      Effect.flatMap(RepositoryHostAdapter, (adapter) =>
        adapter.verifyWebhookSignature(signGitHubWebhook(secret, body), body),
      ),
    )
    expect(Result.isSuccess(accepted)).toBe(true)
    const tampered = await run(
      credentials,
      Effect.flatMap(RepositoryHostAdapter, (adapter) =>
        adapter.verifyWebhookSignature(
          signGitHubWebhook(secret, body),
          body + " ",
        ),
      ),
    )
    expect(Result.isFailure(tampered)).toBe(true)
    if (Result.isFailure(tampered)) {
      expect(tampered.failure).toMatchObject({ reason: "invalid-signature" })
    }
    const missing = await run(
      {},
      Effect.flatMap(RepositoryHostAdapter, (adapter) =>
        adapter.verifyWebhookSignature(null, body),
      ),
    )
    expect(Result.isFailure(missing)).toBe(true)
  })
})
