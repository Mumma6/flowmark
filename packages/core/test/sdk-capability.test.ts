import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import {
  ingestionPendingExplanation,
  missingExportExplanation,
  mismatchedPairExplanation,
  sdkCapabilityGuidance,
  selectSdkCapability,
  unsupportedRuntimeExplanation,
  type SdkInstall,
} from "../src/sdk-capability.js"
import { buildNodeBootstrapPrPlan } from "../src/repository-installation.js"

const lockfile = (node: string, core: string) => `importers:
  .:
    dependencies:
      "@flowmarkdev/node":
        specifier: ${node}
        version: ${node}
      "@flowmarkdev/core":
        specifier: ${core}
        version: ${core}
`

const install = (overrides: Partial<SdkInstall> = {}): SdkInstall => ({
  runtime: "v22.14.0",
  lockfile: lockfile("0.4.1", "0.4.1"),
  node: {
    version: "0.4.1",
    entry: `export { createFlowmark, createRuntimeObservationEmitter } from "./index.js"`,
  },
  core: {
    version: "0.4.1",
    entry: `export { createArtifactManifest } from "./artifact-manifest.js"`,
  },
  ...overrides,
})

describe("installed SDK capability", () => {
  it("admits the bound path only when the entry points and lockfile pair agree", () => {
    expect(selectSdkCapability(install())).toEqual({
      path: "bound",
      reason: "supported",
      explanation: null,
    })
    expect(
      selectSdkCapability(
        install({
          lockfile: lockfile("link:../../packages/sdk", "link:../core"),
        }),
      ).path,
    ).toBe("bound")
    expect(
      selectSdkCapability(
        install({
          lockfile: `importers:
  .:
    dependencies:
      '@flowmarkdev/node':
        specifier: file:../flowmarkdev-node-0.4.1.tgz
        version: file:../flowmarkdev-node-0.4.1.tgz(@flowmarkdev/core@file:../flowmarkdev-core-0.4.1.tgz)
      '@flowmarkdev/core':
        specifier: file:../flowmarkdev-core-0.4.1.tgz
        version: file:../flowmarkdev-core-0.4.1.tgz
`,
        }),
      ).path,
    ).toBe("bound")
  })

  it("keeps a historical basic surface on ingestion when the version strings match", () => {
    expect(
      selectSdkCapability(
        install({
          node: {
            version: "0.4.1",
            entry: "export { createFlowmark }",
          },
          core: {
            version: "0.4.1",
            entry: "export { WorkflowNameSchema }",
          },
        }),
      ),
    ).toEqual({
      path: "ingestion",
      reason: "basic-surface",
      explanation: ingestionPendingExplanation,
    })
  })

  it("explains a missing export, mismatched pair or unsupported runtime before credentials", () => {
    expect(
      selectSdkCapability(
        install({
          core: { version: "0.4.1", entry: "export { WorkflowNameSchema }" },
        }),
      ),
    ).toMatchObject({
      path: "blocked",
      reason: "missing-export",
      explanation: missingExportExplanation,
    })
    expect(
      selectSdkCapability(
        install({
          node: {
            version: "0.4.1",
            entry: "export { createFlowmark }",
          },
          core: {
            version: "0.4.1",
            entry: "export { createArtifactManifest }",
          },
        }),
      ).reason,
    ).toBe("missing-export")
    expect(
      selectSdkCapability(
        install({
          core: {
            version: "0.4.0",
            entry: "export { createArtifactManifest }",
          },
          lockfile: lockfile("0.4.1", "0.4.0"),
        }),
      ),
    ).toMatchObject({
      reason: "mismatched-pair",
      explanation: mismatchedPairExplanation,
    })
    expect(selectSdkCapability(install({ runtime: "v20.18.9" }))).toMatchObject(
      {
        reason: "unsupported-runtime",
        explanation: unsupportedRuntimeExplanation,
      },
    )
    expect(
      selectSdkCapability(
        install({
          lockfile: JSON.stringify({
            packages: {
              "node_modules/@flowmarkdev/node": { version: "0.4.1" },
              "node_modules/@flowmarkdev/core": { version: "0.4.0" },
            },
          }),
          core: {
            version: "0.4.0",
            entry: "export { createArtifactManifest }",
          },
        }),
      ).reason,
    ).toBe("mismatched-pair")
    const guidance = sdkCapabilityGuidance()
    expect(guidance).toContain(missingExportExplanation)
    expect(guidance).toContain(mismatchedPairExplanation)
    expect(guidance).toContain(unsupportedRuntimeExplanation)
    expect(guidance).toContain(ingestionPendingExplanation)
    expect(guidance.indexOf("Stop before setting credentials")).toBeLessThan(
      guidance.indexOf("use the bound question path"),
    )
    const plan = buildNodeBootstrapPrPlan({
      projectId: "00000000-0000-4000-8000-000000000001",
      installationId: "00000000-0000-4000-8000-000000000002",
      bindingId: "00000000-0000-4000-8000-000000000003",
      repository: "example/bookings",
      service: "worker",
      environment: "production",
      policy: {
        allowedNamespaces: [{ kind: "change", namespace: "payment.request" }],
        retentionDays: 30,
        maxEventBytes: 16_384,
        maxOverheadMs: 10,
        maxEventsPerMinute: 600,
        allowRawPayloads: false,
      },
      coldStartStatus: "pending-deployment-receipt",
      apiOrigin: "https://api.flowmark.dev",
      mcpOrigin: "https://api.flowmark.dev/mcp",
    })
    const sdkGuide = readFileSync(
      new URL("../../../apps/docs/content/docs/sdk.mdx", import.meta.url),
      "utf8",
    )
    expect(plan.body).toContain(guidance)
    expect(sdkGuide).toContain(guidance)
    expect(plan.body.indexOf(guidance)).toBeLessThan(
      plan.body.indexOf("FLOWMARK_API_KEY"),
    )
    expect(sdkGuide.indexOf(guidance)).toBeLessThan(
      sdkGuide.indexOf("FLOWMARK_API_KEY"),
    )
  })
})
