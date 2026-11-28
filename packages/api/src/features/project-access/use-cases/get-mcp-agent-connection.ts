import {
  DelegatedAccessRepository,
  DelegatedConnectionProjectSchema,
} from "../ports/delegated-access-repository.js"
import { Array, Context, Effect, Layer, Match, Schema } from "effect"
import { Unauthorized, type PersistenceError } from "../../../errors.js"

export const McpAgentConnectionProjectSchema = Schema.Struct({
  ...DelegatedConnectionProjectSchema.fields,
  installationStatus: Schema.Literals([
    "connected",
    "not-connected",
    "diagnostic-access-required",
  ]),
})

export const McpAgentConnectionSnapshotSchema = Schema.Struct({
  authorizationCodeId: Schema.String,
  clientId: Schema.String,
  clientName: Schema.NullOr(Schema.String),
  resourceUrl: Schema.String,
  readScope: Schema.Literal("flowmark:read"),
  projects: Schema.Array(McpAgentConnectionProjectSchema),
  projectId: Schema.NullOr(Schema.String),
  toolsEnabled: Schema.Array(Schema.String),
  toolsPending: Schema.Array(Schema.String),
})

export type McpAgentConnectionSnapshot =
  typeof McpAgentConnectionSnapshotSchema.Type

const MCP_TOOLS_ENABLED = [
  "get_connection",
  "list_workflows",
  "find_runs",
  "get_run",
  "compare_run",
  "get_workflow_insights",
  "find_executions",
  "explain_execution",
  "context_for_change",
  "compare_behavior",
  "discover_boundaries",
  "propose_lesson",
  "propose_observation_repair",
  "assess_coverage",
  "maintain_questions",
  "evaluate_release",
] as const
const MCP_TOOLS_PENDING = [] as const

export interface GetMcpAgentConnectionService {
  readonly resolve: (input: {
    readonly userId: string
    readonly clientId: string
    readonly authorizationCodeId: string
    readonly resourceUrl: string
    readonly authenticatedAt: Date
  }) => Effect.Effect<
    McpAgentConnectionSnapshot,
    Unauthorized | PersistenceError
  >
}

export class GetMcpAgentConnection extends Context.Service<
  GetMcpAgentConnection,
  GetMcpAgentConnectionService
>()("@flowmark/api/GetMcpAgentConnection") {}

export const GetMcpAgentConnectionLive = Layer.effect(
  GetMcpAgentConnection,
  Effect.gen(function* () {
    const repository = yield* DelegatedAccessRepository
    return GetMcpAgentConnection.of({
      resolve: Effect.fn("GetMcpAgentConnection.resolve")(function* (input) {
        const row = yield* repository.connection(input)
        if (!row) {
          return yield* Effect.fail(new Unauthorized({ permission: "read" }))
        }
        yield* repository.recordAuthenticated({
          userId: input.userId,
          clientId: input.clientId,
          authorizationCodeId: input.authorizationCodeId,
          at: input.authenticatedAt,
        })
        return {
          authorizationCodeId: row.authorizationCodeId,
          clientId: row.clientId,
          clientName: row.clientName,
          resourceUrl: input.resourceUrl,
          readScope: "flowmark:read",
          projectId:
            row.projects.length === 1 ? (row.projects[0]?.id ?? null) : null,
          projects: Array.map(row.projects, (project) => ({
            ...project,
            installationStatus: Match.value(project.installationAccess).pipe(
              Match.when(
                "restricted",
                () => "diagnostic-access-required" as const,
              ),
              Match.orElse(() =>
                project.installations.length === 0
                  ? ("not-connected" as const)
                  : ("connected" as const),
              ),
            ),
          })),
          toolsEnabled: [...MCP_TOOLS_ENABLED],
          toolsPending: [...MCP_TOOLS_PENDING],
        } satisfies McpAgentConnectionSnapshot
      }),
    })
  }),
)
