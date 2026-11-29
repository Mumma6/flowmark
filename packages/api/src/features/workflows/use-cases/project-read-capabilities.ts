import type {
  ArtifactMappingScope,
  BehaviorComparison,
  BehaviorComparisonQuery,
  CoverageObservationQuery,
  CoverageStoredEvent,
  DeployedArtifactMapping,
} from "@flowmarkdev/core"
import type { ProcessHealth } from "@flowmarkdev/core"
import type {
  ReferenceJourneyQuery,
  ReferenceJourneyPage,
  LinkedComparison,
  LinkedEvidencePage,
} from "@flowmarkdev/core"
import type {
  RunExpectations,
  PeerSelection,
  BusinessInsightsQuery,
  BusinessInsights,
} from "@flowmarkdev/core"
import type { Effect } from "effect"
import type { EngineError } from "@flowmark/engine"
import type {
  InvalidInput,
  PersistenceError,
  Unauthorized,
} from "../../../errors.js"
import type {
  IntelligenceQuery,
  ListRunsQuery,
  ListedRunsPage,
  PeriodReport,
  ProjectSnapshot,
  RelatedRuns,
  RunComparison,
  RunEventPage,
  RunArtifactProbes,
  RunEventPageQuery,
  RunInvestigationSummary,
  RelatedRunsPage,
  RelatedRunsPageQuery,
  RunExpectationsPage,
  RunExpectationsPageQuery,
  RunOperationsPage,
  RunOperationsPageQuery,
  WorkflowDiscoveryPage,
  WorkflowDiscoveryQuery,
  WorkflowMeaningPage,
  WorkflowMeaningQuery,
  RunTimelineEvent,
  WorkflowIntelligence,
  ProjectSearch,
} from "../types.js"

import type { ProjectReader } from "../models/project-reader.js"
export interface ProjectReadRuns {
  readonly expectations: (
    reader: ProjectReader,
    runId: string,
  ) => Effect.Effect<RunExpectations, Unauthorized | PersistenceError>
  readonly snapshot: (
    reader: ProjectReader,
  ) => Effect.Effect<ProjectSnapshot, Unauthorized | PersistenceError>
  readonly workflows: (
    reader: ProjectReader,
  ) => Effect.Effect<
    ProjectSnapshot["workflows"],
    Unauthorized | PersistenceError
  >
  readonly compareBehavior: (
    reader: ProjectReader,
    query: BehaviorComparisonQuery,
  ) => Effect.Effect<BehaviorComparison, Unauthorized | PersistenceError>
  readonly artifactMappings: (
    reader: ProjectReader,
    scope: ArtifactMappingScope,
  ) => Effect.Effect<
    {
      readonly mappings: readonly DeployedArtifactMapping[]
      readonly truncated: boolean
    },
    Unauthorized | PersistenceError
  >
  readonly runArtifactProbes: (
    reader: ProjectReader,
    runId: string,
  ) => Effect.Effect<RunArtifactProbes, Unauthorized | PersistenceError>
  readonly coverageObservations: (
    reader: ProjectReader,
    query: CoverageObservationQuery,
  ) => Effect.Effect<
    {
      readonly events: readonly CoverageStoredEvent[]
      readonly truncated: boolean
    },
    Unauthorized | PersistenceError
  >
  readonly listRuns: (
    reader: ProjectReader,
    query: ListRunsQuery,
  ) => Effect.Effect<
    ListedRunsPage,
    Unauthorized | PersistenceError | InvalidInput
  >
  readonly timeline: (
    reader: ProjectReader,
    runId: string,
  ) => Effect.Effect<
    ReadonlyArray<RunTimelineEvent>,
    Unauthorized | PersistenceError
  >
  readonly runEventPage: (
    reader: ProjectReader,
    query: RunEventPageQuery,
  ) => Effect.Effect<
    RunEventPage,
    Unauthorized | PersistenceError | InvalidInput
  >
  readonly runInvestigationSummary: (
    reader: ProjectReader,
    runId: string,
  ) => Effect.Effect<
    RunInvestigationSummary,
    Unauthorized | PersistenceError | InvalidInput
  >
  readonly relatedRunsPage: (
    reader: ProjectReader,
    query: RelatedRunsPageQuery,
  ) => Effect.Effect<
    RelatedRunsPage,
    Unauthorized | PersistenceError | InvalidInput
  >
  readonly expectationsPage: (
    reader: ProjectReader,
    query: RunExpectationsPageQuery,
  ) => Effect.Effect<
    RunExpectationsPage,
    Unauthorized | PersistenceError | InvalidInput
  >
  readonly operationsPage: (
    reader: ProjectReader,
    query: RunOperationsPageQuery,
  ) => Effect.Effect<
    RunOperationsPage,
    Unauthorized | PersistenceError | InvalidInput
  >
  readonly related: (
    reader: ProjectReader,
    runId: string,
  ) => Effect.Effect<RelatedRuns, Unauthorized | PersistenceError>
  readonly compare: (
    reader: ProjectReader,
    runId: string,
    selection?: PeerSelection,
  ) => Effect.Effect<
    RunComparison,
    Unauthorized | PersistenceError | InvalidInput | EngineError
  >
}

export interface ProjectReadAnalytics {
  readonly processHealth: (
    reader: ProjectReader,
    input: unknown,
  ) => Effect.Effect<
    ProcessHealth,
    Unauthorized | PersistenceError | InvalidInput
  >
  readonly linkedComparison: (
    reader: ProjectReader,
    input: unknown,
  ) => Effect.Effect<
    LinkedComparison,
    Unauthorized | PersistenceError | InvalidInput
  >
  readonly linkedEvidence: (
    reader: ProjectReader,
    input: unknown,
  ) => Effect.Effect<
    LinkedEvidencePage,
    Unauthorized | PersistenceError | InvalidInput
  >
  readonly businessInsights: (
    reader: ProjectReader,
    query: BusinessInsightsQuery,
  ) => Effect.Effect<
    BusinessInsights,
    Unauthorized | PersistenceError | InvalidInput
  >
  readonly intelligence: (
    reader: ProjectReader,
    query: IntelligenceQuery,
  ) => Effect.Effect<WorkflowIntelligence, Unauthorized | PersistenceError>
  readonly periodReport: (
    reader: ProjectReader,
    query: IntelligenceQuery,
  ) => Effect.Effect<
    PeriodReport,
    Unauthorized | PersistenceError | InvalidInput
  >
}

export interface ProjectReadDiscovery {
  readonly referenceJourney: (
    reader: ProjectReader,
    query: ReferenceJourneyQuery,
  ) => Effect.Effect<
    ReferenceJourneyPage,
    Unauthorized | PersistenceError | InvalidInput | EngineError
  >
  readonly search: (
    reader: ProjectReader,
    query: string,
  ) => Effect.Effect<
    ProjectSearch,
    Unauthorized | PersistenceError | InvalidInput
  >
  readonly discoverWorkflows: (
    reader: ProjectReader,
    query: WorkflowDiscoveryQuery,
  ) => Effect.Effect<
    WorkflowDiscoveryPage,
    Unauthorized | PersistenceError | InvalidInput
  >
  readonly discoverWorkflowMeaning: (
    reader: ProjectReader,
    query: WorkflowMeaningQuery,
  ) => Effect.Effect<
    WorkflowMeaningPage,
    Unauthorized | PersistenceError | InvalidInput
  >
}
