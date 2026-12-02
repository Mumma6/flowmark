import { GetMcpAgentConnection } from "@flowmark/api"
import { Effect } from "effect"
import type { FlowmarkMcpAuthInfo } from "../../auth/claims.js"
import { McpConnectionResolveError } from "../../errors.js"
import { resolveMcpGrantFamily } from "../delegated/grant-family.js"
import { AssessCoverageSchema } from "../workflows/assess-coverage.js"
import { EvaluateReleaseSchema } from "../workflows/evaluate-release.js"
import { MaintainQuestionSchema } from "../workflows/maintain-question.js"

const coverageVersion: number = AssessCoverageSchema.fields.version.literal
const releaseVersion: number = EvaluateReleaseSchema.fields.version.literal
const maintenanceVersion: number = MaintainQuestionSchema.fields.version.literal

export const mcpToolContracts = {
  changeEvidence: [
    "context_for_change",
    "discover_boundaries",
    "propose_observation_repair",
    "propose_lesson",
  ],
  runInspection: [
    "list_workflows",
    "find_runs",
    "get_run",
    "compare_run",
    "get_workflow_insights",
    "find_executions",
    "explain_execution",
    "compare_behavior",
  ],
  versioned: {
    context_for_change: {
      version: 1,
      decisionRecall: "optional-decision-field",
      legacy: "Omit decision to retain the ordinary version 1 response.",
      missingGrant:
        "Use get_connection to select a granted project. Ask the owner for access when none is available.",
    },
    assess_coverage: {
      version: coverageVersion,
      readsStoredEvidence: coverageVersion >= 2,
      unsupportedVersions: coverageVersion >= 2 ? [1] : [],
    },
    evaluate_release: {
      version: releaseVersion,
      readsStoredEvidence: releaseVersion >= 2,
      unsupportedVersions: releaseVersion >= 2 ? [1] : [],
    },
    maintain_questions: {
      version: maintenanceVersion,
      readsStoredEvidence: maintenanceVersion >= 2,
      unsupportedVersions: maintenanceVersion >= 2 ? [1] : [],
    },
  },
}

export const resolveMcpConnection = Effect.fn("McpConnection.resolve")(
  function* (identity: FlowmarkMcpAuthInfo) {
    const family = yield* resolveMcpGrantFamily(identity)
    const getMcp = yield* GetMcpAgentConnection
    return yield* getMcp
      .resolve({
        userId: identity.subjectUserId,
        clientId: identity.clientId,
        authorizationCodeId: family.familyId,
        resourceUrl: identity.resourceUrl,
        authenticatedAt: new Date(),
      })
      .pipe(
        Effect.map((connection) => ({
          ...connection,
          toolContracts: mcpToolContracts,
        })),
        Effect.catchTags({
          PersistenceError: () =>
            Effect.fail(
              new McpConnectionResolveError({
                reason: "Connection details could not be read.",
              }),
            ),
        }),
      )
  },
)
