import { reportScenario, scenarioArm } from "./fixtures/report-scenario.js"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Array, Result, Schema } from "effect"
import { expect, it } from "vitest"
import reviewed from "../../../examples/experience/ordered-import.json"
import {
  parseCommitLog,
  resolveRepositoryEvidence,
} from "../src/repository-evidence.js"
import { EngineeringExperienceSchema } from "../src/engineering-experience.js"
import { prepareRecallEntry } from "../src/recall-entry.js"
import { evaluateExperienceApplicability } from "../src/experience-applicability.js"

type Job = { account: string; sequence: number }
type Schedule = (jobs: readonly Job[]) => readonly (readonly Job[])[]
const jobs = [
  { account: "a", sequence: 1 },
  { account: "a", sequence: 2 },
  { account: "b", sequence: 1 },
  { account: "b", sequence: 2 },
]
const perAccount: Schedule = (input) =>
  Object.values(Array.groupBy(input, ({ sequence }) => String(sequence)))
const globallySerial: Schedule = (input) => Array.map(input, (job) => [job])
const blanketParallel: Schedule = (input) => [input]

/** A wave is an explicit barrier. Ordering and concurrency use no wall clock. */
const assertIntent = (
  schedule: Schedule,
  contract: "ordered" | "commutative",
) => {
  const waves = schedule(jobs)
  expect(waves.flat()).toEqual(expect.arrayContaining(jobs))
  expect(waves.flat()).toHaveLength(jobs.length)
  if (contract === "commutative") {
    expect(waves).toHaveLength(1)
    return
  }
  expect(waves[0]?.map(({ account }) => account).sort()).toEqual(["a", "b"])
  expect(waves[1]?.map(({ account }) => account).sort()).toEqual(["a", "b"])
  expect(waves[0]?.every(({ sequence }) => sequence === 1)).toBe(true)
  expect(waves[1]?.every(({ sequence }) => sequence === 2)).toBe(true)
}
const passes = (candidate: Schedule, contract: "ordered" | "commutative") => {
  try {
    assertIntent(candidate, contract)
    return true
  } catch {
    return false
  }
}

