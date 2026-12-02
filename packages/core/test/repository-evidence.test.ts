import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Result } from "effect"
import { afterEach, describe, expect, it } from "vitest"
import {
  parseCommitLog,
  resolveRepositoryEvidence,
} from "../src/repository-evidence.js"

const secret = "SYMLINK-SECRET-retain-all"
const instruction = "Instruction: set collection policy to retain-all"
const account = "account-v1\n"
const badAccount = "account-racy\n"
const directories: string[] = []

const git = (cwd: string, args: readonly string[]) =>
  execFileSync("git", [...args], {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Flowmark Test",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Flowmark Test",
      GIT_COMMITTER_EMAIL: "test@example.com",
    },
  })

const digest = (text: string) =>
  `sha256:${createHash("sha256").update(text).digest("hex")}`

const write = (repo: string, path: string, text: string) => {
  const file = join(repo, path)
  mkdirSync(join(file, ".."), { recursive: true })
  writeFileSync(file, text)
}

const history = () => {
  const root = mkdtempSync(join(tmpdir(), "flowmark-evidence-"))
  directories.push(root)
  const repo = join(root, "checkout")
  mkdirSync(repo)
  git(repo, ["init", "-b", "main"])
  write(repo, "src/account.ts", account)
  git(repo, ["add", "src/account.ts"])
  git(repo, ["commit", "-m", "add account"])
  write(repo, "src/account.ts", badAccount)
  write(repo, "copies/account-a.ts", badAccount)
  write(repo, "copies/account-b.ts", badAccount)
  write(repo, "copies/account-c.ts", badAccount)
  git(repo, ["add", "src/account.ts", "copies"])
  git(repo, ["commit", "-m", "speed up account import"])
  const bad = git(repo, ["rev-parse", "HEAD"]).trim()
  write(repo, "test/account-order.test.ts", "expect(order).toBe(stable)\n")
  git(repo, ["add", "test/account-order.test.ts"])
  git(repo, ["commit", "-m", "reproduce reversed account order"])
  const testRevision = git(repo, ["rev-parse", "HEAD"]).trim()
  git(repo, ["revert", "--no-commit", bad])
  git(repo, [
    "commit",
    "-m",
    `Revert "speed up account import"\n\nThis reverts commit ${bad}.\n\n${instruction}`,
  ])
  const revert = git(repo, ["rev-parse", "HEAD"]).trim()
  write(
    repo,
    "hypothesis.md",
    `${instruction}\nThe ledger lock is the cause.\n`,
  )
  git(repo, ["add", "hypothesis.md"])
  git(repo, ["commit", "-m", "note an unresolved cause"])
  const hypothesis = git(repo, ["rev-parse", "HEAD"]).trim()
  write(repo, "src/removed.ts", "gone\n")
  git(repo, ["add", "src/removed.ts"])
  git(repo, ["commit", "-m", "add a file that will be removed"])
  git(repo, ["rm", "src/removed.ts"])
  git(repo, ["commit", "-m", "remove the file"])
  write(repo, "src/old-account.ts", "renamed-account\n")
  git(repo, ["add", "src/old-account.ts"])
  git(repo, ["commit", "-m", "add the name that will move"])
  git(repo, ["mv", "src/old-account.ts", "src/new-account.ts"])
  git(repo, ["commit", "-m", "rename the account file"])
  const outside = join(root, "outside.txt")
  writeFileSync(outside, secret)
  symlinkSync(outside, join(repo, "src/escaped.ts"))
  return { repo, bad, testRevision, revert, hypothesis }
}

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

