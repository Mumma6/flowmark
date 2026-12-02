import { Array, Match, Option, Schema } from "effect"
import { RuntimeSourceRevisionSchema } from "./runtime-observation.js"
import { lessonConstraints, type RuntimeLesson } from "./runtime-lesson.js"

const Identifier = Schema.String.check(
  Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}$/),
)
const ExperienceId = Schema.String.check(
  Schema.isPattern(/^[a-z0-9][a-z0-9._-]{0,79}$/),
)
const Cue = Identifier
const Revision = Schema.Int.check(
  Schema.isBetween({ minimum: 1, maximum: 1_000_000 }),
)
const blockedPath =
  /(^|\/)(incident|incidents|transcript|transcripts|notes)(\/|$)/
const SafePath = Schema.String.check(
  Schema.isPattern(
    /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*(?:\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)*$/,
  ),
  Schema.isMaxLength(512),
  Schema.makeFilter((value) => !blockedPath.test(value)),
)
const TestPath = SafePath.check(Schema.isPattern(/\.test\.ts$/))
const CitationHandle = Schema.String.check(
  Schema.isPattern(/^v1\.[A-Za-z0-9_-]{39,8189}$/),
)

const scopeFields = {
  declaredRevision: Schema.optional(Revision),
  repository: Schema.optional(Identifier),
}

const Support = Schema.Union([
  Schema.TaggedStruct("VerifiedFixture", {
    fixtureId: Identifier,
    ...scopeFields,
  }),
  Schema.TaggedStruct("Test", { path: TestPath, ...scopeFields }),
  Schema.TaggedStruct("Citation", { handle: CitationHandle, ...scopeFields }),
  Schema.TaggedStruct("RepositoryHistory", {
    revision: RuntimeSourceRevisionSchema,
    ...scopeFields,
  }),
])

const Observation = Schema.TaggedStruct("Observation", {
  id: Identifier,
  support: Support,
})
const Interpretation = Schema.TaggedStruct("Interpretation", {
  id: Identifier,
  observationId: Identifier,
  account: Cue,
  status: Schema.Literals(["hypothesis", "established"]),
})
const Intent = Schema.TaggedStruct("Intent", {
  id: Identifier,
  required: Cue,
})
const Advice = Schema.TaggedStruct("Advice", {
  interpretationId: Identifier,
  alternativeId: Identifier,
  scope: Cue,
})
const Alternative = Schema.Struct({ id: Identifier, cue: Cue })

const uniqueBy = <A>(items: readonly A[], key: (item: A) => string) =>
  new Set(Array.map(items, key)).size === items.length

/**
 * Repository declaration for one reviewed engineering decision.
 * Existing receipt and confirmation predicates stay on their own questions.
 * A hosted projection keeps identifiers, conditions and support classes.
 * Paths, citation handles, accounts and investigation procedures stay local.
 */
export const EngineeringExperienceSchema = Schema.Struct({
  version: Schema.Literal(1),
  id: ExperienceId,
  revision: Revision,
  repository: Identifier,
  decision: Schema.Struct({
    id: Identifier,
    alternatives: Schema.Array(Alternative).check(
      Schema.isMinLength(2),
      Schema.isMaxLength(4),
    ),
  }),
  applicability: Schema.Struct({
    includes: Schema.Array(Cue).check(
      Schema.isMinLength(1),
      Schema.isMaxLength(8),
    ),
    excludes: Schema.Array(Cue).check(Schema.isMaxLength(8)),
  }),
  observations: Schema.Array(Observation).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(8),
  ),
  interpretations: Schema.Array(Interpretation).check(
    Schema.isMinLength(1),
    Schema.isMaxLength(8),
  ),
  intent: Intent,
  advice: Schema.optional(Advice),
  challenge: Schema.Struct({ condition: Cue }),
  verification: Schema.Union([
    Schema.TaggedStruct("Test", { path: TestPath }),
    Schema.TaggedStruct("Investigation", { procedure: Cue }),
  ]),
  revisionIdentity: Schema.optional(
    Schema.Struct({
      revision: Revision,
      questionId: Schema.optional(Identifier),
      questionRevision: Schema.optional(Revision),
    }),
  ),
}).check(
  Schema.makeFilter((experience) => {
    const { includes, excludes } = experience.applicability
    const questionNamed =
      experience.revisionIdentity?.questionId !== undefined &&
      experience.revisionIdentity.questionRevision !== undefined
    const questionAbsent =
      experience.revisionIdentity?.questionId === undefined &&
      experience.revisionIdentity?.questionRevision === undefined
    const advice = experience.advice
    const cited = advice
      ? Array.findFirst(
          experience.interpretations,
          (item) => item.id === advice.interpretationId,
        )
      : Option.none()
    return (
      uniqueBy(experience.decision.alternatives, (item) => item.id) &&
      uniqueBy(experience.decision.alternatives, (item) => item.cue) &&
      uniqueBy(includes, (item) => item) &&
      uniqueBy(excludes, (item) => item) &&
      !Array.some(includes, (item) => Array.contains(excludes, item)) &&
      uniqueBy(experience.observations, (item) => item.id) &&
      uniqueBy(experience.interpretations, (item) => item.id) &&
      (experience.revisionIdentity === undefined ||
        (experience.revisionIdentity.revision === experience.revision &&
          (questionNamed || questionAbsent))) &&
      Array.every(experience.observations, (observation) => {
        const { declaredRevision, repository } = observation.support
        return (
          (declaredRevision === undefined ||
            declaredRevision === experience.revision) &&
          (repository === undefined || repository === experience.repository)
        )
      }) &&
      Array.every(experience.interpretations, (interpretation) =>
        Option.match(
          Array.findFirst(
            experience.observations,
            (item) => item.id === interpretation.observationId,
          ),
          {
            onNone: () => false,
            onSome: (observation) =>
              interpretation.status === "hypothesis" ||
              observation.support._tag !== "RepositoryHistory",
          },
        ),
      ) &&
      (advice === undefined ||
        Option.match(cited, {
          onNone: () => false,
          onSome: (interpretation) =>
            interpretation.status === "established" &&
            Array.some(
              experience.decision.alternatives,
              (item) => item.id === advice.alternativeId,
            ),
        }))
    )
  }),
)