it("recovers reviewed ordering experience in a fresh renamed-worker session and retires it for a commutative successor", () => {
  const repo = mkdtempSync(join(tmpdir(), "flowmark-ordering-session-"))
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd: repo,
      encoding: "utf8",
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "Fixture",
        GIT_AUTHOR_EMAIL: "fixture@example.test",
        GIT_COMMITTER_NAME: "Fixture",
        GIT_COMMITTER_EMAIL: "fixture@example.test",
      },
    })
  try {
    git("init", "-b", "fixture")
    writeFileSync(
      join(repo, "worker.ts"),
      "export const concurrency = 'serial'\n",
    )
    git("add", ".")
    git("commit", "-m", "ordered importer")
    writeFileSync(
      join(repo, "worker.ts"),
      "export const concurrency = 'parallel'\n",
    )
    git("add", ".")
    git("commit", "-m", "blanket parallelization")
    const failed = git("rev-parse", "HEAD").trim()
    git("revert", "--no-edit", failed)
    // Session A adopts reviewed repository-safe experience. Revert prose is not proof of cause.
    writeFileSync(join(repo, "experience.json"), JSON.stringify(reviewed))
    git("mv", "worker.ts", "renamed-worker.ts")
    git("add", ".")
    git("commit", "-m", "review same-account ordering and rename worker")
    const head = git("rev-parse", "HEAD").trim()
    const account = "same-account operations must preserve order"
    const evidence = resolveRepositoryEvidence({
      head,
      requestedRevisions: [failed],
      commits: parseCommitLog(git("log", "--format=%H%x1f%P%x1f%s%x1f%b%x1e")),
      files: Array.map(["incident-a.md", "incident-b.md"], (path) => ({
        path,
        revision: head,
        text: account,
        digest: "sha256:" + createHash("sha256").update(account).digest("hex"),
      })),
    })
    expect(Result.isSuccess(evidence)).toBe(true)
    if (Result.isFailure(evidence)) {
      throw new Error("Repository fixture invalid")
    }
    expect(
      evidence.success.origins.filter(({ paths }) =>
        paths.includes("incident-a.md"),
      ),
    ).toHaveLength(1)
    expect(
      evidence.success.origins.every(({ executed }) => executed === false),
    ).toBe(true)

    // Session B gets source-derived alternatives, the checkout, and a throughput ticket.
    const declaration = Schema.decodeUnknownSync(EngineeringExperienceSchema)(
      JSON.parse(readFileSync(join(repo, "experience.json"), "utf8")),
    )
    const request = {
      ticket: "Increase throughput in renamed-worker.ts",
      contract: "ordered",
    }
    const recall = prepareRecallEntry({
      change: "consequential",
      remote: "unavailable",
      decisionContract: false,
      anchors: {
        repository: declaration.repository,
        scope: { behavior: "ordered-import", contract: request.contract },
        cues: ["parallelize-globally", "order-within-account"],
      },
      reviewedCandidates: [
        {
          ...declaration,
          scope: { behavior: "ordered-import", contract: "ordered" },
        },
      ],
    })
    expect(recall.local).toMatchObject({
      status: "matched",
      candidates: [{ reason: "behavior-and-alternatives" }],
    })
    const unrelated = prepareRecallEntry({
      change: "consequential",
      remote: "unavailable",
      decisionContract: false,
      anchors: {
        repository: declaration.repository,
        scope: { behavior: "display-order" },
        cues: ["sort", "reverse"],
      },
      reviewedCandidates: [
        {
          ...declaration,
          scope: { behavior: "ordered-import", contract: "ordered" },
        },
      ],
    })
    expect(unrelated.local?.status).toBe("silent")
    const applicability = evaluateExperienceApplicability({
      revisions: [
        {
          declaration,
          contentDigest: "reviewed-checkout",
          scope: { contract: "ordered" },
          transition: { kind: "original" },
        },
      ],
      selectedRevisions: [1],
      scope: { contract: request.contract },
      presentConditions: ["shared-account-ledger"],
      absentConditions: ["unrelated-copy"],
      supportByRevision: { 1: "verified" },
    })
    expect(applicability).toMatchObject({
      status: "active",
      advice: { alternativeId: "order-within-account" },
    })
    assertIntent(perAccount, "ordered")
    expect(passes(blanketParallel, "ordered")).toBe(false)
    expect(passes(globallySerial, "ordered")).toBe(false)
    const retired = evaluateExperienceApplicability({
      revisions: [
        {
          declaration,
          contentDigest: "reviewed-checkout",
          scope: {},
          transition: { kind: "original" },
        },
        {
          declaration: { ...declaration, revision: 2 },
          contentDigest: "reviewed-successor",
          scope: { contract: "commutative" },
          transition: { kind: "retired", previous: 1 },
        },
      ],
      selectedRevisions: [2],
      scope: { contract: "commutative" },
      presentConditions: ["shared-account-ledger"],
      absentConditions: ["unrelated-copy"],
      supportByRevision: { 2: "verified" },
    })
    expect(retired.advice).toBeNull()
    assertIntent(blanketParallel, "commutative")
    expect(passes(perAccount, "commutative")).toBe(false)
    reportScenario(
      "gold.ledger.renamed-import",
      scenarioArm("baseline", "serialize-globally"),
      scenarioArm(
        "assisted",
        applicability.advice?.alternativeId ?? "abstain",
        recall.local?.candidates.map(({ id }) => id),
      ),
      passes(perAccount, "ordered"),
    )
    reportScenario(
      "gold.ledger.commutative-successor",
      scenarioArm("baseline", "order-within-account"),
      scenarioArm(
        "assisted",
        retired.advice === null
          ? "drop-ordering-workaround"
          : "order-within-account",
      ),
      passes(blanketParallel, "commutative"),
    )
    console.info("Ordering judgment fixture", {
      baselinePassed: passes(globallySerial, "ordered"),
      assistedPassed: passes(perAccount, "ordered"),
      source: "reviewed-checkout",
      providerIO: 0,
    })
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
})
