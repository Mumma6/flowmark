import type {
  BootstrapPullRequestFile,
  BootstrapPullRequestPlan,
  RepositoryWriterPermissionGrant,
} from "@flowmarkdev/core"
import { Context, type Effect } from "effect"
import type { InvalidInput } from "../../../errors.js"
import type { RepositoryInstallationRejected } from "../errors.js"

export type UpsertBootstrapPullRequestRequest = Readonly<{
  readonly externalInstallationId: string
  readonly repository: string
  readonly branch: string
  readonly title: string
  readonly body: string
  readonly files: ReadonlyArray<BootstrapPullRequestFile>
  readonly agentEntry: BootstrapPullRequestPlan["agentEntry"]
  readonly permissions: RepositoryWriterPermissionGrant
}>

export type UpsertBootstrapPullRequestResult = Readonly<{
  readonly action: "created" | "updated"
  readonly branch: string
  readonly number: number
  readonly url: string
  readonly headSha: string
}>

export type NativeInstallationDelivery = Readonly<{
  host: "github"
  externalInstallationId: string
  repositories: ReadonlyArray<string> | null
  deliveryId: string
  action: string
  sentAt: null
  revoke: boolean
}>

export class RepositoryHostAdapter extends Context.Service<
  RepositoryHostAdapter,
  {
    readonly decodeWebhookDelivery: (
      eventHeader: string | null,
      deliveryHeader: string | null,
      rawBody: Uint8Array,
    ) => Effect.Effect<NativeInstallationDelivery, InvalidInput>
    readonly verifyWebhookSignature: (
      signatureHeader: string | null,
      rawBody: string | Uint8Array,
    ) => Effect.Effect<void, RepositoryInstallationRejected>
    readonly upsertBootstrapPullRequest: (
      request: UpsertBootstrapPullRequestRequest,
    ) => Effect.Effect<
      UpsertBootstrapPullRequestResult,
      RepositoryInstallationRejected
    >
  }
>()("@flowmark/api/RepositoryHostAdapter") {}
