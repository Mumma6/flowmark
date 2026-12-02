import { Array, HashSet, Match, Schema } from "effect"
import {
  AGENT_ENTRY_START,
  AGENT_ENTRY_END,
  CURSOR_AGENT_ENTRY_PATH,
  REPOSITORY_INSTRUCTION_PATH,
  mergeAgentEntryInstruction,
  renderAgentEntryInstruction,
  renderCursorAgentEntryRule,
} from "./agent-entry.js"
import { ArtifactManifestSchema } from "./artifact-manifest.js"
import { sdkCapabilityGuidance } from "./sdk-capability.js"
import {
  RuntimeProbeReferenceSchema,
  RuntimeReferenceSchema,
  RuntimeReferenceKindSchema,
  RuntimeReferenceNamespaceSchema,
} from "./runtime-observation.js"

const Uuid = Schema.String.check(Schema.isUUID())
const RepositorySlug = Schema.String.check(
  Schema.isPattern(
    /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,38}\/[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/,
  ),
)
const ScopeName = Schema.String.check(
  Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/),
)
const ExternalInstallationId = Schema.String.check(
  Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/),
)
const DeliveryId = Schema.String.check(
  Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/),
)
const IsoTimestamp = Schema.String.check(
  Schema.isMinLength(20),
  Schema.isMaxLength(40),
  Schema.makeFilter((value) => Number.isFinite(Date.parse(value))),
)
const BoundedUrl = Schema.String.check(
  Schema.isMinLength(8),
  Schema.isMaxLength(256),
  Schema.makeFilter((value) => {
    try {
      const parsed = new URL(value)
      return parsed.protocol === "https:" || parsed.protocol === "http:"
    } catch {
      return false
    }
  }),
)

export const RepositoryHostSchema = Schema.Literal("github")
export type RepositoryHost = typeof RepositoryHostSchema.Type

export const RepositoryRuntimeSchema = Schema.Literal("node")
export type RepositoryRuntime = typeof RepositoryRuntimeSchema.Type

export const RepositoryAllowedNamespaceSchema = Schema.Struct({
  kind: RuntimeReferenceKindSchema,
  namespace: RuntimeReferenceNamespaceSchema,
})
export type RepositoryAllowedNamespace =
  typeof RepositoryAllowedNamespaceSchema.Type

export const RepositoryCollectionPolicySchema = Schema.Struct({
  allowedNamespaces: Schema.Array(RepositoryAllowedNamespaceSchema).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(12),
    Schema.makeFilter((entries) => {
      const keys = HashSet.fromIterable(
        Array.map(entries, (entry) => `${entry.kind}:${entry.namespace}`),
      )
      return HashSet.size(keys) === entries.length
    }),
  ),
  retentionDays: Schema.Int.check(
    Schema.isBetween({ minimum: 1, maximum: 90 }),
  ),
  maxEventBytes: Schema.Int.check(
    Schema.isBetween({ minimum: 1024, maximum: 65_536 }),
  ),
  maxOverheadMs: Schema.Int.check(
    Schema.isBetween({ minimum: 1, maximum: 100 }),
  ),
  maxEventsPerMinute: Schema.Int.check(
    Schema.isBetween({ minimum: 1, maximum: 10_000 }),
  ),
  allowRawPayloads: Schema.Literal(false),
})
export type RepositoryCollectionPolicy =
  typeof RepositoryCollectionPolicySchema.Type

/** Namespaces and event bytes are enforced. Retention, overhead and rate are not. */
export const describeCollectionPolicy = (
  policy: RepositoryCollectionPolicy,
) => {
  const namespaces = Array.map(
    policy.allowedNamespaces,
    (entry) => `${entry.kind}:${entry.namespace}`,
  ).join(", ")
  return {
    enforced: `Enforced: namespaces ${namespaces} and max decoded event bytes ${policy.maxEventBytes}.`,
    declared: `Declared budgets, not enforced and not physical cleanup: retention ${policy.retentionDays} days, overhead estimate ${policy.maxOverheadMs} ms, rate ${policy.maxEventsPerMinute}/min.`,
  }
}

export const RepositoryInstallationStatusSchema = Schema.Literals([
  "pending-verification",
  "active",
  "revoked",
])
export type RepositoryInstallationStatus =
  typeof RepositoryInstallationStatusSchema.Type

export const RepositoryColdStartStatusSchema = Schema.Literals([
  "pending-deployment-receipt",
  "pending-eligible-traffic",
  "verified-disposable-read",
])
export type RepositoryColdStartStatus =
  typeof RepositoryColdStartStatusSchema.Type

