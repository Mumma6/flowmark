import { createHash } from "node:crypto"
import {
  EngineeringExperienceSchema,
  RuntimeQuestionEvidenceSchema,
  evaluateExperienceApplicability,
  experienceFromRuntimeLesson,
  type DeployedArtifactMapping,
  type EngineeringExperience,
} from "@flowmarkdev/core"
import { Array, Effect, Option, Result, Schema } from "effect"
import {
  rankChangeMappings,
  rankExperienceChange,
  type ChangeContext,
} from "../models/change-matching.js"
import type { ProjectReader } from "../models/project-reader.js"
import { reviewedLessons } from "../models/reviewed-lessons.js"
import { GetProjectWorkflowData } from "./get-project-workflow-data.js"
import { DeployedExperienceReadInput } from "./read-deployed-experiences.js"
import { retainSupportedLessons } from "./retain-supported-lessons.js"
import { readRuntimeCitation } from "./runtime-citations.js"
import { selectDeployedExperiences } from "../rules/select-deployed-experiences.js"

const Cue = Schema.String.check(
  Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}$/),
)
export const ChangeDecisionInputSchema = Schema.Struct({
  binding: Schema.optional(
    Schema.Struct({
      bindingId: DeployedExperienceReadInput.fields.bindingId,
      service: DeployedExperienceReadInput.fields.service,
      environment: DeployedExperienceReadInput.fields.environment,
    }),
  ),
  decisionId: Schema.optional(Cue),
  cues: Schema.optional(Schema.Array(Cue).check(Schema.isMaxLength(8))),
  declarations: Schema.optional(
    Schema.Array(Schema.String.check(Schema.isMaxLength(16000))).check(
      Schema.isMaxLength(5),
    ),
  ),
})

type ChangeDecisionInput = typeof ChangeDecisionInputSchema.Type
type Legacy = Pick<
  ReturnType<typeof reviewedLessons>["items"][number],
  "lesson" | "deployment" | "status"
>

const sameQuestion = Schema.toEquivalence(RuntimeQuestionEvidenceSchema)

const declarationFromJson = Schema.decodeUnknownOption(
  Schema.fromJsonString(EngineeringExperienceSchema),
  { onExcessProperty: "error" },
)

const scopedCandidates = (
  repository: string,
  declarations: readonly string[],
  mappings: readonly DeployedArtifactMapping[],
  lessons: readonly Legacy[],
) => {
  const carried = selectDeployedExperiences(mappings, undefined, false)
  const pinned = Array.getSomes(
    Array.map(declarations, (json) =>
      declarationFromJson(json).pipe(
        Option.filter((declaration) => declaration.repository === repository),
        Option.flatMap((declaration) => {
          const digest = `sha256:${createHash("sha256").update(json).digest("hex")}`
          return Array.findFirst(
            carried.experiences,
            (item) =>
              item.id === declaration.id &&
              item.revision === declaration.revision &&
              item.contentDigest === digest,
          ).pipe(
            Option.map((item) => ({
              declaration: { ...declaration, id: item.logicalId },
              digest,
              legacy: lessons.find(
                ({ lesson }) =>
                  lesson.id === item.logicalId &&
                  lesson.revision === item.revision,
              ),
              source: "accepted-manifest" as const,
            })),
          )
        }),
      ),
    ),
  )
  const availableLegacy = Array.filter(
    Array.flatMap(mappings, (deployment) =>
      Array.map(deployment.manifest.lessons ?? [], (lesson) => ({
        lesson,
        deployment,
        status:
          lessons.find(
            (item) =>
              item.deployment.deploymentId === deployment.deploymentId &&
              item.lesson.id === lesson.id,
          )?.status ?? ("uncertain-mapping" as const),
      })),
    ),
    ({ lesson }) =>
      lesson.repository === repository &&
      !mappings.some(({ manifest }) =>
        manifest.retiredLessonIds?.includes(lesson.id),
      ),
  )
  const legacy = Array.filterMap(availableLegacy, (item) =>
    experienceFromRuntimeLesson(item.lesson).pipe(
      Result.map((declaration) => ({
        declaration,
        digest: item.deployment.manifestDigest,
        legacy: item,
        source: "reviewed-lesson" as const,
      })),
    ),
  )
  const candidates = Array.dedupeWith(
    [...pinned, ...legacy],
    (left, right) =>
      left.declaration.id === right.declaration.id &&
      left.declaration.revision === right.declaration.revision,
  )
  const identities = Object.values(
    Array.groupBy([...pinned, ...legacy], (item) => item.declaration.id),
  )
  const carriedIdentities = Object.values(
    Array.groupBy(carried.experiences, ({ logicalId }) => logicalId),
  )
  const conflicting =
    carriedIdentities.some((revisions) => revisions.length > 1) ||
    identities.some(([first, ...others]) =>
      others.some(
        (item) =>
          item.declaration.revision !== first.declaration.revision ||
          item.declaration.decision.id !== first.declaration.decision.id ||
          item.declaration.advice?.alternativeId !==
            first.declaration.advice?.alternativeId ||
          (item.source === first.source &&
            JSON.stringify(item.declaration) !==
              JSON.stringify(first.declaration)),
      ),
    )
  return { candidates, limitations: carried.limitations, conflicting }
}

