import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from "node:crypto"
import { Clock, Effect, Option, Schema } from "effect"

const Uuid = Schema.String.check(Schema.isUUID())
const Identifier = Schema.String.check(
  Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}$/),
)

export const CoverageHandoffSelection = Schema.Struct({
  version: Schema.Literal(1),
  projectId: Uuid,
  questionId: Identifier,
  questionRevision: Schema.Int.check(
    Schema.isBetween({ minimum: 1, maximum: 1_000_000 }),
  ),
  environment: Schema.String.check(
    Schema.isMinLength(1),
    Schema.isMaxLength(128),
  ),
  window: Schema.Struct({
    start: Schema.String,
    end: Schema.String,
  }),
  bindingId: Schema.optional(Uuid),
  deploymentId: Schema.optional(
    Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(128)),
  ),
  asOf: Schema.Int,
})

export type CoverageHandoffSelection = typeof CoverageHandoffSelection.Type

export const COVERAGE_HANDOFF_MAX_LENGTH = 2048

export const OpenCoverageHandoffInput = Schema.Struct({
  projectId: Uuid,
  handle: Schema.String.check(Schema.isMaxLength(COVERAGE_HANDOFF_MAX_LENGTH)),
  questionId: Schema.optional(Identifier),
})
const lifetimeMs = 24 * 60 * 60 * 1000
const version = "v1"
const handoffKey = (secret: string) =>
  createHmac("sha256", secret).update("flowmark/coverage-handoff/v1").digest()

export const sealCoverageHandoff = (
  secret: string,
  selection: CoverageHandoffSelection,
) => {
  const nonce = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", handoffKey(secret), nonce)
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(selection), "utf8"),
    cipher.final(),
  ])
  return (
    version +
    "." +
    Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString("base64url")
  )
}

const decode = Schema.decodeUnknownOption(CoverageHandoffSelection)

const unavailable = { status: "unavailable" as const }

export const openCoverageHandoff = Effect.fn("openCoverageHandoff")(function* (
  secret: string,
  handle: string,
) {
  const [prefix, body, extra] = handle.split(".")
  if (
    prefix !== version ||
    body === undefined ||
    extra !== undefined ||
    handle.length > COVERAGE_HANDOFF_MAX_LENGTH
  ) {
    return unavailable
  }
  const bytes = Buffer.from(body, "base64url")
  if (bytes.length < 28) {
    return unavailable
  }
  const plain = yield* Effect.try({
    try: () => {
      const decipher = createDecipheriv(
        "aes-256-gcm",
        handoffKey(secret),
        bytes.subarray(0, 12),
      )
      decipher.setAuthTag(bytes.subarray(12, 28))
      return Buffer.concat([
        decipher.update(bytes.subarray(28)),
        decipher.final(),
      ]).toString("utf8")
    },
    catch: () => "unavailable" as const,
  }).pipe(Effect.option)
  if (Option.isNone(plain)) {
    return unavailable
  }
  const parsed = yield* Effect.try({
    try: () => JSON.parse(plain.value) as unknown,
    catch: () => "unavailable" as const,
  }).pipe(Effect.option)
  if (Option.isNone(parsed)) {
    return unavailable
  }
  const selection = decode(parsed.value)
  if (Option.isNone(selection)) {
    return unavailable
  }
  const now = yield* Clock.currentTimeMillis
  if (now - selection.value.asOf > lifetimeMs) {
    return {
      status: "expired" as const,
      projectId: selection.value.projectId,
      recoverable: {
        questionId: selection.value.questionId,
        questionRevision: selection.value.questionRevision,
        window: selection.value.window,
      },
    }
  }
  return { status: "open" as const, selection: selection.value }
})
