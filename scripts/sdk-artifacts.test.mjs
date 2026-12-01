import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  copyFileSync,
  existsSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { releaseTag, verifySdkPair } from "./sdk-artifacts.mjs"

function fixture(t, mutate = () => {}, omit) {
  const directory = mkdtempSync(join(tmpdir(), "flowmark-sdk-pair-test-"))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  ;["core", "node"].forEach((kind) => {
    if (kind === omit) return
    const exports = Object.fromEntries(
      (kind === "core"
        ? ["."]
        : [".", "./next", "./browser", "./next/proxy", "./proxy", "./read"]
      ).map((entry, index) => [
        entry,
        { types: `./dist/${index}.d.ts`, import: `./dist/${index}.js` },
      ]),
    )
    const manifest = {
      name: `@flowmarkdev/${kind}`,
      version: "0.4.1",
      main: "./dist/index.js",
      types: "./dist/index.d.ts",
      engines: { node: ">=20.19" },
      exports: { ...exports, "./package.json": "./package.json" },
      dependencies: kind === "node" ? { "@flowmarkdev/core": "0.4.1" } : {},
    }
    const folder = join(directory, kind, "package")
    mkdirSync(join(folder, "dist"), { recursive: true })
    ;[
      manifest.main,
      manifest.types,
      ...Object.values(exports).flatMap(Object.values),
    ].forEach((file) => writeFileSync(join(folder, file), "export {}"))
    mutate(manifest, kind, folder)
    writeFileSync(join(folder, "package.json"), JSON.stringify(manifest))
    assert.equal(
      spawnSync("tar", [
        "-czf",
        join(directory, `flowmarkdev-${kind}-fixture.tgz`),
        "-C",
        join(directory, kind),
        "package",
      ]).status,
      0,
    )
  })
  return directory
}

test("accepts one complete packed pair without rebuilding", (t) => {
  const directory = fixture(t)
  assert.deepEqual(verifySdkPair(directory), {
    core: join(directory, "flowmarkdev-core-fixture.tgz"),
    node: join(directory, "flowmarkdev-node-fixture.tgz"),
    version: "0.4.1",
  })
})

const invalid = [
  [
    "version mismatch",
    (m, kind) => {
      if (kind === "node") m.version = "0.4.2"
    },
  ],
  [
    "workspace dependency",
    (m) => {
      m.dependencies.unsafe = "workspace:*"
    },
  ],
  [
    "non-exact core dependency",
    (m, kind) => {
      if (kind === "node") m.dependencies["@flowmarkdev/core"] = "^0.4.1"
    },
  ],
  [
    "wrong core dependency",
    (m, kind) => {
      if (kind === "node") m.dependencies["@flowmarkdev/core"] = "0.4.0"
    },
  ],
  [
    "missing main",
    (m) => {
      delete m.main
    },
  ],
  [
    "missing types",
    (m) => {
      delete m.types
    },
  ],
  [
    "missing public entry",
    (m, kind) => {
      if (kind === "node") delete m.exports["./read"]
    },
  ],
  [
    "missing entry declarations",
    (m) => {
      delete m.exports["."].types
    },
  ],
  [
    "missing entry file",
    (m, kind, folder) => {
      rmSync(join(folder, "dist/0.js"))
    },
  ],
  [
    "missing declaration file",
    (m, kind, folder) => {
      rmSync(join(folder, "dist/0.d.ts"))
    },
  ],
  [
    "invalid package identity",
    (m) => {
      m.name = "@flowmarkdev/wrong"
    },
  ],
  [
    "invalid version",
    (m) => {
      m.version = "not-a-version"
    },
  ],
  [
    "unsupported Node change",
    (m) => {
      m.engines.node = ">=24"
    },
  ],
]
invalid.forEach(([label, mutate]) =>
  test(`rejects ${label} before consumers or publishing`, (t) => {
    const directory = fixture(t, mutate)
    assert.throws(() => verifySdkPair(directory))
    const output = join(directory, "outputs")
    const result = spawnSync(
      process.execPath,
      ["scripts/release-verify.mjs", "--packs", directory],
      { encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: output } },
    )
    assert.notEqual(result.status, 0)
    assert.equal(existsSync(output), false, "No publish inputs on failure")
    assert.doesNotMatch(
      result.stdout,
      /Release verification passed|PASS packed/,
    )
  }),
)

test("rejects missing, duplicate and unreadable tarballs", (t) => {
  const directory = fixture(t, undefined, "node")
  assert.throws(() => verifySdkPair(directory), /exactly one node/)
  copyFileSync(
    join(directory, "flowmarkdev-core-fixture.tgz"),
    join(directory, "flowmarkdev-core-other.tgz"),
  )
  assert.throws(() => verifySdkPair(directory), /exactly one core/)
  rmSync(join(directory, "flowmarkdev-core-other.tgz"))
  writeFileSync(
    join(directory, "flowmarkdev-core-fixture.tgz"),
    "not a tarball",
  )
  assert.throws(() => verifySdkPair(directory), /Cannot read core/)
})

test("release policy binds main, exact SDK version and dist-tag", () => {
  const dispatch = {
    GITHUB_EVENT_NAME: "workflow_dispatch",
    GITHUB_REF: "refs/heads/main",
    SDK_DIST_TAG: "latest",
  }
  assert.equal(releaseTag("0.4.1", dispatch, true), "latest")
  assert.equal(
    releaseTag("0.5.0-rc.1", { ...dispatch, SDK_DIST_TAG: "alpha" }, true),
    "alpha",
  )
  assert.throws(() => releaseTag("0.4.1", dispatch, false), /belong to main/)
  assert.throws(
    () =>
      releaseTag(
        "0.4.1",
        { ...dispatch, GITHUB_REF: "refs/heads/staging" },
        true,
      ),
    /from main/,
  )
  assert.throws(
    () => releaseTag("0.4.1", { ...dispatch, SDK_DIST_TAG: "alpha" }, true),
    /Dist-tag/,
  )
  assert.throws(() => releaseTag("0.5.0-rc.1", dispatch, true), /Dist-tag/)
  assert.throws(
    () =>
      releaseTag(
        "0.4.1",
        { ...dispatch, SDK_DIST_TAG: "latest; echo unsafe" },
        true,
      ),
    /Dist-tag/,
  )
  const push = (version) => ({
    GITHUB_EVENT_NAME: "push",
    GITHUB_REF: `refs/tags/sdk-v${version}`,
  })
  assert.equal(releaseTag("0.4.1", push("0.4.1"), true), "latest")
  assert.equal(releaseTag("0.5.0-beta.2", push("0.5.0-beta.2"), true), "alpha")
  assert.throws(
    () => releaseTag("0.4.1", push("0.4.2"), true),
    /match the packed version/,
  )
  assert.throws(
    () =>
      releaseTag(
        "0.4.1",
        { ...push("0.4.1"), GITHUB_EVENT_NAME: "pull_request" },
        true,
      ),
    /Unsupported/,
  )
})
