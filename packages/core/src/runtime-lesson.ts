import { Schema } from "effect"

const identifier = Schema.String.check(
  Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}$/),
)
const path = Schema.String.check(
  Schema.isPattern(
    /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*(?:\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)*$/,
  ),
  Schema.isMaxLength(512),
)
const revision = Schema.Int.check(
  Schema.isBetween({ minimum: 1, maximum: 1_000_000 }),
)

export const lessonConstraints = {
  committedReceipt:
    "Check for a committed receipt for the original change before retrying.",
  laterConfirmation:
    "Require a matching logical change before treating a later confirmation as settlement.",
} as const

/** Reviewable repository data. Statements contain no interpolated runtime or caller text. */
export const RuntimeLessonSchema = Schema.Struct({
  version: Schema.Literal(1),
  id: Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9._-]{0,79}$/)),
  revision,
  statement: Schema.Literals([
    lessonConstraints.committedReceipt,
    lessonConstraints.laterConfirmation,
  ]),
  repository: identifier,
  behaviorId: identifier,
  behaviorRevision: identifier,
  probeId: identifier,
  path,
  symbol: Schema.String.check(
    Schema.isPattern(/^[a-zA-Z_$][a-zA-Z0-9_$.-]{0,127}$/),
  ),
  questionId: identifier,
  questionRevision: revision,
  test: path.check(Schema.isPattern(/\.test\.ts$/)),
  sourceRevision: Schema.String.check(
    Schema.isPattern(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/),
  ),
  evidence: Schema.Union([
    Schema.Struct({
      kind: Schema.Literal("citation"),
      handle: Schema.String.check(
        Schema.isPattern(/^v1\.[A-Za-z0-9_-]{39,8189}$/),
      ),
    }),
    Schema.Struct({
      kind: Schema.Literal("verified-fixture"),
      fixtureId: identifier,
    }),
  ]),
})
export type RuntimeLesson = typeof RuntimeLessonSchema.Type
