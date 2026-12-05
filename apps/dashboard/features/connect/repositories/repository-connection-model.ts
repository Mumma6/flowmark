import { Array as EffectArray, Match, pipe, Result, Schema } from "effect"
import {
  AGENT_ENTRY_START,
  AGENT_ENTRY_END,
  REPOSITORY_INSTRUCTION_PATH,
  describeColdStartState,
  type BootstrapPullRequestPlan,
  RepositoryInstallationCreateSchema,
  type RepositoryAllowedNamespace,
  type RepositoryColdStartStatus,
  type RepositoryInstallationCreate,
  type RepositoryInstallationStatus,
} from "@flowmarkdev/core"

export interface RepositoryConnectFormDraft {
  readonly repository: string
  readonly service: string
  readonly environment: string
  readonly externalInstallationId: string
  readonly allowedNamespacesText: string
  readonly retentionDays: string
  readonly maxOverheadMs: string
  readonly maxEventsPerMinute: string
}

export const defaultRepositoryConnectDraft: RepositoryConnectFormDraft = {
  repository: "",
  service: "",
  environment: "staging",
  externalInstallationId: "",
  allowedNamespacesText: "entity:order, change:checkout",
  retentionDays: "30",
  maxOverheadMs: "10",
  maxEventsPerMinute: "600",
}

const VALID_KINDS = new Set(["entity", "change", "actor", "external"])

const parseSingleNamespace = (
  entry: string,
): RepositoryAllowedNamespace | null => {
  const trimmed = entry.trim()
  if (trimmed.length === 0) {
    return null
  }
  const colonIndex = trimmed.indexOf(":")
  if (colonIndex === -1) {
    return { kind: "entity", namespace: trimmed }
  }
  const kind = trimmed.slice(0, colonIndex).trim()
  const namespace = trimmed.slice(colonIndex + 1).trim()
  if (!VALID_KINDS.has(kind) || namespace.length === 0) {
    return null
  }
  return {
    kind: kind as RepositoryAllowedNamespace["kind"],
    namespace,
  }
}

export function parseAllowedNamespaces(
  raw: string,
): readonly RepositoryAllowedNamespace[] {
  const parsed = pipe(
    raw.split(/[\n,]+/),
    EffectArray.filterMap((segment) => {
      const item = parseSingleNamespace(segment)
      return item ? Result.succeed(item) : Result.failVoid
    }),
  )
  return EffectArray.dedupeWith(
    parsed,
    (left, right) =>
      left.kind === right.kind && left.namespace === right.namespace,
  )
}

export function formatAllowedNamespaces(
  namespaces: readonly RepositoryAllowedNamespace[],
): string {
  return EffectArray.map(
    namespaces,
    (entry) => `${entry.kind}:${entry.namespace}`,
  ).join(", ")
}

export function installationStatusLabel(
  status: RepositoryInstallationStatus,
): string {
  return Match.value(status).pipe(
    Match.when("active", () => "Active"),
    Match.when("pending-verification", () => "Pending verification"),
    Match.when("revoked", () => "Revoked"),
    Match.exhaustive,
  )
}

export function installationStatusBadgeVariant(
  status: RepositoryInstallationStatus,
): "success" | "secondary" | "destructive" {
  return Match.value(status).pipe(
    Match.when("active", () => "success" as const),
    Match.when("pending-verification", () => "secondary" as const),
    Match.when("revoked", () => "destructive" as const),
    Match.exhaustive,
  )
}

export function installationColdStartSummary(
  coldStartStatus: RepositoryColdStartStatus,
): string {
  return describeColdStartState(coldStartStatus).pending
}

export const repositoryWriterPermissions = {
  contents: "write",
  pullRequests: "write",
  metadata: "read",
} as const

export type SetupPlanMaterials = {
  readonly body: string
  readonly files: readonly {
    readonly path: string
    readonly content: string
  }[]
  readonly instructionMerge: Readonly<{
    path: string
    section: string
  }> | null
}

export type InstallationBootstrapView =
  | {
      readonly status: "opened"
      readonly branch: string
      readonly number: number
      readonly url: string
      readonly plan?: SetupPlanMaterials
    }
  | ({
      readonly status: "pr-not-opened"
      readonly detail: string
    } & SetupPlanMaterials)
  | {
      readonly status: "not-prepared"
      readonly detail: string
    }

