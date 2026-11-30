import {
  RuntimeProbeReferenceSchema,
  RuntimeQuestionCheckSchema,
  RuntimeQuestionSchema,
  maintainQuestion,
  questionProbeIds,
  type DeployedArtifactMapping,
  type RuntimeQuestion,
} from "@flowmarkdev/core"
import {
  Array,
  Clock,
  Context,
  Effect,
  Layer,
  Match,
  Result,
  Schema,
} from "effect"
import { InvalidInput, Unauthorized } from "../../../errors.js"
import { AuthorizeProject } from "../../project-access/use-cases/authorize-project.js"
import { RepositoryInstallationRepository } from "../../repository-installations/ports/repository-installation-repository.js"
import type { ProjectReader } from "../models/project-reader.js"
import { StoredCoverageInputSchema, assessCoverage } from "./assess-coverage.js"
import { checkRuntimeQuestion } from "./check-runtime-question.js"
import { GetProjectWorkflowData } from "./get-project-workflow-data.js"
import { selectQuestionEvidence } from "./select-question-evidence.js"

const deploymentId = RuntimeProbeReferenceSchema.fields.deploymentId
const coverage = StoredCoverageInputSchema.fields
const traffic = Schema.Struct({
  window: coverage.window,
  populationSource: coverage.populationSource,
  population: coverage.population,
  sampling: coverage.sampling,
  join: coverage.join,
  maturityDelayMs: coverage.maturityDelayMs,
  supportExpiresAt: coverage.supportExpiresAt,
})

export const StoredQuestionMaintenanceSchema = Schema.Struct({
  installationId: Schema.String.check(Schema.isUUID()),
  question: RuntimeQuestionSchema,
  previousQuestion: Schema.optional(RuntimeQuestionSchema),
  deploymentId,
  previousDeploymentId: Schema.optional(deploymentId),
  trigger: Schema.optional(
    Schema.Union([
      Schema.Struct({
        kind: Schema.Literal("source"),
        revision: Schema.String.check(
          Schema.isPattern(/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/),
        ),
      }),
      Schema.Struct({ kind: Schema.Literal("deployment"), deploymentId }),
      Schema.Struct({ kind: Schema.Literal("traffic") }),
    ]),
  ),
  traffic: Schema.optional(traffic),
  fixtureCheck: Schema.optional(RuntimeQuestionCheckSchema),
})

const invalid = (cause: string) => new InvalidInput({ cause })
const sameQuestion = Schema.toEquivalence(RuntimeQuestionSchema)
const windowLimit = 31 * 24 * 60 * 60 * 1000

const sitesFor = (
  mapping: DeployedArtifactMapping,
  question: RuntimeQuestion,
) =>
  Array.filter(
    mapping.manifest.probes,
    (probe) =>
      questionProbeIds(question).includes(probe.probeId) &&
      probe.behaviorId === question.behaviorId &&
      probe.location.kind === "source",
  )