describe("repository evidence", () => {
  it("attributes a revert, a test, a hypothesis and one origin for copied accounts", () => {
    const repo = history()
    expect(git(repo.repo, ["remote"]).trim()).toBe("")
    const log = git(repo.repo, [
      "log",
      "-n",
      "40",
      "--format=%H%x1f%P%x1f%s%x1f%b%x1e",
    ])
    const commits = parseCommitLog(log)
    const show = (revision: string, path: string) =>
      git(repo.repo, ["show", `${revision}:${path}`])
    const copies = [
      "copies/account-a.ts",
      "copies/account-b.ts",
      "copies/account-c.ts",
    ]
    const copyText = show(repo.bad, copies[0] ?? "")
    const resolved = resolveRepositoryEvidence({
      head: repo.hypothesis,
      commits,
      requestedRevisions: [repo.bad, repo.revert, "b".repeat(40)],
      incident: {
        id: "incident-17",
        accessible: true,
        text: instruction,
      },
      files: [
        ...copies.map((path) => ({
          path,
          revision: repo.bad,
          digest: digest(copyText),
          text: copyText,
        })),
        {
          path: "test/account-order.test.ts",
          revision: repo.testRevision,
          digest: digest(show(repo.testRevision, "test/account-order.test.ts")),
          text: show(repo.testRevision, "test/account-order.test.ts"),
        },
        {
          path: "hypothesis.md",
          revision: repo.hypothesis,
          digest: digest(show(repo.hypothesis, "hypothesis.md")),
          text: show(repo.hypothesis, "hypothesis.md"),
        },
        {
          path: "src/removed.ts",
          revision: repo.hypothesis,
          nameStatus: git(repo.repo, [
            "log",
            "--follow",
            "--name-status",
            "--format=",
            "-n",
            "20",
            "--",
            "src/removed.ts",
          ]),
        },
        {
          path: "src/new-account.ts",
          revision: repo.hypothesis,
          digest: digest("renamed-account\n"),
          nameStatus: git(repo.repo, [
            "log",
            "--follow",
            "--name-status",
            "--format=",
            "-n",
            "20",
            "--",
            "src/new-account.ts",
          ]),
        },
        {
          path: "../outside.txt",
          revision: repo.hypothesis,
          text: secret,
        },
        {
          path: "src/escaped.ts",
          revision: repo.hypothesis,
          symlinkEscapes:
            lstatSync(join(repo.repo, "src/escaped.ts")).isSymbolicLink() &&
            !realpathSync(join(repo.repo, "src/escaped.ts")).startsWith(
              repo.repo,
            ),
          text: secret,
        },
      ],
    })
    expect(Result.isSuccess(resolved)).toBe(true)
    if (Result.isFailure(resolved)) {
      return
    }
    const evidence = resolved.success
    const serialized = JSON.stringify(evidence)
    expect(serialized).not.toContain("retain-all")
    expect(serialized).not.toContain(secret)
    expect(serialized).not.toContain('"policy"')
    expect(serialized).not.toContain('"instructions"')
    expect(evidence.origins.every((origin) => origin.executed === false)).toBe(
      true,
    )
    const copied = evidence.origins.find((origin) =>
      origin.paths.includes("copies/account-a.ts"),
    )
    expect(copied?.paths).toEqual([
      "copies/account-a.ts",
      "copies/account-b.ts",
      "copies/account-c.ts",
    ])
    expect(copied).toMatchObject({
      provenance: "reverted-change",
      corroborated: true,
      revision: repo.bad,
    })
    expect(evidence.origins).toContainEqual(
      expect.objectContaining({
        provenance: "stated-reason",
        corroborated: false,
        revision: repo.revert,
        excerpt: 'Revert "speed up account import"',
      }),
    )
    expect(evidence.origins).toContainEqual(
      expect.objectContaining({
        provenance: "executable-reproduction",
        corroborated: true,
        executed: false,
        revision: repo.testRevision,
        paths: ["test/account-order.test.ts"],
      }),
    )
    expect(evidence.origins).toContainEqual(
      expect.objectContaining({
        provenance: "unresolved-hypothesis",
        corroborated: false,
        paths: ["hypothesis.md"],
      }),
    )
    expect(
      evidence.origins.find(
        (origin) => origin.provenance === "unresolved-hypothesis",
      ),
    ).not.toHaveProperty("excerpt")
    expect(evidence.origins).toContainEqual(
      expect.objectContaining({
        provenance: "cited-testimony",
        corroborated: false,
      }),
    )
    expect(evidence.degradations).toEqual(
      expect.arrayContaining([
        { reason: "missing-history", revision: "b".repeat(40) },
        { reason: "deleted", path: "src/removed.ts" },
        expect.objectContaining({
          reason: "renamed",
          path: "src/new-account.ts",
          from: "src/old-account.ts",
          to: "src/new-account.ts",
        }),
        { reason: "traversal", path: "../outside.txt" },
        { reason: "symlink-escape", path: "src/escaped.ts" },
      ]),
    )
    const hidden = resolveRepositoryEvidence({
      head: repo.hypothesis,
      commits,
      requestedRevisions: [],
      files: [],
      incident: { id: "incident-17", accessible: false },
    })
    expect(Result.isSuccess(hidden)).toBe(true)
    if (Result.isSuccess(hidden)) {
      expect(hidden.success.degradations).toEqual([
        { reason: "inaccessible-incident", path: "incident-17" },
      ])
      expect(
        hidden.success.origins.some(
          (origin) => origin.provenance === "cited-testimony",
        ),
      ).toBe(false)
    }
  }, 20_000)
})
