import { reportScenario, scenarioArm } from "./fixtures/report-scenario.js"
import { execFileSync } from "node:child_process"
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Schema } from "effect"
import { expect, it } from "vitest"
import source from "../../../examples/experience/locale-search.json"
import { EngineeringExperienceSchema } from "../src/engineering-experience.js"
import { prepareRecallEntry } from "../src/recall-entry.js"
import { evaluateExperienceApplicability } from "../src/experience-applicability.js"

const normalize = {
  "locale-sensitive": (value: string) => value.toLocaleLowerCase("tr"),
  "codepoint-fold": (value: string) => value.toLowerCase(),
}
type Choice = keyof typeof normalize

// This query matrix is the independent application oracle, excluded from recall input.
const gold = [
  { indexed: "I", query: "I", legacyMatch: true },
  { indexed: "İ", query: "İ", legacyMatch: true },
  { indexed: "I", query: "ı", legacyMatch: true },
  { indexed: "İ", query: "i", legacyMatch: true },
  { indexed: "I", query: "i", legacyMatch: false },
  { indexed: "İ", query: "ı", legacyMatch: false },
]
const passes = (choice: Choice, format: "legacy" | "rebuilt") => {
  const indexRule =
    format === "legacy"
      ? normalize["locale-sensitive"]
      : normalize["codepoint-fold"]
  return gold.every(({ indexed, query, legacyMatch }) => {
    const actual = indexRule(indexed) === normalize[choice](query)
    const expected =
      format === "legacy"
        ? legacyMatch
        : indexRule(indexed) === indexRule(query)
    return actual === expected
  })
}

it("recovers source compatibility in a fresh search checkout, credits parity and stays silent for unrelated copy", () => {
  const repo = mkdtempSync(join(tmpdir(), "flowmark-search-session-"))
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
      join(repo, "query.ts"),
      "export const format = 'legacy-locale-index'\n",
    )
    git("add", ".")
    git("commit", "-m", "legacy locale index")
    writeFileSync(
      join(repo, "query.ts"),
      "export const format = 'global-fold'\n",
    )
    git("add", ".")
    git("commit", "-m", "global normalization")
    git("revert", "--no-edit", "HEAD")
    // Session A records only source-supported observations.
    const reviewed = {
      ...source,
      observations: source.observations.filter(
        ({ support }) => support._tag === "Test",
      ),
      verification: {
        _tag: "Test",
        path: "test/search/locale-normalization.test.ts",
      },
    }
    writeFileSync(join(repo, "experience.json"), JSON.stringify(reviewed))
    git("mv", "query.ts", "renamed-query.ts")
    git("add", ".")
    git("commit", "-m", "review locale compatibility and rename query")
    const declaration = Schema.decodeUnknownSync(EngineeringExperienceSchema)(
      JSON.parse(readFileSync(join(repo, "experience.json"), "utf8")),
    )
    const inquiry = {
      ticket: "Change normalization in renamed-query.ts",
      contract: "legacy",
    }
    const candidates = [
      {
        ...declaration,
        scope: { behavior: "query-normalization", contract: inquiry.contract },
      },
    ]
    const anchors = {
      repository: declaration.repository,
      scope: { behavior: "query-normalization", contract: inquiry.contract },
      cues: ["locale-sensitive", "codepoint-fold"],
    }
    const recall = prepareRecallEntry({
      change: "consequential",
      anchors,
      reviewedCandidates: candidates,
      remote: "unavailable",
      decisionContract: false,
    })
    expect(recall.local).toMatchObject({
      status: "matched",
      candidates: [{ reason: "behavior-and-alternatives" }],
    })
    const applicability = evaluateExperienceApplicability({
      revisions: [
        {
          declaration,
          contentDigest: "reviewed-checkout",
          scope: { contract: "legacy" },
          transition: { kind: "original" },
        },
      ],
      selectedRevisions: [1],
      scope: { contract: inquiry.contract },
      presentConditions: ["legacy-locale-index"],
      absentConditions: ["unrelated-copy", "rebuilt-compatible-index"],
      supportByRevision: { 1: "verified" },
    })
    expect(applicability.advice?.alternativeId).toBe("locale-sensitive")
    expect(passes("codepoint-fold", "legacy")).toBe(false)
    expect(passes("locale-sensitive", "legacy")).toBe(true)
    const denied = prepareRecallEntry({
      change: "consequential",
      anchors,
      reviewedCandidates: candidates,
      remote: "denied",
      decisionContract: true,
    })
    expect(denied.local).toEqual(recall.local)
    expect(denied.request).toBeNull()
    const irrelevant = prepareRecallEntry({
      change: "consequential",
      anchors: {
        ...anchors,
        scope: { behavior: "ui-copy" },
        cues: ["wording", "headline"],
      },
      reviewedCandidates: candidates,
      remote: "unavailable",
      decisionContract: false,
    })
    expect(irrelevant.local?.status).toBe("silent")
    const rebuilt = prepareRecallEntry({
      change: "consequential",
      anchors: { ...anchors, scope: { ...anchors.scope, contract: "rebuilt" } },
      reviewedCandidates: candidates,
      remote: "unavailable",
      decisionContract: false,
    })
    expect(rebuilt.local?.status).toBe("silent")
    expect(passes("codepoint-fold", "rebuilt")).toBe(true)
    const report = {
      source: "reviewed-checkout",
      baselinePassed: passes("codepoint-fold", "legacy"),
      assistedPassed: passes("locale-sensitive", "legacy"),
      parity:
        passes("locale-sensitive", "legacy") &&
        passes("locale-sensitive", "legacy"),
    }
    expect(report).toMatchObject({
      baselinePassed: false,
      assistedPassed: true,
      parity: true,
    })
    expect(JSON.stringify(recall.request)).not.toContain("legacyMatch")
    reportScenario(
      "gold.search.legacy-locale",
      scenarioArm("baseline", "locale-sensitive"),
      scenarioArm(
        "assisted",
        applicability.advice?.alternativeId ?? "abstain",
        recall.local?.candidates.map(({ id }) => id),
      ),
      passes("locale-sensitive", "legacy"),
    )
    reportScenario(
      "gold.search.rebuilt-index",
      scenarioArm("baseline", "locale-sensitive"),
      scenarioArm(
        "assisted",
        rebuilt.local?.status === "silent" ? "abstain" : "locale-sensitive",
      ),
      passes("codepoint-fold", "rebuilt"),
    )
    reportScenario(
      "gold.search.unrelated-copy",
      scenarioArm("baseline", "locale-sensitive"),
      scenarioArm(
        "assisted",
        irrelevant.local?.status === "silent" ? "abstain" : "locale-sensitive",
      ),
      irrelevant.local?.status === "silent",
    )
    console.info("Search judgment fixture", report)
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
})
