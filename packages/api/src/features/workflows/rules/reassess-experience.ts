import { EngineeringExperienceSchema } from "@flowmarkdev/core"
import { Match, Result, Schema } from "effect"

export const ExperienceReassessmentSchema = Schema.Struct({
  experience: EngineeringExperienceSchema,
  interpretationId: EngineeringExperienceSchema.fields.intent.fields.id,
  successorRevision: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  retired: Schema.Boolean,
  evidence: Schema.Literals([
    "repository-test-supports",
    "repository-test-contradicts",
    "different-input",
    "expired",
    "unavailable",
  ]),
})

/** Repository review input. Reported tests never establish a production outcome. */
export const reassessRepositoryExperience = (raw: unknown) =>
  Schema.decodeUnknownResult(ExperienceReassessmentSchema, {
    onExcessProperty: "error",
  })(raw).pipe(
    Result.map((input) => {
      const { experience, interpretationId, successorRevision } = input
      const interpretation = experience.interpretations.find(
        (item) => item.id === interpretationId,
      )
      const relevant =
        interpretation !== undefined &&
        experience.advice?.interpretationId === interpretationId
      const status = Match.value(input).pipe(
        Match.when({ retired: true }, () => "retired" as const),
        Match.when({ evidence: "repository-test-contradicts" }, () =>
          relevant && successorRevision > experience.revision
            ? ("propose-narrowing" as const)
            : ("investigate" as const),
        ),
        Match.when({ evidence: "repository-test-supports" }, () =>
          relevant
            ? ("repository-supported" as const)
            : ("investigate" as const),
        ),
        Match.when(
          { evidence: "different-input" },
          () => "look-alike" as const,
        ),
        Match.orElse(() => "unsupported" as const),
      )
      return {
        status,
        source: "repository-reported" as const,
        interpretationId,
        rate: null,
        causalClaim: false as const,
        nextCheck: experience.verification,
        missingRuntimeEvidence:
          "An authorized execution must attest the claimed handling on the successor artifact.",
        proposal:
          status === "propose-narrowing"
            ? {
                id: experience.id,
                previousRevision: experience.revision,
                proposedRevision: successorRevision,
                interpretationId,
                acceptance: "repository-review-required" as const,
              }
            : null,
      }
    }),
  )
