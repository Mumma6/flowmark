import { Array, Option, Result, Schema } from "effect"

const Identifier = Schema.String.check(
  Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}$/),
)
const ExperienceId = Schema.String.check(
  Schema.isPattern(/^[a-z0-9][a-z0-9._-]{0,79}$/),
)
const Revision = Schema.Int.check(
  Schema.isBetween({ minimum: 1, maximum: 1_000_000 }),
)
const Digest = Schema.String.check(Schema.isPattern(/^sha256:[a-f0-9]{64}$/))

/**
 * Safe manifest projection. A checkout draft stays local. A reviewed source
 * file can be used without a receipt. A deployment receipt attests carriage
 * of this digest and does not prove that a pull request was reviewed.
 * A legacy lesson and an experience with the same logical id must share one
 * revision; a mismatch fails instead of choosing a winner.
 */
export const ManifestExperienceSchema = Schema.Struct({
  id: ExperienceId,
  logicalId: ExperienceId,
  revision: Revision,
  contentDigest: Digest,
  provenance: Schema.Literal("reviewed-source"),
})

export type ManifestExperience = typeof ManifestExperienceSchema.Type

const DraftClaimSchema = Schema.Struct({
  acceptance: Schema.Literal("local-unreviewed"),
  id: ExperienceId,
  revision: Revision,
  repository: Identifier,
})

const SourceClaimSchema = Schema.Struct({
  ...ManifestExperienceSchema.fields,
  repository: Identifier,
})

export const mapLegacyLesson = (lesson: {
  readonly id: string
  readonly revision: number
}) => ({
  logicalId: lesson.id,
  revision: lesson.revision,
  from: "legacy-lesson" as const,
})

export const reconcileExperienceItems = (
  lessons: readonly { readonly id: string; readonly revision: number }[],
  experiences: readonly ManifestExperience[],
) => {
  const lessonRevision = new Map(
    Array.map(lessons, (lesson) => [lesson.id, lesson.revision]),
  )
  const seen = new Set<string>()
  const conflict = Array.findFirst(experiences, (item) => {
    const previous = lessonRevision.get(item.logicalId)
    const duplicate = seen.has(item.logicalId)
    seen.add(item.logicalId)
    return duplicate || (previous !== undefined && previous !== item.revision)
  })
  return Option.match(conflict, {
    onSome: (item) =>
      Result.fail({ logicalId: item.logicalId, reason: "conflict" as const }),
    onNone: () =>
      Result.succeed([
        ...Array.map(lessons, mapLegacyLesson),
        ...Array.flatMap(experiences, (item) =>
          lessonRevision.has(item.logicalId)
            ? []
            : [
                {
                  logicalId: item.logicalId,
                  revision: item.revision,
                  contentDigest: item.contentDigest,
                  from: "reviewed-source" as const,
                },
              ],
        ),
      ]),
  })
}

export const readExperienceClaim = (
  raw: unknown,
  attestation?: {
    readonly manifest: {
      readonly repository: string
      readonly artifactDigest: string
      readonly revision: string
    }
    readonly receipt: {
      readonly repository: string
      readonly artifactDigest: string
      readonly revision: string
      readonly carriedContentDigest: string
    }
  },
) => {
  const draft = Schema.decodeUnknownResult(DraftClaimSchema)(raw)
  if (Result.isSuccess(draft)) {
    return {
      guidance: "none" as const,
      provenance: "unmerged-draft" as const,
      reviewed: false as const,
      reason: "unmerged-draft" as const,
    }
  }
  const source = Schema.decodeUnknownResult(SourceClaimSchema, {
    onExcessProperty: "error",
  })(raw)
  if (Result.isFailure(source)) {
    return {
      guidance: "none" as const,
      provenance: "unmerged-draft" as const,
      reviewed: false as const,
      reason: "unmerged-draft" as const,
    }
  }
  if (attestation === undefined) {
    return {
      guidance: "local" as const,
      provenance: "reviewed-source" as const,
      reviewed: false as const,
      logicalId: source.success.logicalId,
      revision: source.success.revision,
      contentDigest: source.success.contentDigest,
    }
  }
  const { manifest, receipt } = attestation
  const matches =
    manifest.repository === source.success.repository &&
    receipt.repository === manifest.repository &&
    receipt.artifactDigest === manifest.artifactDigest &&
    receipt.revision === manifest.revision &&
    receipt.carriedContentDigest === source.success.contentDigest
  if (!matches) {
    return {
      guidance: "none" as const,
      provenance: "deployment-receipt" as const,
      reviewed: false as const,
      reason: "receipt-mismatch" as const,
    }
  }
  return {
    guidance: "carried" as const,
    provenance: "deployment-receipt" as const,
    reviewed: false as const,
    logicalId: source.success.logicalId,
    revision: source.success.revision,
    contentDigest: source.success.contentDigest,
  }
}
