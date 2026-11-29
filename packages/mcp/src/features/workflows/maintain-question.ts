import { requireAgentAccessProjectId } from "@flowmark/auth/agent-access"
import {
  StoredQuestionMaintenanceSchema,
  maintainQuestionRepair,
} from "@flowmark/api"
import { Effect, Schema } from "effect"
import type { FlowmarkMcpAuthInfo } from "../../auth/claims.js"
import { McpToolInputError, McpToolReadError } from "../../errors.js"
import { resolveMcpGrantFamily } from "../delegated/grant-family.js"
import { mcpDelegatedReader } from "../delegated/reader.js"

export const MaintainQuestionSchema = Schema.Struct({
  version: Schema.Literal(2),
  projectId: Schema.String.check(Schema.isUUID()),
  ...StoredQuestionMaintenanceSchema.fields,
})

export const maintainQuestionForMcp = Effect.fn("MaintainQuestion.execute")(
  function* (identity: FlowmarkMcpAuthInfo, raw: unknown) {
    const { version, projectId, ...request } =
      yield* Schema.decodeUnknownEffect(MaintainQuestionSchema, {
        onExcessProperty: "error",
      })(raw).pipe(
        Effect.mapError(
          () =>
            new McpToolInputError({
              reason:
                "Only version 2 is supported. Supply the installation, question and deployment. Caller conclusions are unsupported.",
            }),
        ),
      )
    yield* requireAgentAccessProjectId("maintain_questions", projectId)
    const family = yield* resolveMcpGrantFamily(identity)
    const maintenance = yield* maintainQuestionRepair(
      mcpDelegatedReader(identity, family.familyId, projectId),
      projectId,
      request,
    ).pipe(
      Effect.catchTags({
        Unauthorized: () =>
          Effect.fail(
            new McpToolReadError({
              reason: "This grant cannot read the question installation.",
            }),
          ),
        PersistenceError: () =>
          Effect.fail(
            new McpToolReadError({
              reason: "Question evidence could not be read.",
            }),
          ),
        InvalidInput: (error) =>
          Effect.fail(new McpToolInputError({ reason: String(error.cause) })),
      }),
    )
    return {
      tool: "maintain_questions" as const,
      version,
      projectId,
      repository: request.question.scope.repository,
      maintenance,
    }
  },
)
