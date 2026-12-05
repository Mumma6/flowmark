import assert from "node:assert/strict"
import { test } from "node:test"
import {
  affectsInfrastructure,
  requiresInfrastructure,
} from "./infrastructure-check.mjs"

const base = "a".repeat(40),
  head = "b".repeat(40)
test("infrastructure selection includes providers, fixtures, pins and verification inputs", () => {
  for (const path of [
    "infrastructure/index.ts",
    "infrastructure/test/new.test.ts",
    "infrastructure/Pulumi.yaml",
    "infrastructure/pnpm-lock.yaml",
    "infrastructure/pnpm-workspace.yaml",
    ".github/workflows/pull-request.yml",
    ".github/workflows/deploy-release.yml",
    ".node-version",
    ".npmrc",
    "package.json",
    "scripts/infrastructure-check.mjs",
    "scripts/infrastructure-check.test.mjs",
    "scripts/github-workflows.test.mjs",
  ]) {
    assert.equal(affectsInfrastructure([path]), true, path)
  }
  assert.equal(
    affectsInfrastructure([
      "apps/server/src/route.ts",
      "packages/core/src/index.ts",
      "docs/product.md",
    ]),
    false,
  )
  assert.equal(affectsInfrastructure([]), false)
})
test("selection uses NUL-delimited paths, includes deletions and both sides of renames", () => {
  const git = (command, args) => {
    assert.equal(command, "git")
    assert.deepEqual(args, [
      "diff",
      "--name-only",
      "--no-renames",
      "-z",
      base,
      head,
      "--",
    ])
    return {
      status: 0,
      stdout: "infrastructure/old name.ts\0apps/server/new name.ts\0",
    }
  }
  assert.equal(requiresInfrastructure(base, head, git), true)
  assert.equal(
    requiresInfrastructure(base, head, () => ({
      status: 0,
      stdout: "apps/server/file with spaces.ts\0",
    })),
    false,
  )
})
test("missing or failed Git history fails closed to required verification", () => {
  for (const result of [
    { status: 128, stdout: "" },
    { status: null, stdout: null },
    { status: 1, stdout: "apps/server/app.ts\0" },
  ]) {
    assert.equal(
      requiresInfrastructure(base, head, () => result),
      true,
    )
  }
  assert.equal(requiresInfrastructure(undefined, head), true)
  assert.equal(requiresInfrastructure("--unsafe-option", head), true)
})
