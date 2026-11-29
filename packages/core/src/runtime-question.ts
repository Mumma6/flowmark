import { Array, HashSet, Record, Schema } from "effect"
import {
  RuntimeProbeReferenceSchema,
  RuntimeReferenceNamespaceSchema,
  RuntimeSourceRevisionSchema,
} from "./runtime-observation.js"

const identifier = RuntimeProbeReferenceSchema.fields.probeId
const revision = Schema.Int.check(
  Schema.isBetween({ minimum: 1, maximum: 1_000_000 }),
)
const decision = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(200),
)
const exclusion = Schema.Literals([
  "retired",
  "unsupported-boundary",
  "policy-excluded",
])

const evidenceFields = {
  id: identifier,
  revision,
  scope: Schema.Struct({
    repository: identifier,
    service: identifier,
    workflow: identifier,
  }),
  behaviorId: identifier,
  behaviorRevision: identifier,
  changeNamespace: RuntimeReferenceNamespaceSchema,
}

const questionFields = {
  ...evidenceFields,
  version: Schema.Literal(1),
  text: decision.check(Schema.makeFilter((value) => value.trim().length > 0)),
  choices: Schema.Tuple([decision, decision]),
  eligibleUnit: Schema.Literal("logical-request"),
  maturity: Schema.Literal("completed-fixture-transaction"),
  fixture: identifier,
  excludedReason: Schema.optional(exclusion),
}

const distinctChoices = ({
  choices,
}: {
  readonly choices: readonly [string, string]
}) =>
  choices[0].trim() !== choices[1].trim() &&
  Array.every(choices, (choice) => choice.trim().length > 0)

const receiptRoles = {
  predicate: Schema.Literal("receipt-for-same-change"),
  requestProbe: identifier,
  committedReceiptProbe: identifier,
}
const confirmationRoles = {
  predicate: Schema.Literal("confirmation-for-same-change"),
  attemptProbe: identifier,
  confirmationProbe: identifier,
}

const distinctReceiptRoles = ({
  requestProbe,
  committedReceiptProbe,
}: {
  readonly requestProbe: string
  readonly committedReceiptProbe: string
}) => requestProbe !== committedReceiptProbe

const distinctConfirmationRoles = ({
  attemptProbe,
  confirmationProbe,
}: {
  readonly attemptProbe: string
  readonly confirmationProbe: string
}) => attemptProbe !== confirmationProbe

/** The fields needed to classify a stored case, with no decision text. */
export const RuntimeQuestionEvidenceSchema = Schema.Union([
  Schema.Struct({ ...evidenceFields, ...receiptRoles }).check(
    Schema.makeFilter(distinctReceiptRoles),
  ),
  Schema.Struct({ ...evidenceFields, ...confirmationRoles }).check(
    Schema.makeFilter(distinctConfirmationRoles),
  ),
])
export type RuntimeQuestionEvidence = typeof RuntimeQuestionEvidenceSchema.Type

const ReceiptQuestionSchema = Schema.Struct({
  ...questionFields,
  ...receiptRoles,
}).check(
  Schema.makeFilter(
    (question) => distinctReceiptRoles(question) && distinctChoices(question),
  ),
)

const ConfirmationQuestionSchema = Schema.Struct({
  ...questionFields,
  ...confirmationRoles,
}).check(
  Schema.makeFilter(
    (question) =>
      distinctConfirmationRoles(question) && distinctChoices(question),
  ),
)

/** Repository-owned semantics. Source paths belong to the release manifest. */
export const RuntimeQuestionSchema = Schema.Union([
  ReceiptQuestionSchema,
  ConfirmationQuestionSchema,
])

export type RuntimeQuestion = typeof RuntimeQuestionSchema.Type

export function questionProbeIds(
  question: RuntimeQuestionEvidence,
): readonly [string, string] {
  if (question.predicate === "receipt-for-same-change") {
    return [question.requestProbe, question.committedReceiptProbe]
  }
  return [question.attemptProbe, question.confirmationProbe]
}

const sameQuestion = Schema.toEquivalence(RuntimeQuestionSchema)
export function isRuntimeQuestionSuccessor(
  previous: RuntimeQuestion,
  current: RuntimeQuestion,
) {
  return (
    current.id === previous.id &&
    (current.revision > previous.revision || sameQuestion(previous, current))
  )
}

const uuid = Schema.String.check(Schema.isUUID())
export const runtimeQuestionCases = [
  "linked",
  "otherRequest",
  "rollback",
] as const
export const confirmationQuestionCases = [
  "linked",
  "otherChange",
  "unlinked",
] as const

const distinctRuns = <T extends Record<string, string>>(runs: T) =>
  HashSet.size(HashSet.fromIterable(Record.values(runs))) === 3

const checkFields = {
  previousQuestion: Schema.optional(RuntimeQuestionSchema),
  fixture: identifier,
  questionId: identifier,
  questionRevision: revision,
  allowedChangeNamespaces: Schema.Array(RuntimeReferenceNamespaceSchema).check(
    Schema.isMaxLength(12),
  ),
  approvedExclusion: Schema.optional(exclusion),
  environment: identifier,
  bindingId: RuntimeProbeReferenceSchema.fields.bindingId,
  deploymentId: RuntimeProbeReferenceSchema.fields.deploymentId,
  artifactDigest: RuntimeProbeReferenceSchema.fields.artifactDigest,
  sourceRevision: RuntimeSourceRevisionSchema,
}

/** CI supplies the reviewed field policy and identities independently of the declaration. */
export const RuntimeQuestionCheckSchema = Schema.Union([
  Schema.Struct({
    ...checkFields,
    question: ReceiptQuestionSchema,
    runs: Schema.optional(
      Schema.Struct({ linked: uuid, otherRequest: uuid, rollback: uuid }).check(
        Schema.makeFilter(distinctRuns),
      ),
    ),
  }),
  Schema.Struct({
    ...checkFields,
    question: ConfirmationQuestionSchema,
    runs: Schema.optional(
      Schema.Struct({ linked: uuid, otherChange: uuid, unlinked: uuid }).check(
        Schema.makeFilter(distinctRuns),
      ),
    ),
  }),
])

export type RuntimeQuestionCheck = typeof RuntimeQuestionCheckSchema.Type
