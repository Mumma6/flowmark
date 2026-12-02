import { Array, Match, Option, Schema } from "effect"

const boundNodeExport = "createRuntimeObservationEmitter"
const boundCoreExport = "createArtifactManifest"
const basicClientExport = "createFlowmark"

export const unsupportedRuntimeExplanation =
  "Unsupported runtime. This SDK requires Node.js 20.19 or newer. Stop before setting credentials."
export const mismatchedPairExplanation =
  "Mismatched SDK pair. The lockfile must resolve @flowmarkdev/node and @flowmarkdev/core to one paired release. Stop before setting credentials."
export const missingExportExplanation =
  "Missing SDK export. The bound path needs createRuntimeObservationEmitter from @flowmarkdev/node and createArtifactManifest from @flowmarkdev/core. Stop before setting credentials."
export const ingestionPendingExplanation =
  "Bound question pending. The installed SDK can ingest workflows and does not provide the observation emitter and manifest builder."

/** Identical instructions for the served guide, SDK guide and generated plan. */
export const sdkCapabilityGuidance = () =>
  [
    "## Select the path the installed SDK supports",
    "",
    "Inspect the runtime, the repository lockfile, and the installed package entry points. Do not choose a path from matching version strings. Do not query a registry or install a package to discover an API.",
    "",
    unsupportedRuntimeExplanation,
    "",
    mismatchedPairExplanation,
    "",
    missingExportExplanation,
    "",
    ingestionPendingExplanation,
    "",
    "When both bound exports are present, the lockfile pair matches, and the runtime is supported, use the bound question path.",
  ].join("\n")

export type SdkPackageSurface = {
  readonly version: string
  readonly entry: string
}

export type SdkInstall = {
  readonly runtime: string
  readonly lockfile: string
  readonly node: SdkPackageSurface
  readonly core: SdkPackageSurface
}

export type SdkCapability = {
  readonly path: "bound" | "ingestion" | "blocked"
  readonly reason:
    | "supported"
    | "basic-surface"
    | "unsupported-runtime"
    | "mismatched-pair"
    | "missing-export"
  readonly explanation: string | null
}

const NpmLockSchema = Schema.Struct({
  packages: Schema.optional(
    Schema.Record(
      Schema.String,
      Schema.Struct({ version: Schema.optional(Schema.String) }),
    ),
  ),
})

const exportedEntryNames = (source: string) => {
  const listed = Array.flatMap(
    Array.fromIterable(source.matchAll(/export\s+(?:type\s+)?\{([^}]+)\}/g)),
    ([, group]) =>
      Array.getSomes(
        Array.map((group ?? "").split(","), (part) => {
          const name =
            part
              .trim()
              .split(/\s+as\s+/)[0]
              ?.trim() ?? ""
          return /^[A-Za-z_$][\w$]*$/.test(name)
            ? Option.some(name)
            : Option.none()
        }),
      ),
  )
  const declared = Array.map(
    Array.fromIterable(
      source.matchAll(
        /export\s+(?:declare\s+)?(?:async\s+)?(?:function|const|class)\s+([A-Za-z_$][\w$]*)/g,
      ),
    ),
    ([, name]) => name ?? "",
  )
  return Array.dedupe([...listed, ...declared])
}

const yamlVersions = (lockfile: string, name: string) =>
  Array.filter(
    Array.map(
      Array.fromIterable(
        lockfile.matchAll(
          new RegExp(
            `['"]?${name}['"]?:\\s*\\n(?:[^\\n]*\\n){0,6}?\\s*version:\\s*([^\\s#]+)`,
            "g",
          ),
        ),
      ),
      ([, version]) => version ?? "",
    ),
    (version) => version.length > 0,
  )

const jsonVersions = (lockfile: string, name: string) =>
  Option.match(
    Schema.decodeUnknownOption(Schema.fromJsonString(NpmLockSchema))(lockfile),
    {
      onNone: () => [] as readonly string[],
      onSome: (lock) => {
        const version = lock.packages?.[`node_modules/${name}`]?.version
        return version ? [version] : []
      },
    },
  )

const lockfileVersions = (lockfile: string, name: string) =>
  lockfile.trimStart().startsWith("{")
    ? jsonVersions(lockfile, name)
    : yamlVersions(lockfile, name)

const concreteVersions = (versions: readonly string[]) =>
  Array.getSomes(
    Array.map(versions, (version) =>
      /^(?:link:|file:)/.test(version) ? Option.none() : Option.some(version),
    ),
  )

const pairMatches = (install: SdkInstall) => {
  const nodeVersions = lockfileVersions(install.lockfile, "@flowmarkdev/node")
  const coreVersions = lockfileVersions(install.lockfile, "@flowmarkdev/core")
  const nodeAgrees = Array.every(
    concreteVersions(nodeVersions),
    (version) => version === install.node.version,
  )
  const coreAgrees = Array.every(
    concreteVersions(coreVersions),
    (version) => version === install.core.version,
  )
  return (
    nodeVersions.length > 0 &&
    coreVersions.length > 0 &&
    nodeAgrees &&
    coreAgrees &&
    install.node.version === install.core.version
  )
}

const runtimeSupported = (runtime: string) => {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(runtime.trim())
  if (!match?.[1] || !match[2]) {
    return false
  }
  const major = Number(match[1])
  const minor = Number(match[2])
  return major > 20 || (major === 20 && minor >= 19)
}

const blocked = (
  reason: "unsupported-runtime" | "mismatched-pair" | "missing-export",
  explanation: string,
): SdkCapability => ({ path: "blocked", reason, explanation })

/**
 * Choose ingestion or the bound question path from the local install.
 * Version strings alone never admit the bound path.
 */
export const selectSdkCapability = (install: SdkInstall): SdkCapability => {
  const nodeExports = exportedEntryNames(install.node.entry)
  const coreExports = exportedEntryNames(install.core.entry)
  const facts = {
    runtimeSupported: runtimeSupported(install.runtime),
    pairMatches: pairMatches(install),
    nodeBound: nodeExports.includes(boundNodeExport),
    coreBound: coreExports.includes(boundCoreExport),
    basicClient: nodeExports.includes(basicClientExport),
  }
  return Match.value(facts).pipe(
    Match.when({ runtimeSupported: false }, () =>
      blocked("unsupported-runtime", unsupportedRuntimeExplanation),
    ),
    Match.when({ pairMatches: false }, () =>
      blocked("mismatched-pair", mismatchedPairExplanation),
    ),
    Match.when({ nodeBound: true, coreBound: true }, () => ({
      path: "bound" as const,
      reason: "supported" as const,
      explanation: null,
    })),
    Match.when(
      ({ nodeBound, coreBound }) => nodeBound !== coreBound,
      () => blocked("missing-export", missingExportExplanation),
    ),
    Match.when({ basicClient: true }, () => ({
      path: "ingestion" as const,
      reason: "basic-surface" as const,
      explanation: ingestionPendingExplanation,
    })),
    Match.orElse(() => blocked("missing-export", missingExportExplanation)),
  )
}
