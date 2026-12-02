import { readAuthSecret } from "@flowmark/auth"
import { requireAgentAccessProjectId } from "@flowmark/auth/agent-access"
import {
  contextForChange,
  ContextForChangeWithDecisionSchema as ContextForChangeSchema,
  ChangeEvidenceReadError,
  type GetProjectWorkflowData,
  type AuthorizeAgentRead,
} from "@flowmark/api"
import { Effect, Schema } from "effect"
import type { FlowmarkMcpAuthInfo } from "../../auth/claims.js"
import { McpToolInputError, McpToolReadError } from "../../errors.js"
import {
  assertHistoryWindow,
  type McpToolFailure,
} from "../../tools/response.js"
import { resolveMcpGrantFamily } from "../delegated/grant-family.js"
import { mcpDelegatedReader } from "../delegated/reader.js"
export { ContextForChangeWithDecisionSchema as ContextForChangeSchema } from "@flowmark/api"

export const contextForChangeForMcp: (
  identity: FlowmarkMcpAuthInfo,
  raw: unknown,
) => Effect.Effect<
  Record<string, unknown>,
  McpToolFailure,
  GetProjectWorkflowData | AuthorizeAgentRead
> = Effect.fn("ContextForChange.execute")(
  function* (identity: FlowmarkMcpAuthInfo, raw: unknown) {
    const input = yield* Schema.decodeUnknownEffect(ContextForChangeSchema, {
      onExcessProperty: "error",
    })(raw).pipe(
      Effect.mapError(
        () =>
          new McpToolInputError({
            reason:
              "Supply version 1, an authorized project, repository, bounded time window and a ticket, plan, diff, file or symbol.",
          }),
      ),
    )
    yield* requireAgentAccessProjectId("context_for_change", input.projectId)
    yield* assertHistoryWindow(input.startedAfter, input.startedBefore)
    if (
      input.question &&
      input.question.scope.repository !== input.repository
    ) {
      return yield* Effect.fail(
        new McpToolInputError({
          reason:
            "The supplied question repository must match the authorized repository.",
        }),
      )
    }
    const family = yield* resolveMcpGrantFamily(identity)
    const reader = mcpDelegatedReader(
      identity,
      family.familyId,
      input.projectId,
    )
    return yield* contextForChange(reader, input, {
      citationSecret: readAuthSecret().pipe(
        Effect.mapError(
          () =>
            new ChangeEvidenceReadError({
              reason: "Runtime citations are not configured.",
            }),
        ),
      ),
      citationHref: (handle) =>
        new URL("/runs/citation#" + handle, identity.issuer).href,
    })
  },
  Effect.catchTags({
    PersistenceError: () =>
      Effect.fail(
        new McpToolReadError({ reason: "Runtime context could not be read." }),
      ),
    ChangeEvidenceReadError: (error) =>
      Effect.fail(new McpToolReadError({ reason: error.reason })),
  }),
)
