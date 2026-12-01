#!/usr/bin/env node
import { spawnSync } from "node:child_process"
import { appendFileSync, mkdtempSync, mkdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { releaseTag, verifySdkPair } from "./sdk-artifacts.mjs"

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..")
const args = process.argv.slice(2)
const release = args.includes("--release")
const supplied = args.includes("--packs")
const option = supplied ? "--packs" : "--pack-destination"
const index = args.indexOf(option)
if (index >= 0 && (!args[index + 1] || args[index + 1].startsWith("--"))) {
  throw new Error(`${option} requires a directory`)
}
const temporary = index < 0
const directory = temporary
  ? mkdtempSync(join(tmpdir(), "flowmark-release-verify-"))
  : resolve(args[index + 1])
function run(command, argv) {
  const result = spawnSync(command, argv, { cwd: repoRoot, stdio: "inherit" })
  if (result.status !== 0)
    throw new Error(`${command} failed (${result.status ?? result.error})`)
}

try {
  if (!supplied) {
    mkdirSync(directory, { recursive: true })
    ;["@flowmarkdev/core", "@flowmarkdev/node"].forEach((name) =>
      run("pnpm", ["--filter", name, "test"]),
    )
    ;["core", "sdk"].forEach((name) =>
      rmSync(join(repoRoot, "packages", name, "dist"), {
        recursive: true,
        force: true,
      }),
    )
    ;["@flowmarkdev/core", "@flowmarkdev/node"].forEach((name) => {
      run("pnpm", ["--filter", name, "build"])
      run("pnpm", ["--filter", name, "pack", "--pack-destination", directory])
    })
  }
  const pair = verifySdkPair(directory)
  const tag = release
    ? releaseTag(
        pair.version,
        process.env,
        spawnSync(
          "git",
          ["merge-base", "--is-ancestor", "HEAD", "origin/main"],
          { cwd: repoRoot },
        ).status === 0,
      )
    : undefined
  // The consumer receives these artifacts; it must never rebuild or repack them.
  run(process.execPath, [
    "scripts/verify-sdk-consumer.mjs",
    "--packs",
    directory,
  ])
  if (release) {
    if (!process.env.GITHUB_OUTPUT)
      throw new Error("Missing release step output")
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `core=${pair.core}\nnode=${pair.node}\ntag=${tag}\n`,
    )
  }
  console.log(
    `Release verification passed for paired SDK ${pair.version}; nothing published.`,
  )
} finally {
  if (temporary) rmSync(directory, { recursive: true, force: true })
}
