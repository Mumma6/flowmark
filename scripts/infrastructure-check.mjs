import { spawnSync } from "node:child_process"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

const inputs = new Set([
  ".node-version",
  ".npmrc",
  "package.json",
  "scripts/infrastructure-check.mjs",
  "scripts/infrastructure-check.test.mjs",
  "scripts/github-workflows.test.mjs",
])

export const affectsInfrastructure = (paths) =>
  paths.some(
    (path) =>
      path.startsWith("infrastructure/") ||
      path.startsWith(".github/") ||
      inputs.has(path),
  )

/** Unknown history requires verification; it must never turn into an empty diff. */
export function requiresInfrastructure(base, head, git = spawnSync) {
  const revision = /^[a-f0-9]{40,64}$/
  if (!revision.test(base ?? "") || !revision.test(head ?? "")) return true
  const diff = git(
    "git",
    ["diff", "--name-only", "--no-renames", "-z", base, head, "--"],
    { encoding: "utf8" },
  )
  if (diff.status !== 0 || typeof diff.stdout !== "string") return true
  return affectsInfrastructure(diff.stdout.split("\0").filter(Boolean))
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  console.log(
    `required=${requiresInfrastructure(process.env.BASE_SHA, process.env.HEAD_SHA)}`,
  )
}