const readMaintenance = Effect.fn("readMaintenance")(function* (
  reader: ProjectReader,
  projectId: string,
  raw: unknown,
) {
  const input = yield* Schema.decodeUnknownEffect(
    StoredQuestionMaintenanceSchema,
    {
      onExcessProperty: "error",
    },
  )(raw).pipe(
    Effect.mapError(() =>
      invalid(
        "Supply a question and trigger. Caller readiness, traffic conclusions and mapping labels are unsupported.",
      ),
    ),
  )
  const { question } = input
  const previousQuestion = input.previousQuestion ?? question
  if (
    previousQuestion.id !== question.id ||
    previousQuestion.behaviorId !== question.behaviorId ||
    previousQuestion.scope.repository !== question.scope.repository ||
    previousQuestion.scope.service !== question.scope.service ||
    previousQuestion.scope.workflow !== question.scope.workflow ||
    (input.previousQuestion && !input.previousDeploymentId)
  ) {
    return yield* invalid(
      "A previous declaration requires the same question identity and its deployment receipt.",
    )
  }
  const reads = yield* GetProjectWorkflowData
  const authorization = yield* AuthorizeProject
  const authorizedProject = yield* Match.value(reader).pipe(
    Match.tag("Key", ({ header }) => authorization.authorize(header, "read")),
    Match.tag("User", ({ userId, projectId }) =>
      authorization.authorizeDiagnosticUser(userId, projectId),
    ),
    Match.tag("DelegatedUser", (delegated) =>
      authorization
        .authorizeDelegatedReader(delegated)
        .pipe(
          Effect.flatMap((resolved) =>
            authorization.authorizeDiagnosticUser(delegated.userId, resolved),
          ),
        ),
    ),
    Match.exhaustive,
  )
  if (authorizedProject !== projectId) {
    return yield* new Unauthorized({ permission: "read" })
  }
  const installations = yield* RepositoryInstallationRepository
  const installation = yield* installations.getForProject(
    projectId,
    input.installationId,
  )
  if (
    !installation ||
    installation.status === "revoked" ||
    installation.repository !== question.scope.repository ||
    installation.service !== question.scope.service
  ) {
    return yield* new Unauthorized({ permission: "read" })
  }
  const load = (id: string) =>
    reads
      .artifactMappings(reader, {
        repository: installation.repository,
        environment: installation.environment,
        receipt: { bindingId: installation.bindingId, deploymentId: id },
      })
      .pipe(Effect.map(({ mappings }) => mappings[0]))
  const current = yield* load(input.deploymentId)
  const previous = input.previousDeploymentId
    ? yield* load(input.previousDeploymentId)
    : undefined
  const identity = {
    installationId: installation.id,
    behaviorId: question.behaviorId,
    questionId: question.id,
    questionRevision: question.revision,
  }
  const base = {
    identity,
    readiness: "unknown" as const,
    answerability: "unknown" as const,
    repair: null,
    opensInstrumentation: false,
  }
  if (!current || (input.previousDeploymentId && !previous)) {
    return {
      ...base,
      decision: "unavailable" as const,
      reason: "deployment-unavailable" as const,
    }
  }
  if (
    (input.trigger?.kind === "source" &&
      input.trigger.revision !== current.manifest.revision) ||
    (input.trigger?.kind === "deployment" &&
      input.trigger.deploymentId !== current.deploymentId) ||
    (input.trigger?.kind === "traffic" && !input.traffic)
  ) {
    return yield* invalid(
      "The trigger must identify the selected deployment, source revision or observation window.",
    )
  }
  if (question.excludedReason) {
    return {
      ...base,
      decision: "exception" as const,
      reason: question.excludedReason,
    }
  }
  const now = yield* Clock.currentTimeMillis
  if (
    input.traffic?.supportExpiresAt &&
    Date.parse(input.traffic.supportExpiresAt) <= now
  ) {
    return {
      ...base,
      decision: "unavailable" as const,
      reason: "expired-support" as const,
    }
  }
  const currentSites = sitesFor(current, question)
  const previousSites = previous ? sitesFor(previous, previousQuestion) : []
  const active = currentSites[0]
  if (
    !active ||
    currentSites.length !== 2 ||
    currentSites.some(
      (probe) => probe.behaviorRevision !== active.behaviorRevision,
    ) ||
    (previous &&
      (previousSites.length !== 2 ||
        previousSites.some(
          (probe) =>
            probe.behaviorRevision !== previousQuestion.behaviorRevision,
        )))
  ) {
    return {
      ...base,
      decision: "unavailable" as const,
      reason: "unresolved-probe-mapping" as const,
    }
  }
  const split =
    previous !== undefined &&
    (previousQuestion.predicate !== question.predicate ||
      active.behaviorRevision !== previousQuestion.behaviorRevision)
  if (split && input.trigger) {
    return {
      ...base,
      decision: "successor" as const,
      meanings: {
        previous: {
          questionRevision: previousQuestion.revision,
          behaviorRevision: previousQuestion.behaviorRevision,
        },
        current: {
          questionRevision: previousQuestion.revision + 1,
          behaviorRevision: active.behaviorRevision,
        },
      },
    }
  }
  if (active.behaviorRevision !== question.behaviorRevision) {
    return {
      ...base,
      decision: "unavailable" as const,
      reason: "incompatible-meaning" as const,
    }
  }
  const check = input.fixtureCheck
  if (
    check &&
    (!sameQuestion(check.question, question) ||
      check.artifactDigest !== current.manifest.artifactDigest ||
      check.sourceRevision !== current.manifest.revision)
  ) {
    return yield* invalid(
      "The fixture check must address the same question and build artifact.",
    )
  }
  const readiness = check
    ? (yield* checkRuntimeQuestion(reader, {
        ...check,
        allowedChangeNamespaces: Array.filterMap(
          installation.policy.allowedNamespaces,
          (namespace) =>
            namespace.kind === "change"
              ? Result.succeed(namespace.namespace)
              : Result.fail(undefined),
        ),
      })).status
    : ("unknown" as const)
  const moved = previousSites.some((prior) =>
    currentSites.some(
      (site) =>
        site.probeId === prior.probeId &&
        site.location.kind === "source" &&
        prior.location.kind === "source" &&
        site.location.path !== prior.location.path,
    ),
  )
  const observation = input.traffic
  if (!observation) {
    return {
      ...base,
      readiness,
      decision: "preserve" as const,
      reason: "no-observation-window" as const,
    }
  }
  const { start, end } = observation.window
  const span = Date.parse(end) - Date.parse(start)
  if (!(span > 0 && span <= windowLimit)) {
    return yield* invalid(
      "Use a non-empty observation window of up to 31 days.",
    )
  }
  const { answerability } = yield* assessCoverage(reader, {
    ...observation,
    evidenceScope: {
      question,
      bindingId: current.bindingId,
      deploymentId: current.deploymentId,
    },
    questionId: question.id,
    questionRevision: question.revision,
    release: current.manifest.artifactDigest,
    behaviorRevision: question.behaviorRevision,
    environment: installation.environment,
    provenance:
      installation.environment === "production" ? "production" : "local",
    observedAt: new Date(now).toISOString(),
    drilldownLimit: 1,
    permittedHandles: [],
  })
  const mature = now >= Date.parse(end) + observation.maturityDelayMs
  // A missing link can be repairable even when no case is resolved yet.
  const populationUsable =
    answerability.eligible > 0 &&
    (answerability.status === "observed" ||
      answerability.status === "partial" ||
      answerability.status === "waiting-for-eligible-traffic")
  if (moved || !input.trigger || !mature || !populationUsable) {
    return {
      ...base,
      readiness,
      answerability: answerability.status,
      decision: moved || mature ? ("preserve" as const) : ("wait" as const),
    }
  }
  const selected = yield* selectQuestionEvidence(
    reader,
    { startedAfter: start, startedBefore: end },
    current,
    question,
  )
  if (
    selected.selection.truncated ||
    selected.gap?.reason !== "missing-change-link" ||
    !installation.policy.allowedNamespaces.some(
      ({ kind, namespace }) =>
        kind === "change" && namespace === question.changeNamespace,
    )
  ) {
    return {
      ...base,
      readiness,
      answerability: answerability.status,
      decision: "preserve" as const,
    }
  }
  if (active.location.kind !== "source") {
    return {
      ...base,
      readiness,
      answerability: answerability.status,
      decision: "unavailable" as const,
    }
  }
  const site = {
    behaviorRevision: active.behaviorRevision,
    probeId: active.probeId,
    path: active.location.path,
  }
  const planned = maintainQuestion({
    ...identity,
    repository: installation.repository,
    previous: site,
    current: { ...site, change: "link-broken" },
    exclusion: "none",
    access: "authorized",
    triggers: [{ kind: input.trigger.kind, key: current.deploymentId }],
    pullRequest: { state: "none", branch: null },
    fixtureReadback: readiness === "verified" ? "verified" : "missing",
    live: {
      deployment: "other",
      eligibleObservations: answerability.eligible,
      mature,
    },
    support: "current",
  })
  return {
    ...planned,
    readiness,
    answerability: answerability.status,
    opensInstrumentation: false,
  }
})

export class MaintainRuntimeQuestion extends Context.Service<MaintainRuntimeQuestion>()(
  "@flowmark/api/MaintainRuntimeQuestion",
  {
    make: Effect.gen(function* () {
      const authorization = yield* AuthorizeProject
      const installations = yield* RepositoryInstallationRepository
      return {
        read: (reader: ProjectReader, projectId: string, raw: unknown) =>
          readMaintenance(reader, projectId, raw).pipe(
            Effect.provideService(AuthorizeProject, authorization),
            Effect.provideService(
              RepositoryInstallationRepository,
              installations,
            ),
          ),
      }
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make)
}

export const maintainQuestionRepair = Effect.fn("maintainQuestionRepair")(
  function* (reader: ProjectReader, projectId: string, raw: unknown) {
    const maintenance = yield* MaintainRuntimeQuestion
    return yield* maintenance.read(reader, projectId, raw)
  },
)
