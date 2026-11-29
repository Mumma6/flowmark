import { MaintainRuntimeQuestion } from "./features/workflows/use-cases/maintain-question.js"
import { DeploymentRepositoryLive } from "./features/runtime-deployment/adapters/deployment-repository.js"
import { Deployments } from "./features/runtime-deployment/use-cases/deployments.js"
import { repositoryHostAdapterLayer } from "./features/repository-installations/adapters/github-repository-writer.js"
import { RepositoryInstallationRepositoryLive } from "./features/repository-installations/adapters/repository-installation-repository.js"
import { RepositoryInstallations } from "./features/repository-installations/use-cases/repository-installations.js"
import { DataExportStore } from "@flowmark/db/persistence"
import { DataExportsLive } from "./features/data-exports/adapters/data-exports.js"
import { ManageDataExports } from "./features/data-exports/use-cases/manage-data-exports.js"
import { EvidenceCaptureStore } from "@flowmark/db/persistence"
import { Engine } from "@flowmark/engine"
import {
  EvidenceCapturesLive,
  EvidenceCaptureAdmissionLive,
} from "./features/evidence-captures/adapters/evidence-captures.js"
import { ManageEvidenceCaptures } from "./features/evidence-captures/use-cases/manage-evidence-captures.js"
import { SharedInvestigationStore } from "@flowmark/db/persistence"
import { SharedInvestigationsLive } from "./features/shared-investigations/adapters/shared-investigations.js"
import { ManageSharedInvestigations } from "./features/shared-investigations/use-cases/manage-shared-investigations.js"
import { BusinessEvidenceStore } from "@flowmark/db/persistence"
import { BusinessEvidenceRepositoryLive } from "./features/business-evidence/adapters/business-evidence.js"
import { GetBusinessEvidence } from "./features/business-evidence/use-cases/business-evidence.js"
import { ProjectSharingStore } from "@flowmark/db/persistence"
import { ProjectSharingRepositoryLive } from "./features/project-sharing/adapters/project-sharing.js"
import { ManageProjectSharing } from "./features/project-sharing/use-cases/manage-project-sharing.js"
import { AccountLifecycleStore } from "@flowmark/db/persistence"
import { AccountLifecycleLive } from "./features/data-lifecycle/adapters/account-lifecycle.js"
import { ManageAccountLifecycle } from "./features/data-lifecycle/use-cases/manage-account-lifecycle.js"
import { ManageDataLifecycle } from "./features/data-lifecycle/use-cases/manage-data-lifecycle.js"
import { DataLifecycleLive } from "./features/data-lifecycle/adapters/data-lifecycle.js"
import { DataLifecycleStore } from "@flowmark/db/persistence"
import { ManageInvestigations } from "./features/investigations/use-cases/manage-investigations.js"
import { InvestigationsLive } from "./features/investigations/adapters/investigations.js"
import { InvestigationStore } from "@flowmark/db/persistence"
import { AuthorizeAgentRead } from "./features/project-access/use-cases/authorize-agent-read.js"
import { DelegatedAccessRepositoryLive } from "./features/project-access/adapters/delegated-access-repository.js"
import { ReadPublicPeriod } from "./features/public-reads/use-cases/read-period.js"
import { ReadPublicRun } from "./features/public-reads/use-cases/read-run.js"
import { PublicReadAdmissionLive } from "./features/public-reads/adapters/public-read-admission.js"
import { AgentConsent } from "./features/project-access/use-cases/agent-consent.js"
import { AgentConsentRepositoryLive } from "./features/project-access/adapters/agent-consent.js"
import { ManageResultDeclarations } from "./features/result-declarations/use-cases/manage-result-declarations.js"
import { ResultDeclarationsLive } from "./features/result-declarations/adapters/result-declarations.js"
import { ResultDeclarationStore } from "@flowmark/db/persistence"
import { Effect, Layer } from "effect"
import { RepositoryHostAdapter } from "./features/repository-installations/ports/repository-host-adapter.js"
import { ApiSettings } from "./config.js"
import { AuthorizeProject } from "./features/project-access/use-cases/authorize-project.js"
import { AgentAccessLive } from "./features/project-access/adapters/agent-access.js"
import { AgentAccess } from "./features/project-access/ports/agent-access.js"
import { ManageProject } from "./features/project-access/use-cases/manage-project.js"
import { Onboarding } from "./features/project-access/use-cases/onboarding.js"
import { IngestWorkflowEvents } from "./features/workflows/use-cases/ingest-events.js"
import { GetProjectWorkflowData } from "./features/workflows/use-cases/get-project-workflow-data.js"
import { IngestBrowserWorkflowEvents } from "./features/workflows/use-cases/ingest-browser-events.js"
import {
  AgentAccessStore,
  DeploymentStore,
  ProjectCredentialsStore,
  RepositoryInstallationStore,
  WorkflowStore,
} from "@flowmark/db/persistence"
import { DatabaseLive } from "./adapters/database.js"
import { WorkflowRepositoryLive } from "./features/workflows/adapters/workflow-repository.js"
import { ProjectCredentialsLive } from "./features/project-access/adapters/project-credentials.js"
import { GetMcpAgentConnectionLive } from "./features/project-access/use-cases/get-mcp-agent-connection.js"
import { GetMcpAgentConnection } from "./features/project-access/use-cases/get-mcp-agent-connection.js"