const verification = (declaration: EngineeringExperience) =>
  declaration.verification._tag === "Test"
    ? ("run-the-reviewed-test" as const)
    : ("investigate-the-declared-condition" as const)

export const readChangeDecision = Effect.fn("readChangeDecision")(
  function* (input: {
    readonly reader: ProjectReader
    readonly projectId: string
    readonly environment?: string
    readonly repository: string
    readonly change: ChangeContext
    readonly request: ChangeDecisionInput
    readonly mappings: readonly DeployedArtifactMapping[]
    readonly truncated: boolean
    readonly citationSecret: string
    readonly citationHref: (handle: string) => string
  }) {
    const { reader, repository, request, change } = input
    const bindings = Array.dedupeWith<DeployedArtifactMapping>(
      Array.filter(
        input.mappings,
        (item) => item.manifest.repository === repository,
      ),
      (left, right) => left.bindingId === right.bindingId,
    )
    const binding = request.binding ?? bindings[0]
    const empty = { choice: null, truncated: input.truncated }
    if (
      !binding ||
      (!request.binding && bindings.length !== 1) ||
      (input.environment !== undefined &&
        binding.environment !== input.environment)
    ) {
      return {
        ...empty,
        status:
          !request.binding && bindings.length > 1
            ? ("ambiguous-scope" as const)
            : ("unavailable" as const),
      }
    }
    const reads = yield* GetProjectWorkflowData
    const inventory = yield* reads.artifactMappings(reader, {
      repository,
      environment: binding.environment,
      activeBinding: { bindingId: binding.bindingId, service: binding.service },
    })
    const supported = yield* retainSupportedLessons(
      reader,
      input.projectId,
      input.citationSecret,
      inventory.mappings,
    )
    const mappings = Array.filter(
      supported,
      (item) =>
        item.bindingId === binding.bindingId &&
        item.environment === binding.environment &&
        item.service === binding.service &&
        item.manifest.repository === repository,
    )
    const exact =
      change.revision === undefined
        ? mappings
        : mappings.filter(
            ({ manifest }) => manifest.revision === change.revision,
          )
    const bounded = (!request.binding && input.truncated) || inventory.truncated
    if (exact.length === 0) {
      return { ...empty, status: "unavailable" as const, truncated: bounded }
    }
    const ranked = rankChangeMappings(change, exact)
    const mapped = reviewedLessons(change, ranked.candidates, mappings)
    const { candidates, limitations, conflicting } = scopedCandidates(
      repository,
      request.declarations ?? [],
      exact,
      mapped.items,
    )
    const sites = Array.flatMap(exact, ({ manifest }) =>
      Array.flatMap(manifest.probes, ({ location, behaviorId }) =>
        location.kind === "source"
          ? [{ ...location, behavior: behaviorId }]
          : [],
      ),
    )
    const planTokens = new Set(change.plan?.split(/[^a-zA-Z0-9._/-]+/))
    const anchoredDecisions = Array.dedupe(
      Array.map(
        Array.filter(
          candidates,
          ({ declaration, legacy }) =>
            legacy?.status === "reviewed-constraint" ||
            planTokens.has(declaration.decision.id),
        ),
        ({ declaration }) => declaration.decision.id,
      ),
    )
    const rankedDecisions = rankExperienceChange(
      change,
      {
        repository,
        decisionId:
          request.decisionId ??
          (anchoredDecisions.length === 1 ? anchoredDecisions[0] : undefined),
        cues: request.cues,
        scope: {},
      },
      sites,
      Array.map(candidates, ({ declaration, legacy }) => ({
        ...declaration,
        scope: {
          behavior:
            legacy?.lesson.behaviorId ??
            declaration.applicability.includes.find((cue) =>
              sites.some(({ behavior }) => behavior === cue),
            ),
        },
      })),
    )
    const [match] = rankedDecisions.candidates
    const selected = candidates.find(
      ({ declaration }) =>
        declaration.id === match?.id && declaration.revision === match.revision,
    )
    const truncated =
      bounded ||
      rankedDecisions.truncated ||
      limitations.experiencesTruncated ||
      mapped.truncated
    if (
      conflicting ||
      limitations.conflictingRevisions ||
      rankedDecisions.status === "ambiguous"
    ) {
      return { ...empty, status: "conflicting-experience" as const, truncated }
    }
    if (!selected || !match) {
      return { ...empty, status: "silent" as const, truncated }
    }
    const { declaration, legacy, source } = selected
    const reviewed =
      legacy?.status === "reviewed-constraint" &&
      (source === "reviewed-lesson" ||
        Result.match(experienceFromRuntimeLesson(legacy.lesson), {
          onFailure: () => false,
          onSuccess: (mapped) =>
            JSON.stringify(mapped) === JSON.stringify(declaration),
        }))
    const evidence = reviewed ? legacy.lesson.evidence : undefined
    const citation =
      evidence?.kind === "citation"
        ? yield* readRuntimeCitation(
            input.citationSecret,
            evidence.handle,
            (projectId) => (projectId === input.projectId ? reader : undefined),
          )
        : undefined
    const observed =
      citation?.status === "exact" &&
      citation.repository === repository &&
      citation.environment === binding.environment &&
      citation.probe.bindingId === binding.bindingId &&
      citation.probe.deploymentId === legacy?.deployment.deploymentId &&
      citation.probe.artifactDigest ===
        legacy.deployment.manifest.artifactDigest &&
      citation.question !== undefined &&
      legacy.lesson.question !== undefined &&
      sameQuestion(citation.question.evidence, legacy.lesson.question)
    const support = observed
      ? "verified"
      : evidence?.kind === "verified-fixture"
        ? "verified"
        : citation?.status === "expired-or-invalid"
          ? "expired"
          : "unavailable"
    const behavior = reviewed ? legacy.lesson.behaviorId : undefined
    const applicability = evaluateExperienceApplicability({
      revisions: [
        {
          declaration,
          contentDigest: selected.digest,
          scope: { behavior },
          transition: { kind: "original" },
        },
      ],
      selectedRevisions: [declaration.revision],
      scope: { behavior },
      presentConditions: behavior ? [behavior] : [],
      absentConditions: [],
      supportByRevision: { [declaration.revision]: support },
    })
    return {
      status: "choice" as const,
      truncated,
      choice: {
        id: declaration.id,
        revision: declaration.revision,
        decisionId: declaration.decision.id,
        matchReason: match.reason,
        source,
        applicability: applicability.candidates[0]?.reason ?? "unavailable",
        unresolved: Array.dedupe([
          ...match.needs,
          ...(applicability.candidates[0]?.unknown ?? []),
        ]),
        alternative:
          match.status === "candidate" && !truncated
            ? (applicability.advice?.alternativeId ?? null)
            : null,
        observedSupport: observed
          ? ("authorized-case" as const)
          : support === "expired"
            ? ("expired" as const)
            : ("unavailable" as const),
        nextCheck: verification(declaration),
        test:
          reviewed && declaration.verification._tag === "Test"
            ? declaration.verification.path
            : null,
        citation:
          observed && evidence?.kind === "citation"
            ? input.citationHref(evidence.handle)
            : null,
      },
    }
  },
)
