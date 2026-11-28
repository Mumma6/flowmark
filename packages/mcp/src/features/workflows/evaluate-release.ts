import { readAuthSecret } from "@flowmark/auth"
import { requireAgentAccessProjectId } from "@flowmark/auth/agent-access"
import {
  StoredReleaseEvaluationSchema,
  evaluateReleaseChange,
} from "@flowmark/api"
import { Effect, Schema } from "effect"
import type { FlowmarkMcpAuthInfo } from "../../auth/claims.js"
import { McpToolInputError, McpToolReadError } from "../../errors.js"
import { resolveMcpGrantFamily } from "../delegated/grant-family.js"
import { mcpDelegatedReader } from "../delegated/reader.js"

export const EvaluateReleaseSchema = Schema.Struct({
  version: Schema.Literal(2),
  projectId: Schema.String.check(Schema.isUUID()),
  ...StoredReleaseEvaluationSchema.fields,
})

export const evaluateReleaseForMcp = Effect.fn("EvaluateRelease.execute")(
  function* (identity: FlowmarkMcpAuthInfo, raw: unknown) {
    const { version, projectId, ...request } =
      yield* Schema.decodeUnknownEffect(EvaluateReleaseSchema, {
        onExcessProperty: "error",
      })(raw).pipe(
        Effect.mapError(
          () =>
            new McpToolInputError({
              reason:
                "Only version 2 is supported. Supply the reviewed question, deployment windows and a sealed citation handle.",
            }),
        ),
      )
    yield* requireAgentAccessProjectId("evaluate_release", projectId)
    const family = yield* resolveMcpGrantFamily(identity)
    const secret = yield* readAuthSecret().pipe(
      Effect.mapError(
        () =>
          new McpToolReadError({
            reason: "Runtime citations are not configured.",
          }),
      ),
    )
    const evaluation = yield* evaluateReleaseChange(
      mcpDelegatedReader(identity, family.familyId, projectId),
      projectId,
      secret,
      request,
    ).pipe(
      Effect.catchTags({
        InvalidInput: (error) =>
          Effect.fail(new McpToolInputError({ reason: String(error.cause) })),
        Unauthorized: () =>
          Effect.fail(
            new McpToolReadError({
              reason: "This grant cannot read the release evidence.",
            }),
          ),
        PersistenceError: () =>
          Effect.fail(
            new McpToolReadError({
              reason: "Release evidence could not be read.",
            }),
          ),
      }),
    )
    return { tool: "evaluate_release" as const, version, projectId, evaluation }
  },
)
