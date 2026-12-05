import { Array, Option, Result, Schema } from "effect"
import { EngineeringExperienceSchema } from "./engineering-experience.js"

const Identifier = Schema.String.check(
  Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}$/),
)
const ExperienceId = Schema.String.check(
  Schema.isPattern(/^[a-z0-9][a-z0-9._-]{0,79}$/),
)
const Sha = Schema.String.check(Schema.isPattern(/^[0-9a-f]{40}$/))
const Cue = Identifier

const SourceSchema = Schema.Struct({
  id: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
  provenance: Schema.Literals([
    "reverted-change",
    "stated-reason",
    "executable-reproduction",
    "unresolved-hypothesis",
    "cited-testimony",
  ]),
  corroborated: Schema.Boolean,
  revision: Sha,
  paths: Schema.Array(Identifier).check(Schema.isMaxLength(8)),
})

const Alternative = Schema.Struct({ id: Identifier, cue: Cue })

export const ExperienceDraftInputSchema = Schema.Struct({
  repository: Identifier,
  changesDecision: Schema.optional(Schema.Boolean),
  promote: Schema.optional(Schema.Boolean),
  decision: Schema.optional(
    Schema.Struct({
      id: Identifier,
      failed: Identifier,
      alternatives: Schema.Array(Alternative).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(4),
      ),
    }),
  ),
  challenge: Schema.optional(Cue),
  intent: Schema.optional(
    Schema.Union([
      Schema.Struct({ unknown: Schema.Literal(true) }),
      Schema.Struct({ required: Cue }),
    ]),
  ),
  procedure: Schema.optional(Cue),
  applicability: Schema.optional(
    Schema.Struct({
      includes: Schema.Array(Cue).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(8),
      ),
      excludes: Schema.Array(Cue).check(Schema.isMaxLength(8)),
    }),
  ),
  sources: Schema.Array(SourceSchema).check(Schema.isMaxLength(8)),
  // The author reports the outcome of running the same test against both alternatives.
  verifiedTest: Schema.optional(
    Schema.Struct({
      decisionId: Identifier,
      revertedSourceId: SourceSchema.fields.id,
      testSourceId: SourceSchema.fields.id,
      testRevision: Sha,
      testPath: Identifier,
      failedAlternative: Identifier,
      passingAlternative: Identifier,
    }),
  ),
  existingIds: Schema.optional(
    Schema.Array(ExperienceId).check(Schema.isMaxLength(32)),
  ),
})

const experienceIdFor = (decisionId: string) => {
  const lowered = decisionId
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, "-")
    .replace(/^[^a-z0-9]+/, "")
  return (lowered.length === 0 ? "draft" : lowered).slice(0, 79)
}

const notAdmitted = {
  status: "not-admitted" as const,
  acceptance: "local-unreviewed" as const,
  promoted: false as const,
  durable: false as const,
  reason: "no-decision" as const,
}

const intentCue = (
  intent:
    { readonly unknown: true } | { readonly required: string } | undefined,
) => (intent && "required" in intent ? intent.required : "unknown")