const PermissionLevel = Schema.Literals(["none", "read", "write"])

export const RepositoryWriterPermissionGrantSchema = Schema.Struct({
  contents: PermissionLevel,
  pullRequests: PermissionLevel,
  metadata: Schema.Literals(["none", "read"]),
  administration: Schema.optional(PermissionLevel),
  canMerge: Schema.optional(Schema.Boolean),
})
export type RepositoryWriterPermissionGrant =
  typeof RepositoryWriterPermissionGrantSchema.Type

export const DelegatedGrantLinkSchema = Schema.Struct({
  authorizationCodeId: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(128),
  ),
  clientId: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(128)),
})
export type DelegatedGrantLink = typeof DelegatedGrantLinkSchema.Type

export const RepositoryInstallationCreateSchema = Schema.Struct({
  projectId: Uuid,
  host: RepositoryHostSchema,
  runtime: RepositoryRuntimeSchema,
  repository: RepositorySlug,
  service: ScopeName,
  environment: ScopeName,
  externalInstallationId: ExternalInstallationId,
  policy: RepositoryCollectionPolicySchema,
  delegatedGrantFamily: Schema.optional(DelegatedGrantLinkSchema),
})
export type RepositoryInstallationCreate =
  typeof RepositoryInstallationCreateSchema.Type

export const RepositoryInstallationRevokeSchema = Schema.Struct({
  projectId: Uuid,
  installationId: Uuid,
})
export type RepositoryInstallationRevoke =
  typeof RepositoryInstallationRevokeSchema.Type

export const RepositoryInstallationEventSchema = Schema.Struct({
  deliveryId: DeliveryId,
  sentAt: IsoTimestamp,
  host: RepositoryHostSchema,
  externalInstallationId: ExternalInstallationId,
  repository: RepositorySlug,
  action: Schema.Literals([
    "created",
    "updated",
    "repositories_removed",
    "deleted",
    "suspend",
  ]),
  repositories: Schema.Array(RepositorySlug).check(Schema.isMaxLength(200)),
  permissions: RepositoryWriterPermissionGrantSchema,
})
export type RepositoryInstallationEvent =
  typeof RepositoryInstallationEventSchema.Type

export const RepositoryInstallationPlanReadSchema = Schema.Struct({
  projectId: Uuid,
  installationId: Uuid,
  generation: Uuid,
  apiOrigin: BoundedUrl,
  mcpOrigin: Schema.optional(BoundedUrl),
})
export type RepositoryInstallationPlanRead =
  typeof RepositoryInstallationPlanReadSchema.Type

export const RepositoryInstallationBootstrapInputSchema = Schema.Struct({
  projectId: Uuid,
  installationId: Uuid,
  apiOrigin: BoundedUrl,
  mcpOrigin: Schema.optional(BoundedUrl),
  permissions: RepositoryWriterPermissionGrantSchema,
})
export type RepositoryInstallationBootstrapInput =
  typeof RepositoryInstallationBootstrapInputSchema.Type

export const RepositoryInstallationVerifyReadbackSchema = Schema.Struct({
  requiredReference: Schema.optional(RuntimeReferenceSchema),
  projectId: Uuid,
  installationId: Uuid,
  runId: Uuid,
  deploymentId: RuntimeProbeReferenceSchema.fields.deploymentId,
  artifactDigest: ArtifactManifestSchema.fields.artifactDigest,
  probeId: RuntimeProbeReferenceSchema.fields.probeId,
})
export type RepositoryInstallationVerifyReadback =
  typeof RepositoryInstallationVerifyReadbackSchema.Type

export type WriterPermissionEvaluation =
  | { readonly status: "allowed" }
  | { readonly status: "grant-narrowed"; readonly missing: readonly string[] }
  | {
      readonly status: "policy-escalation-rejected"
      readonly excess: readonly string[]
    }

/**
 * Enforce narrow PR-writer authority: may write branches and open/update PRs only.
 * Cannot merge, administer repositories, read runtime payloads, or escalate collection policy.
 */
export function evaluateWriterPermissions(
  grant: RepositoryWriterPermissionGrant,
): WriterPermissionEvaluation {
  const excess = Array.filter(
    [
      grant.canMerge === true ? "merge" : "",
      grant.administration && grant.administration !== "none"
        ? `administration:${grant.administration}`
        : "",
    ],
    (item) => item.length > 0,
  )
  if (excess.length > 0) {
    return { status: "policy-escalation-rejected", excess }
  }
  const missing = Array.filter(
    [
      grant.contents !== "write" ? "contents:write" : "",
      grant.pullRequests !== "write" ? "pullRequests:write" : "",
      grant.metadata !== "read" ? "metadata:read" : "",
    ],
    (item) => item.length > 0,
  )
  if (missing.length > 0) {
    return { status: "grant-narrowed", missing }
  }
  return { status: "allowed" }
}

