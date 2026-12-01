import {
  buildNodeBootstrapPrPlan,
  AGENT_ENTRY_START,
  AGENT_ENTRY_END,
} from "@flowmarkdev/core"
import { Deferred, Effect, Result } from "effect"
import { describe, expect, it, vi } from "vitest"
import { createLocalGitHubAdapter } from "../../src/features/repository-installations/adapters/local-github-adapter.js"

const repository = "example/bookings"
const plan = buildNodeBootstrapPrPlan({
  projectId: "00000000-0000-4000-8000-000000000001",
  installationId: "00000000-0000-4000-8000-000000000002",
  bindingId: "00000000-0000-4000-8000-000000000003",
  repository,
  service: "worker",
  environment: "fixture",
  policy: {
    allowedNamespaces: [{ kind: "entity", namespace: "booking" }],
    retentionDays: 30,
    maxEventBytes: 4096,
    maxOverheadMs: 10,
    maxEventsPerMinute: 60,
    allowRawPayloads: false,
  },
  coldStartStatus: "pending-deployment-receipt",
  apiOrigin: "https://api.example.test",
  mcpOrigin: "https://api.example.test/mcp",
})
const request = {
  ...plan,
  assertCurrent: Effect.void,
  repository,
  externalInstallationId: "42",
  permissions: {
    contents: "write" as const,
    pullRequests: "write" as const,
    metadata: "read" as const,
  },
}
const fixture = (
  existing?: string,
  options?: {
    forbiddenSecretValues?: ReadonlyArray<string>
    failInstructionRead?: boolean
    beforeInstructionWrite?: Effect.Effect<void>
  },
) =>
  createLocalGitHubAdapter({
    webhookSecret: "synthetic-secret",
    authorizedRepositories: new Map([["42", new Set([repository])]]),
    repositoryFiles: new Map([
      [
        repository,
        new Map(existing === undefined ? [] : [["AGENTS.md", existing]]),
      ],
    ]),
    ...options,
  })
const write = (host: ReturnType<typeof fixture>, input = request) =>
  Effect.runPromise(
    Effect.result(host.adapter.upsertBootstrapPullRequest(input)),
  )

describe("revision-checked instruction merge in the local provider fixture", () => {
  it.each([
    {
      name: "unmarked",
      existing: "# Team policy\r\nPreserve spaces.  \r\n\r\n  ",
    },
    {
      name: "marked",
      existing: `# Owners\n\n${AGENT_ENTRY_START}\nOld Flowmark guidance.\n${AGENT_ENTRY_END}\r\n\r\nKeep this suffix exactly.  `,
    },
    { name: "missing", existing: undefined },
  ])(
    "preserves $name instructions and avoids commits for an unchanged repeat",
    async ({ existing }) => {
      const beforeWrite = vi.fn()
      const host = fixture(existing, {
        beforeInstructionWrite: Effect.sync(beforeWrite),
      })
      const first = await write(host)
      expect(Result.isSuccess(first)).toBe(true)
      const content = host.readFile(repository, plan.branch, "AGENTS.md")!
      if (existing && !existing.includes(AGENT_ENTRY_START)) {
        expect(content.startsWith(existing)).toBe(true)
      }
      if (existing?.includes(AGENT_ENTRY_START)) {
        expect(content.startsWith("# Owners\n\n")).toBe(true)
        expect(content.endsWith("\r\n\r\nKeep this suffix exactly.  ")).toBe(
          true,
        )
        expect(content).not.toContain("Old Flowmark guidance.")
      }
      expect(content).toContain(plan.agentEntry.instruction)
      const head = host.listPullRequests()[0].headSha
      const repeated = await write(host)
      expect(Result.isSuccess(repeated)).toBe(true)
      expect(host.readFile(repository, plan.branch, "AGENTS.md")).toBe(content)
      expect(host.listPullRequests()).toHaveLength(1)
      expect(host.listPullRequests()[0].headSha).toBe(head)
      expect(host.listPullRequests()[0].updateCount).toBe(1)
      expect(beforeWrite).toHaveBeenCalledTimes(1)
    },
  )

  it("never treats a failed read as an empty file", async () => {
    const original = "# Owner policy\nKeep this file.\n"
    const host = fixture(original, { failInstructionRead: true })
    const result = await write(host)
    expect(Result.isFailure(result)).toBe(true)
    expect(host.readFile(repository, plan.branch, "AGENTS.md")).toBe(original)
    expect(host.listPullRequests()).toEqual([])
  })

  it("rejects a changed revision, then rereads and preserves the concurrent edit on retry", async () => {
    const entered = Deferred.makeUnsafe<void>()
    const resume = Deferred.makeUnsafe<void>()
    let pause = true
    const barrier = Effect.gen(function* () {
      if (pause) {
        pause = false
        yield* Deferred.succeed(entered, undefined)
        yield* Deferred.await(resume)
      }
    })
    const host = fixture("# Owners\nOriginal note.\n", {
      beforeInstructionWrite: barrier,
    })
    const pending = write(host)
    await Effect.runPromise(Deferred.await(entered))
    const edited =
      "# Owners\nOriginal note.\n\nConcurrent policy: require two reviewers.\n"
    host.editFile(repository, plan.branch, "AGENTS.md", edited)
    await Effect.runPromise(Deferred.succeed(resume, undefined))
    expect(Result.isFailure(await pending)).toBe(true)
    expect(host.readFile(repository, plan.branch, "AGENTS.md")).toBe(edited)
    expect(host.listPullRequests()).toEqual([])
    expect(Result.isSuccess(await write(host))).toBe(true)
    expect(
      host.readFile(repository, plan.branch, "AGENTS.md")?.startsWith(edited),
    ).toBe(true)
    expect(host.listPullRequests()[0].updateCount).toBe(1)
  })

  it("rejects ambiguous markers and blind replacement files without mutations", async () => {
    const original = `${AGENT_ENTRY_START}\nUnclosed section with owner guidance.`
    const host = fixture(original)
    expect(Result.isFailure(await write(host))).toBe(true)
    expect(host.readFile(repository, plan.branch, "AGENTS.md")).toBe(original)
    expect(host.listPullRequests()).toEqual([])
    const clean = fixture("Owner guidance.")
    expect(
      Result.isFailure(
        await write(clean, {
          ...request,
          files: [
            ...request.files,
            { path: "AGENTS.md", content: "Blind replacement" },
          ],
        }),
      ),
    ).toBe(true)
    expect(clean.readFile(repository, plan.branch, "AGENTS.md")).toBe(
      "Owner guidance.",
    )
    expect(clean.listPullRequests()).toEqual([])
  })
})

it("blocks secret values discovered in the merged repository content", async () => {
  const secret = "synthetic-sensitive-owner-value"
  const host = fixture(`Owner note: ${secret}`, {
    forbiddenSecretValues: [secret],
  })
  const result = await write(host)
  expect(Result.isFailure(result)).toBe(true)
  if (Result.isFailure(result)) {
    expect(result.failure).toMatchObject({ reason: "secret-leak-blocked" })
    expect(JSON.stringify(result.failure)).not.toContain(secret)
  }
  expect(host.listPullRequests()).toEqual([])
})