export const draftExperience = (raw: unknown) =>
  Schema.decodeUnknownResult(ExperienceDraftInputSchema, {
    onExcessProperty: "error",
  })(raw).pipe(
    Result.map((input) => {
      const decision = input.decision
      const alternatives = decision?.alternatives ?? []
      const distinct =
        new Set(Array.map(alternatives, (item) => item.id)).size ===
          alternatives.length &&
        new Set(Array.map(alternatives, (item) => item.cue)).size ===
          alternatives.length
      const verifiedTest = input.verifiedTest
      const preferred = Option.getOrUndefined(
        Array.findFirst(alternatives, (item) => item.id !== decision?.failed),
      )
      const actionable =
        input.changesDecision !== false &&
        decision !== undefined &&
        alternatives.length >= 2 &&
        distinct &&
        preferred !== undefined &&
        Array.some(alternatives, (item) => item.id === decision.failed) &&
        input.challenge !== undefined
      if (!actionable || decision === undefined || preferred === undefined) {
        return notAdmitted
      }
      const reverted = Option.getOrUndefined(
        Array.findFirst(
          input.sources,
          (source) =>
            source.id === verifiedTest?.revertedSourceId &&
            source.provenance === "reverted-change" &&
            source.corroborated,
        ),
      )
      const reproduction = Option.getOrUndefined(
        Array.findFirst(
          input.sources,
          (source) =>
            verifiedTest !== undefined &&
            source.id === verifiedTest.testSourceId &&
            source.revision === verifiedTest.testRevision &&
            source.paths.includes(verifiedTest.testPath) &&
            source.provenance === "executable-reproduction" &&
            source.corroborated,
        ),
      )
      const unsupported = Option.match(
        Array.findFirst(
          input.sources,
          (source) =>
            source.provenance === "unresolved-hypothesis" ||
            source.provenance === "cited-testimony" ||
            source.provenance === "stated-reason",
        ),
        { onNone: () => undefined, onSome: (source) => source },
      )
      const passing = Option.getOrUndefined(
        Array.findFirst(
          alternatives,
          (item) => item.id === verifiedTest?.passingAlternative,
        ),
      )
      const tested =
        verifiedTest &&
        reverted &&
        reproduction &&
        passing &&
        verifiedTest.decisionId === decision.id &&
        verifiedTest.failedAlternative === decision.failed &&
        passing.id !== decision.failed &&
        verifiedTest.testPath.endsWith(".test.ts")
          ? { reverted, reproduction, path: verifiedTest.testPath, passing }
          : undefined
      const hypothesisSource =
        unsupported ??
        Option.getOrUndefined(
          Array.findFirst(
            input.sources,
            (source) =>
              source.provenance === "reverted-change" && source.corroborated,
          ),
        )
      const id = experienceIdFor(decision.id)
      const includes = input.applicability?.includes ?? [
        tested?.passing.cue ?? preferred.cue,
      ]
      const required = intentCue(input.intent)
      const base = {
        version: 1 as const,
        id,
        revision: 1,
        repository: input.repository,
        decision: { id: decision.id, alternatives },
        applicability: {
          includes,
          excludes: input.applicability?.excludes ?? [],
        },
        intent: {
          _tag: "Intent" as const,
          id: required,
          required,
        },
        challenge: { condition: input.challenge ?? "unresolved" },
      }
      const investigation = input.promote === false
      const candidate = investigation
        ? {
            ...base,
            observations: [
              {
                _tag: "Observation" as const,
                id: "local-investigation",
                support: {
                  _tag: "RepositoryHistory" as const,
                  revision: hypothesisSource?.revision ?? "a".repeat(40),
                },
              },
            ],
            interpretations: [
              {
                _tag: "Interpretation" as const,
                id: "local-investigation",
                observationId: "local-investigation",
                account: "local-investigation",
                status: "hypothesis" as const,
              },
            ],
            verification: {
              _tag: "Investigation" as const,
              procedure: input.procedure ?? "local-investigation",
            },
          }
        : tested
          ? {
              ...base,
              observations: [
                {
                  _tag: "Observation" as const,
                  id: "reverted-change",
                  support: {
                    _tag: "RepositoryHistory" as const,
                    revision: tested.reverted.revision,
                  },
                },
                {
                  _tag: "Observation" as const,
                  id: "tested-condition",
                  support: {
                    _tag: "Test" as const,
                    path: tested.path,
                  },
                },
              ],
              interpretations: [
                {
                  _tag: "Interpretation" as const,
                  id: "unsupported-cause",
                  observationId: "reverted-change",
                  account: "history-does-not-explain-why",
                  status: "hypothesis" as const,
                },
                {
                  _tag: "Interpretation" as const,
                  id: "tested-condition",
                  observationId: "tested-condition",
                  account: "tested-condition",
                  status: "established" as const,
                },
              ],
              advice: {
                _tag: "Advice" as const,
                interpretationId: "tested-condition",
                alternativeId: tested.passing.id,
                scope: includes[0] ?? tested.passing.cue,
              },
              verification: {
                _tag: "Test" as const,
                path: tested.path,
              },
            }
          : hypothesisSource
            ? {
                ...base,
                observations: [
                  {
                    _tag: "Observation" as const,
                    id: "unsupported-cause",
                    support: {
                      _tag: "RepositoryHistory" as const,
                      revision: hypothesisSource.revision,
                    },
                  },
                ],
                interpretations: [
                  {
                    _tag: "Interpretation" as const,
                    id: "unsupported-cause",
                    observationId: "unsupported-cause",
                    account: "unsupported-cause",
                    status: "hypothesis" as const,
                  },
                ],
                verification: {
                  _tag: "Investigation" as const,
                  procedure: input.procedure ?? "unresolved-cause",
                },
              }
            : undefined
      if (!candidate) {
        return notAdmitted
      }
      const experience = Schema.decodeUnknownResult(
        EngineeringExperienceSchema,
      )(candidate)
      if (Result.isFailure(experience)) {
        return notAdmitted
      }
      const status = investigation
        ? ("investigation" as const)
        : tested
          ? ("proposal" as const)
          : ("hypothesis" as const)
      return {
        status,
        acceptance: "local-unreviewed" as const,
        promoted: false as const,
        durable: status === "proposal",
        reused: (input.existingIds ?? []).includes(id),
        id,
        sources:
          status === "proposal" && tested
            ? [tested.reverted.id, tested.reproduction.id]
            : hypothesisSource
              ? [hypothesisSource.id]
              : [],
        experience: experience.success,
      }
    }),
  )