export const SECRET_MATERIAL_PATTERNS = [
  /\bfmk_[a-zA-Z0-9_-]{12,}\b/,
  /\bfmd_[a-f0-9]{16,}\b/,
  /\bfmw_[a-zA-Z0-9_-]{12,}\b/,
  /\bfmr_[a-zA-Z0-9_-]{12,}\b/,
  /\bgh[psou]_[a-zA-Z0-9]{16,}\b/,
  /\bgithub_pat_[a-zA-Z0-9_]{20,}\b/,
  /Bearer\s+[a-zA-Z0-9._-]{16,}/,
  /BEGIN [A-Z ]*PRIVATE KEY/,
] as const

export function containsSecretMaterial(
  content: string,
  extraSecrets: ReadonlyArray<string> = [],
): boolean {
  const matchesPattern = Array.some(SECRET_MATERIAL_PATTERNS, (pattern) =>
    pattern.test(content),
  )
  if (matchesPattern) {
    return true
  }
  return Array.some(
    extraSecrets,
    (secret) => secret.length >= 8 && content.includes(secret),
  )
}

export function bootstrapBranchName(service: string, environment: string) {
  return `flowmark/connect-${service}-${environment}`
}

export function describeColdStartState(status: RepositoryColdStartStatus) {
  return Match.value(status).pipe(
    Match.when("pending-deployment-receipt", () => ({
      readyForLiveTraffic: false,
      pending:
        "Awaiting first deployment receipt (POST /v1/deployments) and disposable verification readback.",
    })),
    Match.when("pending-eligible-traffic", () => ({
      readyForLiveTraffic: false,
      pending:
        "Disposable readback verified. Awaiting eligible deployed traffic in the bound environment.",
    })),
    Match.when("verified-disposable-read", () => ({
      readyForLiveTraffic: false,
      pending:
        "Disposable readback verified. Awaiting first deployed receipt and eligible live traffic.",
    })),
    Match.exhaustive,
  )
}

export type BootstrapPullRequestFile = Readonly<{
  readonly path: string
  readonly content: string
}>

export type BootstrapPullRequestPlan = Readonly<{
  readonly branch: string
  readonly title: string
  readonly body: string
  readonly files: ReadonlyArray<BootstrapPullRequestFile>
  readonly agentEntry: Readonly<{
    readonly instructionPath: typeof REPOSITORY_INSTRUCTION_PATH
    readonly instruction: string
    readonly operation: "merge-marked-section"
    readonly preview: string | null
  }>
}>