export function recoveredSetupHandoff(read: {
  readonly installation: {
    readonly repository: string
    readonly generation: string
  }
  readonly handoff: "plan-only" | "recorded-pr"
  readonly detail: string
  readonly plan: {
    readonly body: string
    readonly files: readonly {
      readonly path: string
      readonly content: string
    }[]
    readonly agentEntry: {
      readonly instructionPath: string
      readonly instruction: string
    }
  }
}) {
  return {
    repository: read.installation.repository,
    generation: read.installation.generation,
    handoff: read.handoff,
    detail: read.detail,
    ...(setupPlanMaterials(read.plan) ?? {
      body: read.plan.body,
      files: [],
      instructionMerge: null,
    }),
  }
}

export function setupPlanMaterials(
  plan:
    | {
        readonly body?: string
        readonly agentEntry?: {
          readonly instructionPath: string
          readonly instruction: string
        }
        readonly files?: readonly {
          readonly path: string
          readonly content: string
        }[]
      }
    | undefined,
): SetupPlanMaterials | null {
  if (!plan) {
    return null
  }
  const entry = plan.agentEntry
  return {
    body: plan.body ?? "",
    files: EffectArray.filter(
      plan.files ?? [],
      (file) => file.path !== REPOSITORY_INSTRUCTION_PATH,
    ),
    instructionMerge: entry
      ? {
          path: entry.instructionPath,
          section: `${AGENT_ENTRY_START}\n${entry.instruction}\n${AGENT_ENTRY_END}\n`,
        }
      : null,
  }
}

/** Show a branch only when the host returned a pull request. */
export function installationBootstrapView(preparation: {
  readonly status: "opened" | "pr-not-opened"
  readonly detail?: string
  readonly pullRequest?: {
    readonly branch: string
    readonly number: number
    readonly url: string
  }
  readonly plan?: {
    readonly agentEntry?: Pick<
      BootstrapPullRequestPlan["agentEntry"],
      "instructionPath" | "instruction"
    > &
      Partial<BootstrapPullRequestPlan["agentEntry"]>
    readonly files: readonly {
      readonly path: string
      readonly content: string
    }[]
  }
}): InstallationBootstrapView {
  return Match.value(preparation.status).pipe(
    Match.when("opened", () => {
      const pullRequest = preparation.pullRequest
      if (!pullRequest) {
        return {
          status: "not-prepared" as const,
          detail: "The host did not return a pull request.",
        }
      }
      const materials = setupPlanMaterials(preparation.plan)
      return {
        status: "opened" as const,
        branch: pullRequest.branch,
        number: pullRequest.number,
        url: pullRequest.url,
        ...(materials ? { plan: materials } : {}),
      }
    }),
    Match.when("pr-not-opened", () => ({
      status: "pr-not-opened" as const,
      detail:
        preparation.detail ??
        "Plan-only: no pull request is opened unless a repository writer is configured. Apply the files and merge the marked instructions through normal review.",
      ...(setupPlanMaterials(preparation.plan) ?? {
        body: "",
        files: [],
        instructionMerge: null,
      }),
    })),
    Match.exhaustive,
  )
}

export type BuildConnectPayloadResult =
  | { readonly ok: true; readonly payload: RepositoryInstallationCreate }
  | { readonly ok: false; readonly error: string }

export function buildRepositoryConnectPayload(
  projectId: string,
  draft: RepositoryConnectFormDraft,
): BuildConnectPayloadResult {
  const allowedNamespaces = parseAllowedNamespaces(draft.allowedNamespacesText)
  if (allowedNamespaces.length === 0) {
    return {
      ok: false,
      error:
        "Add at least one allowed reference namespace (for example entity:order or change:checkout).",
    }
  }
  const retentionDays = Number.parseInt(draft.retentionDays, 10)
  const maxOverheadMs = Number.parseInt(draft.maxOverheadMs, 10)
  const maxEventsPerMinute = Number.parseInt(draft.maxEventsPerMinute, 10)

  const candidate = {
    projectId,
    host: "github" as const,
    runtime: "node" as const,
    repository: draft.repository.trim(),
    service: draft.service.trim(),
    environment: draft.environment.trim(),
    externalInstallationId: draft.externalInstallationId.trim(),
    policy: {
      allowedNamespaces,
      retentionDays,
      maxEventBytes: 16_384,
      maxOverheadMs,
      maxEventsPerMinute,
      allowRawPayloads: false as const,
    },
  }

  return Result.match(
    Schema.decodeUnknownResult(RepositoryInstallationCreateSchema)(candidate),
    {
      onSuccess: (payload) => ({ ok: true as const, payload }),
      onFailure: () => ({
        ok: false as const,
        error:
          "Check repository (owner/repo), service, environment, GitHub installation ID, and numeric policy bounds.",
      }),
    },
  )
}
