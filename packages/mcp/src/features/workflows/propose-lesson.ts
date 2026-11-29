import { readAuthSecret } from "@flowmark/auth"
import { requireAgentAccessProjectId } from "@flowmark/auth/agent-access"
import { ProposeLessonInputSchema, proposeRuntimeLesson } from "@flowmark/api"
import { Effect, Schema } from "effect"
import type { FlowmarkMcpAuthInfo } from "../../auth/claims.js"
import { McpToolInputError, McpToolReadError } from "../../errors.js"
import { resolveMcpGrantFamily } from "../delegated/grant-family.js"
import { mcpDelegatedReader } from "../delegated/reader.js"

export const ProposeLessonSchema = Schema.Struct({
  version: Schema.Literal(1),
  projectId: Schema.String.check(Schema.isUUID()),
  ...ProposeLessonInputSchema.fields,
})

export const proposeLessonForMcp = Effect.fn("ProposeLesson.execute")(
  function* (identity: FlowmarkMcpAuthInfo, raw: unknown) {
    const { version, projectId, ...request } =
      yield* Schema.decodeUnknownEffect(ProposeLessonSchema, {
        onExcessProperty: "error",
      })(raw).pipe(
        Effect.mapError(
          () =>
            new McpToolInputError({
              reason:
                "Supply a scoped question case or fixture and a repository regression test path.",
            }),
        ),
      )
    yield* requireAgentAccessProjectId("propose_lesson", projectId)
    const family = yield* resolveMcpGrantFamily(identity)
    const secret = yield* readAuthSecret().pipe(
      Effect.mapError(
        () =>
          new McpToolReadError({
            reason: "Runtime citations are not configured.",
          }),
      ),
    )
    const proposal = yield* proposeRuntimeLesson(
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
              reason: "This grant cannot read the lesson evidence.",
            }),
          ),
        PersistenceError: () =>
          Effect.fail(
            new McpToolReadError({
              reason: "Lesson evidence could not be read.",
            }),
          ),
      }),
    )
    return { tool: "propose_lesson" as const, version, projectId, proposal }
  },
)