export function buildNodeBootstrapPrPlan(input: {
  readonly projectId: string
  readonly installationId: string
  readonly bindingId: string
  readonly repository: string
  readonly service: string
  readonly environment: string
  readonly policy: RepositoryCollectionPolicy
  readonly coldStartStatus: RepositoryColdStartStatus
  readonly apiOrigin: string
  readonly mcpOrigin: string
  readonly existingInstructions?: string
}): BootstrapPullRequestPlan {
  const branch = bootstrapBranchName(input.service, input.environment)
  const coldStart = describeColdStartState(input.coldStartStatus)
  const config = {
    version: 1,
    host: "github",
    runtime: "node",
    projectId: input.projectId,
    installationId: input.installationId,
    bindingId: input.bindingId,
    repository: input.repository,
    service: input.service,
    environment: input.environment,
    apiOrigin: input.apiOrigin,
    mcpOrigin: input.mcpOrigin,
    policy: input.policy,
    authorities: {
      delegatedEvidenceRead: "mcp-oauth-or-read-key",
      repositoryPrWriter: "github-installation-pr-only",
      deploymentAttestation: "deployment-binding-token",
      ingestion: "server-write-key",
    },
    secretEnvironmentVariables: {
      ingestionWriteKey: "FLOWMARK_API_KEY",
      referenceHmacKey: "FLOWMARK_REFERENCE_KEY",
      deploymentAttestationToken: "FLOWMARK_DEPLOYMENT_TOKEN",
    },
    coldStart: {
      status: input.coldStartStatus,
      pending: coldStart.pending,
    },
  }
  const namespacesLiteral = JSON.stringify(
    input.policy.allowedNamespaces,
    null,
    2,
  )
  const runtimeMemorySource = `import {
  createFlowmark,
  createRuntimeObservationEmitter,
} from "@flowmarkdev/node"

const allowedNamespaces = ${namespacesLiteral} as const
const deploymentId = process.env.FLOWMARK_DEPLOYMENT_ID
const artifactDigest = process.env.FLOWMARK_ARTIFACT_DIGEST
const probeId = process.env.FLOWMARK_PROBE_ID

// Stays unbound until deployment id, artifact digest and probe id are all set.
export const flowmark = createFlowmark({
  environment: ${JSON.stringify(input.environment)},
  ...(deploymentId && artifactDigest && probeId
    ? {
        deployment: {
          bindingId: ${JSON.stringify(input.bindingId)},
          deploymentId,
          artifactDigest,
          probeId,
        },
      }
    : {}),
})

export function createServiceObservationEmitter(serviceProbeId: string) {
  const referenceKey = process.env.FLOWMARK_REFERENCE_KEY
  return createRuntimeObservationEmitter({
    key: referenceKey ?? "",
    namespaces: [...allowedNamespaces],
    probe: {
      bindingId: ${JSON.stringify(input.bindingId)},
      deploymentId: deploymentId ?? "",
      artifactDigest: artifactDigest ?? "",
      probeId: serviceProbeId,
    },
  })
}
`
  const manifestScript = `import { createReadStream, existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { createHash } from "node:crypto"
import { createArtifactManifest } from "@flowmarkdev/core"

const [artifactPath, probesPath, revision, deploymentId] = process.argv.slice(2)
if (process.argv.length !== 6 || !artifactPath || !probesPath || !revision || !deploymentId) {
  console.error("Usage: node scripts/flowmark-manifest.mjs <artifact> <probes.json> <git-sha> <deployment-id>")
  process.exit(1)
}
const hash = createHash("sha256")
for await (const chunk of createReadStream(artifactPath)) {
  hash.update(chunk)
}
const artifactDigest = \`sha256:\${hash.digest("hex")}\`
const probes = JSON.parse(readFileSync(probesPath, "utf8"))
function readDeclarations(directory, limit) {
  const files = existsSync(directory)
    ? readdirSync(directory, { withFileTypes: true }).filter(
        (entry) => entry.isFile() && entry.name.endsWith(".json"),
      )
    : []
  if (files.length > limit) {
    throw new Error("Too many Flowmark declarations in " + directory)
  }
  return files.map(({ name }) =>
    JSON.parse(readFileSync(join(directory, name), "utf8")),
  )
}
const lessons = readDeclarations(".flowmark/lessons", 32)
const experiences = readDeclarations(".flowmark/experiences", 32)
const questionRevisions = readDeclarations(".flowmark/questions", 128).map(
  ({ id, revision }) => ({ id, revision }),
)
const retiredPath = ".flowmark/retired-lessons.json"
const manifest = createArtifactManifest({
  version: 1,
  repository: ${JSON.stringify(input.repository)},
  revision,
  artifactDigest,
  probes,
  ...(lessons.length > 0 ? { lessons } : {}),
  ...(experiences.length > 0 ? { experiences } : {}),
  ...(questionRevisions.length > 0 ? { questionRevisions } : {}),
  ...(existsSync(retiredPath) ? {
    retiredLessonIds: JSON.parse(readFileSync(retiredPath, "utf8")),
  } : {}),
})
console.log(JSON.stringify({ bindingId: ${JSON.stringify(input.bindingId)}, deploymentId, manifest }, null, 2))
`
  const bootstrapFixture =
    JSON.stringify(
      {
        version: 1,
        label: "fixture-readiness",
        bindingId: input.bindingId,
        repository: input.repository,
        service: input.service,
        environment: input.environment,
        allowedNamespaces: input.policy.allowedNamespaces,
        pending:
          "Author a versioned question and executable fixture with an expected case, look-alike and missing reference. Ingestion alone is not readiness.",
      },
      null,
      2,
    ) + "\n"
  const agentScope = {
    projectId: input.projectId,
    repository: input.repository,
    service: input.service,
    environment: input.environment,
    mcpOrigin: input.mcpOrigin,
    capabilities: { question: true, repair: true },
  }
  const agentInstruction = renderAgentEntryInstruction(agentScope)
  const title = `chore(flowmark): connect ${input.service} (${input.environment}) under runtime policy`
  const body = [
    `## Flowmark repository installation`,
    ``,
    `Connects **${input.repository}** (\`${input.service}\` / \`${input.environment}\`) for Node.js runtime memory under owner-approved policy.`,
    ``,
    sdkCapabilityGuidance(),
    ``,
    `### Repository instructions`,
    `Read the current AGENTS.md at the reviewed target revision. Merge only the section between \`${AGENT_ENTRY_START}\` and \`${AGENT_ENTRY_END}\`; preserve everything outside it. A missing file may be created, but a read/decode failure must stop the write. Use a conditional revision check, reread after conflicts, and do not commit unchanged content. AGENTS.md is deliberately absent from the replacement-file list.`,
    ``,
    `### Policy bounds`,
    `- Allowed reference namespaces: ${Array.map(
      input.policy.allowedNamespaces,
      (item) => `\`${item.kind}:${item.namespace}\``,
    ).join(", ")}`,
    `- ${describeCollectionPolicy(input.policy).enforced} Raw reference values are excluded by the emitter.`,
    `- ${describeCollectionPolicy(input.policy).declared}`,
    ``,
    `### Authority separation`,
    `- **Repository PR writer**: branches and PRs only; cannot merge, read protected runtime payloads, or escalate collection policy.`,
    `- **Deployment attestation**: store \`FLOWMARK_DEPLOYMENT_TOKEN\` in your deploy secret store for \`POST /v1/deployments\` (binding \`${input.bindingId}\`).`,
    `- **Ingestion**: store \`FLOWMARK_API_KEY\` and \`FLOWMARK_REFERENCE_KEY\` in server runtime secrets only.`,
    `- **Delegated evidence reads**: connect coding agents via MCP at \`${input.mcpOrigin}\` under a separate read grant. Cursor loads \`${CURSOR_AGENT_ENTRY_PATH}\`. Planning starts from the ticket and review starts from the diff.`,
    ``,
    `### First bound question (disposable fixture readiness)`,
    `1. Keep the quick ingestion check. Author a reviewed versioned question in \`.flowmark/questions/\` and an executable test with an expected case, its look-alike and a missing reference. \`.flowmark/bootstrap-fixture.json\` records scope only; it is not a test or a readiness verdict.`,
    `2. Declare the question's probes in probes.json with behavior revisions and source locations. Run \`node scripts/flowmark-manifest.mjs <built-artifact> <probes.json> <git-sha> <deployment-id>\`. Its output is the complete deployment callback body: bindingId, deploymentId and manifest. POST it to \`${input.apiOrigin}/v1/deployments\` using only the deployment attestation token.`,
    `3. Set FLOWMARK_DEPLOYMENT_ID and FLOWMARK_ARTIFACT_DIGEST from that accepted receipt; the helper already fixes the installation environment. Use createServiceObservationEmitter with each declared probe and the approved reference namespace. Drain flowmark.shutdown() at the fixture boundary.`,
    `4. With a separate diagnostic reader, call repositoryInstallation.verifyDisposableReadback with the reviewed requiredReference, then run.questionReadiness (HTTP procedures, not MCP tools) for the expected case, look-alike and missing link. Require verified; an empty marker or ingestion success is insufficient.`,
    `5. Call context_for_change with this project, repository, environment, source revision, file or symbol, bounded UTC window and the same question. Require both intended distinctions and citations. Denied or missing evidence stays unknown. Label the result fixture readiness, never observed production behavior.`,
    `6. If the repository writer is unconfigured, plan-only output does not create files, a branch, a PR, a receipt or a read grant. Apply the reviewed files and merge the marked instructions through the normal PR process; provision each credential separately before running these checks.`,
    ``,
    `### Cold-start status`,
    `${coldStart.pending}`,
    ``,
    `No secret values are included in this pull request.`,
  ].join("\n")

  return {
    branch,
    title,
    body,
    agentEntry: {
      instructionPath: REPOSITORY_INSTRUCTION_PATH,
      instruction: agentInstruction,
      operation: "merge-marked-section",
      preview:
        input.existingInstructions === undefined
          ? null
          : mergeAgentEntryInstruction(
              input.existingInstructions,
              agentInstruction,
            ),
    },
    files: [
      {
        path: ".flowmark/install.json",
        content: `${JSON.stringify(config, null, 2)}\n`,
      },
      {
        path: CURSOR_AGENT_ENTRY_PATH,
        content: renderCursorAgentEntryRule(agentScope),
      },
      {
        path: "src/flowmark/runtime-memory.ts",
        content: runtimeMemorySource,
      },
      {
        path: "scripts/flowmark-manifest.mjs",
        content: manifestScript,
      },
      {
        path: ".flowmark/bootstrap-fixture.json",
        content: bootstrapFixture,
      },
    ],
  }
}