import { WaitlistStore } from "@flowmark/db/persistence"
import { WaitlistWelcomeEmailLive } from "./features/waitlist/welcome-email.js"
import { JoinWaitlist } from "./features/waitlist/join-waitlist.js"
import { WaitlistRepositoryLive } from "./features/waitlist/waitlist-live.js"

const persistence = Layer.mergeAll(
  DeploymentStore.layer,
  RepositoryInstallationStore.layer,
  WaitlistStore.layer,
  SharedInvestigationStore.layer,
  EvidenceCaptureStore.layer,
  BusinessEvidenceStore.layer,
  ProjectSharingStore.layer,
  AccountLifecycleStore.layer,
  DataExportStore.layer,
  DataLifecycleStore.layer,
  InvestigationStore.layer,
  ResultDeclarationStore.layer,
  WorkflowStore.layer,
  ProjectCredentialsStore.layer,
  AgentAccessStore.layer,
).pipe(Layer.provide(DatabaseLive))
const databaseAdapters = Layer.mergeAll(
  DeploymentRepositoryLive,
  RepositoryInstallationRepositoryLive,
  SharedInvestigationsLive,
  EvidenceCapturesLive,
  EvidenceCaptureAdmissionLive,
  BusinessEvidenceRepositoryLive,
  ProjectSharingRepositoryLive,
  AccountLifecycleLive,
  DataExportsLive,
  DataLifecycleLive,
  InvestigationsLive,
  ResultDeclarationsLive,
  AgentConsentRepositoryLive,
  WorkflowRepositoryLive,
  ProjectCredentialsLive,
).pipe(Layer.provide(persistence))
const readAdmission = PublicReadAdmissionLive.pipe(Layer.provide(persistence))

const dependencies = AuthorizeProject.layer.pipe(
  Layer.provideMerge(databaseAdapters),
)
const agentAccessAdapter = Layer.mergeAll(
  AgentAccessLive,
  GetMcpAgentConnectionLive,
  AuthorizeAgentRead.layer,
).pipe(
  Layer.provide(DelegatedAccessRepositoryLive.pipe(Layer.provide(persistence))),
  Layer.provide(persistence),
)

const baseApi = Layer.mergeAll(
  Deployments.layer,
  JoinWaitlist.layer.pipe(
    Layer.provide(WaitlistWelcomeEmailLive),
    Layer.provide(WaitlistRepositoryLive.pipe(Layer.provide(persistence))),
  ),
  ManageSharedInvestigations.layer,
  ManageEvidenceCaptures.layer,
  GetBusinessEvidence.layer,
  ManageProjectSharing.layer,
  ManageAccountLifecycle.layer,
  ManageDataExports.layer,
  ManageDataLifecycle.layer,
  ManageInvestigations.layer,
  ReadPublicRun.layer,
  ReadPublicPeriod.layer,
  AgentConsent.layer,
  ManageResultDeclarations.layer,
  IngestWorkflowEvents.layer,
  GetProjectWorkflowData.layer,
  MaintainRuntimeQuestion.layer,
  IngestBrowserWorkflowEvents.layer,
  ManageProject.layer,
  Onboarding.layer,
).pipe(
  Layer.provide(readAdmission),
  Layer.provideMerge(agentAccessAdapter),
  Layer.provide(dependencies),
  Layer.provide(ApiSettings.layer),
  Layer.provide(Engine.layer),
)

const apiLive = (host: Layer.Layer<RepositoryHostAdapter>) =>
  RepositoryInstallations.layer.pipe(
    Layer.provide(host),
    Layer.provideMerge(baseApi),
    Layer.provide(dependencies),
    Layer.provide(ApiSettings.layer),
  )

export const ApiLive = apiLive(repositoryHostAdapterLayer(process.env))

type ApiRuntime =
  | Deployments
  | RepositoryInstallations
  | JoinWaitlist
  | ManageSharedInvestigations
  | ManageEvidenceCaptures
  | GetBusinessEvidence
  | ManageProjectSharing
  | ManageAccountLifecycle
  | ManageDataExports
  | ManageDataLifecycle
  | ManageInvestigations
  | AuthorizeAgentRead
  | ReadPublicPeriod
  | ReadPublicRun
  | AgentAccess
  | AgentConsent
  | ManageResultDeclarations
  | IngestWorkflowEvents
  | MaintainRuntimeQuestion
  | GetProjectWorkflowData
  | IngestBrowserWorkflowEvents
  | ManageProject
  | Onboarding
  | GetMcpAgentConnection

/** Request boundary: acquire dependencies, execute once, then release the scope. */
export function runApi<A, E>(
  operation: Effect.Effect<A, E, ApiRuntime>,
  signal?: AbortSignal,
) {
  return Effect.runPromiseExit(operation.pipe(Effect.provide(ApiLive)), {
    signal,
  })
}

/** Same request boundary with an explicit repository host, for the local adapter. */
export function runApiWithHost<A, E>(
  operation: Effect.Effect<A, E, ApiRuntime>,
  host: Layer.Layer<RepositoryHostAdapter>,
  signal?: AbortSignal,
) {
  return Effect.runPromiseExit(operation.pipe(Effect.provide(apiLive(host))), {
    signal,
  })
}

export { logFailure } from "./diagnostics.js"
