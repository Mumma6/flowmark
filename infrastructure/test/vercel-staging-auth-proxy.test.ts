import assert from "node:assert/strict"
import test from "node:test"
import * as pulumi from "@pulumi/pulumi"
import type { MockResourceArgs } from "@pulumi/pulumi/runtime"
import { Array } from "effect"
import { importNonprodVercelBindings } from "../vercel-nonprod"

const registered: MockResourceArgs[] = []
pulumi.runtime.setMocks(
  {
    newResource: (args) => {
      registered.push(args)
      return { id: args.id ?? args.name, state: args.inputs }
    },
    call: ({ inputs }) => inputs,
  },
  "flowmark-infrastructure",
  "nonprod",
  true,
)

Array.forEach([undefined, 1], (version) => {
  const scenario =
    version === undefined
      ? "without a version bump"
      : "with an explicit version"
  test(`only the two Staging proxy bindings adopt the shared secret ${scenario}`, async () => {
    const start = registered.length
    const config: Record<string, string> = {
      importVercelBindings: "true",
      importStagingAuthProxyBindings: "true",
      stagingAuthProxySecret: "synthetic-staging-proxy-secret",
      ...(version === undefined
        ? {}
        : { stagingAuthProxySecretVersion: String(version) }),
      vercelTeamId: "team_fixture",
      vercelApiProjectId: "prj_api",
      vercelDashboardProjectId: "prj_dashboard",
      vercelWebProjectId: "prj_web",
      previewDatabaseUrl: "postgres://fixture-preview",
      stagingDatabaseUrl: "postgres://fixture-staging",
      previewBetterAuthSecret: "fixture-preview-secret",
      stagingBetterAuthSecret: "fixture-staging-secret",
      previewProtectionBypass: "fixture-bypass",
    }
    const names = [
      ...Array.flatMap(["preview", "staging"], (stage) =>
        Array.map(
          [
            "database-url",
            "better-auth-secret",
            "better-auth-url",
            "flowmark-dashboard-origin",
            "flowmark-database-branch",
          ],
          (key) => `api-${stage}-${key}`,
        ),
      ),
      "dashboard-preview-flowmark-vercel-protection-bypass",
      "dashboard-staging-flowmark-api-url",
      "web-staging-next-public-flowmark-app-url",
      "api-staging-flowmark-auth-proxy-secret",
      "dashboard-staging-flowmark-auth-proxy-secret",
    ]
    Array.forEach(names, (name) => {
      config[`${name}-id`] = `env-${name}`
      config[`${name}-value`] = "https://fixture.example.test"
    })
    pulumi.runtime.setAllConfig(
      Object.fromEntries(
        Object.entries(config).map(([key, value]) => [
          `flowmark-infrastructure:${key}`,
          value,
        ]),
      ),
    )
    const ids = importNonprodVercelBindings()
    await new Promise<void>((resolve) => {
      pulumi.all(ids).apply(() => resolve())
    })
    const bindings = Array.filter(
      registered.slice(start),
      (r) =>
        r.type ===
        "vercel:index/projectEnvironmentVariable:ProjectEnvironmentVariable",
    )
    assert.equal(bindings.length, 15)
    const proxy = Array.filter(
      bindings,
      (r) => r.inputs.key === "FLOWMARK_AUTH_PROXY_SECRET",
    )
    assert.equal(proxy.length, 2)
    Array.forEach(proxy, (binding) => {
      assert.deepEqual(binding.inputs.targets, ["preview"])
      assert.equal(binding.inputs.gitBranch, "staging")
      assert.equal(binding.inputs.sensitive, true)
      assert.equal(binding.inputs.visibility, "secret")
      assert.equal(binding.inputs.value, undefined)
      assert.ok(binding.inputs.valueWo)
      assert.equal(binding.inputs.valueWoVersion, version)
      assert.ok(binding.id?.startsWith("write-only:team_fixture/prj_"))
      assert.ok(["prj_api", "prj_dashboard"].includes(binding.inputs.projectId))
    })
    const others = Array.filter(
      bindings,
      (r) => r.inputs.key !== "FLOWMARK_AUTH_PROXY_SECRET",
    )
    Array.forEach(others, (binding) => {
      assert.equal(binding.inputs.valueWoVersion, undefined)
    })
  })
})
