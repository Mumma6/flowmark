import type {
  CoverageAssessmentSummary,
  RepositoryColdStartStatus,
} from "@flowmarkdev/core"
import type {
  RecordInstallationDeliveryInput,
  RecordInstallationDeliveriesInput,
  RecordInstallationDeliveryOutcome,
  RecordInstallationPrInput,
  StoredRepositoryInstallation,
  UpsertRepositoryInstallationInput,
} from "@flowmark/db/persistence"
import { Context, type Effect } from "effect"
import type { PersistenceError } from "../../../errors.js"

export class RepositoryInstallationRepository extends Context.Service<
  RepositoryInstallationRepository,
  {
    readonly listCoverage: (
      projectId: string,
      question: string | undefined,
    ) => Effect.Effect<
      {
        readonly rows: ReadonlyArray<{
          readonly installationId: string
          readonly questionId: string
          readonly summary: CoverageAssessmentSummary
          readonly assessedAt: Date
          readonly supportExpiresAt: Date | null
        }>
        readonly truncated: boolean
      },
      PersistenceError
    >
    readonly recordCoverage: (
      input: {
        readonly projectId: string
        readonly installationId: string
        readonly questionId: string
        readonly summary: CoverageAssessmentSummary
        readonly assessedAt: Date
        readonly supportExpiresAt: Date | null
      },
      bindingId: string,
      generation: string,
    ) => Effect.Effect<
      "recorded" | "superseded" | "installation-unavailable",
      PersistenceError
    >
    readonly list: (
      userId: string,
      projectId: string,
    ) => Effect.Effect<
      ReadonlyArray<StoredRepositoryInstallation>,
      PersistenceError
    >
    readonly listForBinding: (
      projectId: string,
      bindingId: string,
    ) => Effect.Effect<
      ReadonlyArray<StoredRepositoryInstallation>,
      PersistenceError
    >
    readonly get: (
      userId: string,
      projectId: string,
      installationId: string,
    ) => Effect.Effect<StoredRepositoryInstallation | null, PersistenceError>
    readonly getForProject: (
      projectId: string,
      installationId: string,
    ) => Effect.Effect<StoredRepositoryInstallation | null, PersistenceError>
    readonly upsert: (
      userId: string,
      input: UpsertRepositoryInstallationInput,
    ) => Effect.Effect<StoredRepositoryInstallation, PersistenceError>
    readonly recordDeliveries: (
      input: RecordInstallationDeliveriesInput,
    ) => Effect.Effect<
      ReadonlyArray<RecordInstallationDeliveryOutcome>,
      PersistenceError
    >
    readonly recordDelivery: (
      input: RecordInstallationDeliveryInput,
    ) => Effect.Effect<RecordInstallationDeliveryOutcome, PersistenceError>
    readonly recordPr: (
      input: RecordInstallationPrInput,
    ) => Effect.Effect<StoredRepositoryInstallation | null, PersistenceError>
    readonly recordVerification: (input: {
      readonly projectId: string
      readonly installationId: string
      readonly generation: string
      readonly runId: string
      readonly coldStartStatus: RepositoryColdStartStatus
    }) => Effect.Effect<StoredRepositoryInstallation | null, PersistenceError>
    readonly revoke: (
      userId: string,
      projectId: string,
      installationId: string,
    ) => Effect.Effect<StoredRepositoryInstallation | null, PersistenceError>
  }
>()("@flowmark/api/RepositoryInstallationRepository") {}