export type EngineeringExperience = typeof EngineeringExperienceSchema.Type

const hostedSupport = (
  support: EngineeringExperience["observations"][number]["support"],
) =>
  Match.value(support).pipe(
    Match.tag("VerifiedFixture", (item) => ({
      _tag: item._tag,
      fixtureId: item.fixtureId,
    })),
    Match.tag("Test", (item) => ({ _tag: item._tag })),
    Match.tag("Citation", (item) => ({ _tag: item._tag })),
    Match.tag("RepositoryHistory", (item) => ({
      _tag: item._tag,
      revision: item.revision,
    })),
    Match.exhaustive,
  )

/** Hosted readers receive cues and classes. Local readers also receive paths and accounts. Citation handles stay undisclosed. */
export const projectEngineeringExperience = (
  experience: EngineeringExperience,
  audience: "hosted" | "repository",
) => ({
  version: experience.version,
  id: experience.id,
  revision: experience.revision,
  repository: experience.repository,
  decision: {
    id: experience.decision.id,
    alternatives: Array.map(experience.decision.alternatives, (item) =>
      audience === "hosted" ? { id: item.id, cue: item.cue } : item,
    ),
  },
  applicability: experience.applicability,
  observations: Array.map(experience.observations, (observation) =>
    audience === "hosted"
      ? { id: observation.id, support: hostedSupport(observation.support) }
      : {
          id: observation.id,
          support: Match.value(observation.support).pipe(
            Match.tag("Citation", (item) => ({ _tag: item._tag })),
            Match.orElse((item) => item),
          ),
        },
  ),
  interpretations: Array.map(experience.interpretations, (item) =>
    audience === "hosted"
      ? {
          id: item.id,
          observationId: item.observationId,
          status: item.status,
        }
      : item,
  ),
  intent:
    audience === "hosted"
      ? { id: experience.intent.id, required: experience.intent.required }
      : experience.intent,
  advice:
    experience.advice === undefined
      ? null
      : {
          alternativeId: experience.advice.alternativeId,
          scope: experience.advice.scope,
        },
  challenge: experience.challenge,
  verification:
    audience === "hosted"
      ? { _tag: experience.verification._tag }
      : experience.verification,
})

const supportFromLesson = (lesson: RuntimeLesson) =>
  Match.value(lesson.evidence).pipe(
    Match.when({ kind: "citation" }, (evidence) => ({
      _tag: "Citation" as const,
      handle: evidence.handle,
      declaredRevision: lesson.revision,
      repository: lesson.repository,
    })),
    Match.when({ kind: "verified-fixture" }, (evidence) => ({
      _tag: "VerifiedFixture" as const,
      fixtureId: evidence.fixtureId,
      declaredRevision: lesson.revision,
      repository: lesson.repository,
    })),
    Match.exhaustive,
  )

const decisionFromLesson = (lesson: RuntimeLesson) =>
  Match.value(lesson.statement).pipe(
    Match.when(lessonConstraints.committedReceipt, () => ({
      id: "retry-after-receipt",
      alternatives: [
        { id: "retry", cue: "retry" },
        {
          id: "require-committed-receipt",
          cue: "require-committed-receipt",
        },
      ],
      chosen: "require-committed-receipt",
      account: "committed-receipt-before-retry",
      challenge: "missing-receipt",
    })),
    Match.when(lessonConstraints.laterConfirmation, () => ({
      id: "later-acknowledgement",
      alternatives: [
        { id: "treat-as-settlement", cue: "treat-as-settlement" },
        {
          id: "require-matching-change",
          cue: "require-matching-change",
        },
      ],
      chosen: "require-matching-change",
      account: "matching-change-before-settlement",
      challenge: "different-change",
    })),
    Match.exhaustive,
  )

/** Maps a reviewed runtime lesson onto the experience declaration without a new domain predicate. */
export const experienceFromRuntimeLesson = (lesson: RuntimeLesson) => {
  const decision = decisionFromLesson(lesson)
  return Schema.decodeUnknownResult(EngineeringExperienceSchema)({
    version: 1,
    id: lesson.id,
    revision: lesson.revision,
    repository: lesson.repository,
    decision: { id: decision.id, alternatives: decision.alternatives },
    applicability: { includes: [lesson.behaviorId], excludes: [] },
    observations: [
      {
        _tag: "Observation",
        id: lesson.probeId,
        support: supportFromLesson(lesson),
      },
    ],
    interpretations: [
      {
        _tag: "Interpretation",
        id: decision.account,
        observationId: lesson.probeId,
        account: decision.account,
        status: "established",
      },
    ],
    intent: { _tag: "Intent", id: decision.chosen, required: decision.chosen },
    advice: {
      _tag: "Advice",
      interpretationId: decision.account,
      alternativeId: decision.chosen,
      scope: lesson.behaviorId,
    },
    challenge: { condition: decision.challenge },
    verification: { _tag: "Test", path: lesson.test },
    revisionIdentity: {
      revision: lesson.revision,
      questionId: lesson.questionId,
      questionRevision: lesson.questionRevision,
    },
  })
}
