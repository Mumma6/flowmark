import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readdirSync } from "node:fs"
import { posix, resolve } from "node:path"

const versionPattern =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?$/
const surfaces = {
  core: [".", "./package.json"],
  node: [
    ".",
    "./next",
    "./browser",
    "./next/proxy",
    "./proxy",
    "./read",
    "./package.json",
  ],
}
const targets = (value) =>
  typeof value === "string"
    ? [value]
    : Object.values(value ?? {}).flatMap(targets)

function packed(directory, kind) {
  const names = readdirSync(directory).filter(
    (name) => name.startsWith(`flowmarkdev-${kind}-`) && name.endsWith(".tgz"),
  )
  assert.equal(names.length, 1, `Expected exactly one ${kind} tarball`)
  const path = resolve(directory, names[0])
  const tar = (args) => {
    const result = spawnSync("tar", args, {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    })
    assert.equal(
      result.status,
      0,
      `Cannot read ${kind} tarball: ${result.stderr}`,
    )
    return result.stdout
  }
  const files = new Set(tar(["-tzf", path]).trim().split("\n"))
  const manifest = JSON.parse(tar(["-xOf", path, "package/package.json"]))
  assert.equal(manifest.name, `@flowmarkdev/${kind}`)
  assert.equal(manifest.private ?? false, false)
  assert.match(manifest.version, versionPattern)
  assert.equal(
    manifest.engines?.node,
    ">=20.19",
    "Preserve the supported Node range",
  )
  assert.ok(
    !JSON.stringify(manifest).includes("workspace:"),
    "Packed manifest contains workspace protocol",
  )
  assert.equal(manifest.main, "./dist/index.js")
  assert.equal(manifest.types, "./dist/index.d.ts")
  surfaces[kind].forEach((entry) => {
    assert.ok(manifest.exports?.[entry], `Missing ${kind} export ${entry}`)
    if (entry !== "./package.json") {
      assert.ok(
        manifest.exports[entry].types,
        `Missing ${kind} types for ${entry}`,
      )
      assert.ok(
        manifest.exports[entry].import,
        `Missing ${kind} import for ${entry}`,
      )
    }
  })
  ;[manifest.main, manifest.types, ...targets(manifest.exports)].forEach(
    (target) => {
      assert.ok(
        target.startsWith("./") && !target.includes(".."),
        `Invalid packed target ${target}`,
      )
      assert.ok(
        files.has(posix.join("package", target)),
        `Missing packed file ${target}`,
      )
    },
  )
  return { path, manifest }
}

export function verifySdkPair(directory) {
  const core = packed(directory, "core")
  const node = packed(directory, "node")
  assert.equal(
    core.manifest.version,
    node.manifest.version,
    "SDK version mismatch",
  )
  assert.equal(
    node.manifest.dependencies?.["@flowmarkdev/core"],
    core.manifest.version,
    "Node must depend on the exact paired core version",
  )
  return { core: core.path, node: node.path, version: core.manifest.version }
}

export function releaseTag(version, env, onMain) {
  assert.match(version, versionPattern)
  assert.equal(onMain, true, "Release revision must belong to main")
  const prerelease = Boolean(version.match(versionPattern)[4])
  const expected = prerelease ? "alpha" : "latest"
  if (env.GITHUB_EVENT_NAME === "workflow_dispatch") {
    assert.equal(
      env.GITHUB_REF,
      "refs/heads/main",
      "Dispatch SDK releases from main",
    )
    assert.equal(
      env.SDK_DIST_TAG,
      expected,
      "Dist-tag does not match the package version",
    )
  } else {
    assert.equal(env.GITHUB_EVENT_NAME, "push", "Unsupported release event")
    assert.equal(
      env.GITHUB_REF,
      `refs/tags/sdk-v${version}`,
      "SDK tag must match the packed version",
    )
  }
  return expected
}
