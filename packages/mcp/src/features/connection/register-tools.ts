import {
  ProposeLessonSchema,
  proposeLessonForMcp,
} from "../workflows/propose-lesson.js"
import {
  CompareBehaviorSchema,
  compareBehaviorForMcp,
} from "../workflows/compare-behavior.js"
import {
  DiscoverBoundariesSchema,
  discoverBoundariesForMcp,
} from "../workflows/discover-boundaries.js"
import {
  ProposeObservationRepairSchema,
  proposeObservationRepairDescription,
  proposeObservationRepairForMcp,
} from "../workflows/propose-observation-repair.js"
import {
  AssessCoverageSchema,
  assessCoverageForMcp,
} from "../workflows/assess-coverage.js"
import {
  MaintainQuestionSchema,
  maintainQuestionForMcp,
} from "../workflows/maintain-question.js"
import {
  EvaluateReleaseSchema,
  evaluateReleaseForMcp,
} from "../workflows/evaluate-release.js"
import {
  ContextForChangeSchema,
  contextForChangeForMcp,
} from "../workflows/context-for-change.js"
import {
  ExplainExecutionSchema,
  FindExecutionsSchema,
  explainExecutionForMcp,
  findExecutionsForMcp,
} from "../workflows/execution-reads.js"
import { toJsonSchemaDocument } from "effect/Schema"
import type { AuthorizeAgentRead } from "@flowmark/api"
import { GetProjectWorkflowData } from "@flowmark/api"
import {
  createMcpHandler,
  fromJsonSchema,
  McpServer,
} from "@modelcontextprotocol/server"
import {
  registerRunEvidenceTool,
  registerEvidenceResource,
} from "./evidence-resource.js"
import { Effect, Exit } from "effect"
import type { FlowmarkMcpAuthInfo } from "../../auth/claims.js"
import type { ResolvedAgentAccessRuntime } from "../../runtime/agent-access-runtime.js"
import { compareRunForMcp } from "../workflows/compare-run.js"
import { findRunsForMcp } from "../workflows/find-runs.js"
import { getRunForMcp } from "../workflows/get-run.js"
import { getWorkflowInsightsForMcp } from "../workflows/get-workflow-insights.js"
import { listWorkflowsForMcp } from "../workflows/list-workflows.js"
import { McpWorkflowTools } from "../workflows/workflow-tools.js"
import { mcpToolError, type McpToolFailure } from "../../tools/response.js"
import {
  connectionInputJsonSchema,
  compareRunInputJsonSchema,
  findRunsInputJsonSchema,
  getRunInputJsonSchema,
  listWorkflowsInputJsonSchema,
  workflowInsightsInputJsonSchema,
} from "../../tools/tool-input-json-schema.js"
import { runMcpResourceRead, runMcpTool } from "../../runtime/tool-runtime.js"
import { readPagedTool } from "../../tools/paged-read.js"
import { resolveMcpConnection } from "./resolve-connection.js"

const toolResult = <A, E>(exit: Exit.Exit<A, E>) =>
  Exit.match(exit, {
    onSuccess: (value) => value,
    onFailure: () => mcpToolError("The workflow read could not be completed."),
  })

const runWorkflowTool = async <A extends Record<string, unknown>>(
  identity: FlowmarkMcpAuthInfo,
  input: unknown,
  use: (tools: {
    readonly listWorkflows: typeof listWorkflowsForMcp
    readonly findRuns: typeof findRunsForMcp
    readonly getRun: typeof getRunForMcp
    readonly compareRun: typeof compareRunForMcp
    readonly getWorkflowInsights: typeof getWorkflowInsightsForMcp
  }) => Effect.Effect<
    A,
    McpToolFailure,
    GetProjectWorkflowData | AuthorizeAgentRead
  >,
  signal?: AbortSignal,
) =>
  toolResult(
    await runMcpTool(
      identity,
      input,
      true,
      McpWorkflowTools.use(use).pipe(Effect.provide(McpWorkflowTools.layer)),
      signal,
    ),
  )

const registerConnectionTool = (
  server: McpServer,
  identity: FlowmarkMcpAuthInfo,
) => {
  server.registerTool(
    "get_connection",
    {
      title: "Get connection",
      description:
        "Return the current OAuth grant, granted project and repository installation choices, and the enabled evidence contracts. A single granted project supplies its id. Later evidence reads require an explicit project id.",
      inputSchema: fromJsonSchema(connectionInputJsonSchema),
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (_input, extra) =>
      toolResult(
        await runMcpTool(
          identity,
          {},
          false,
          resolveMcpConnection(identity),
          extra.mcpReq.signal,
        ),
      ),
  )
}

const registerListWorkflowsTool = (
  server: McpServer,
  identity: FlowmarkMcpAuthInfo,
) => {
  server.registerTool(
    "list_workflows",
    {
      title: "List workflows",
      description:
        "List workflow names in an authorized project. Optionally pass workflow (and revision) to load bounded declaration, search-field and lookup meaning without any write access.",
      inputSchema: fromJsonSchema(listWorkflowsInputJsonSchema),
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (input: unknown, extra) =>
      runWorkflowTool(
        identity,
        input,
        (tools) =>
          readPagedTool(input, (page) => tools.listWorkflows(identity, page)),
        extra.mcpReq.signal,
      ),
  )
}

const registerFindRunsTool = (
  server: McpServer,
  identity: FlowmarkMcpAuthInfo,
) => {
  server.registerTool(
    "find_runs",
    {
      title: "Find runs",
      description:
        "Find runs in an authorized project using an explicit UTC startedAfter/startedBefore window (max 31 days). Filter by workflow, status or an application-supplied externalId. Use a returned runs[].id with get_run; continue the same search with its next cursor.",
      inputSchema: fromJsonSchema(findRunsInputJsonSchema),
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (input: unknown, extra) =>
      runWorkflowTool(
        identity,
        input,
        (tools) =>
          readPagedTool(input, (page) => tools.findRuns(identity, page)),
        extra.mcpReq.signal,
      ),
  )
}

const registerGetRunTool = (
  server: McpServer,
  identity: FlowmarkMcpAuthInfo,
  uiSupported: boolean,
) => {
  return registerRunEvidenceTool(
    server,
    {
      title: "Get run",
      description:
        "Read one authorized run by its Flowmark run ID as a compact summary plus one bounded page. Choose events (default), related, expectations, or operations for the question. Use nextCursor only if more evidence is needed. Recorded completion and application-reported results are separate.",
      inputSchema: fromJsonSchema(getRunInputJsonSchema),
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (input: unknown, extra) =>
      runWorkflowTool(
        identity,
        input,
        (tools) => readPagedTool(input, (page) => tools.getRun(identity, page)),
        extra.mcpReq.signal,
      ),
    uiSupported,
  )
}

const registerCompareRunTool = (
  server: McpServer,
  identity: FlowmarkMcpAuthInfo,
) => {
  server.registerTool(
    "compare_run",
    {
      title: "Compare run",
      description:
        "Compare one authorized run with the existing peer population. Optional peers uses the same selection as Studio (days 1–90, environment, release, one dimension). Durations are recorded durations, not wall time.",
      inputSchema: fromJsonSchema(compareRunInputJsonSchema),
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (input: unknown, extra) =>
      runWorkflowTool(
        identity,
        input,
        (tools) => tools.compareRun(identity, input),
        extra.mcpReq.signal,
      ),
  )
}

const registerWorkflowInsightsTool = (
  server: McpServer,
  identity: FlowmarkMcpAuthInfo,
) => {
  server.registerTool(
    "get_workflow_insights",
    {
      title: "Get workflow insights",
      description:
        "Read one insight mode for an authorized project. mode technical uses the existing period report. mode business uses the existing declared-result insights. Windows are canonical UTC and at most 31 days. Environment and other run filters are rejected rather than dropped. Counts and coverage come from those aggregates; this tool does not infer causes or fill missing history.",
      inputSchema: fromJsonSchema(workflowInsightsInputJsonSchema),
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (input: unknown, extra) =>
      runWorkflowTool(
        identity,
        input,
        (tools) => tools.getWorkflowInsights(identity, input),
        extra.mcpReq.signal,
      ),
  )
}

const registerExecutionReadTools = (
  server: McpServer,
  identity: FlowmarkMcpAuthInfo,
) => {
  server.registerTool(
    "find_executions",
    {
      title: "Find executions",
      description:
        "Version 1 diagnostic read. Find application executions in a bounded project window by workflow, scoped reference digest, artifact, or behavior. Use the returned run ID with explain_execution.",
      inputSchema: fromJsonSchema(
        toJsonSchemaDocument(FindExecutionsSchema).schema as Parameters<
          typeof fromJsonSchema
        >[0],
      ),
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (input, extra) =>
      toolResult(
        await runMcpTool(
          identity,
          input,
          true,
          readPagedTool(input, (page) => findExecutionsForMcp(identity, page)),
          extra.mcpReq.signal,
        ),
      ),
  )
  server.registerTool(
    "explain_execution",
    {
      title: "Explain execution",
      description:
        "Version 1 diagnostic read. Inspect one execution and one bounded section: observations, events, related, expectations, or operations. Observations include receipt classes and reviewed lessons. Forward the revision, change inputs, and question from context_for_change to preserve that interpretation.",
      inputSchema: fromJsonSchema(
        toJsonSchemaDocument(ExplainExecutionSchema).schema as Parameters<
          typeof fromJsonSchema
        >[0],
      ),
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (input, extra) =>
      toolResult(
        await runMcpTool(
          identity,
          input,
          true,
          readPagedTool(input, (page) =>
            explainExecutionForMcp(identity, page),
          ),
          extra.mcpReq.signal,
        ),
      ),
  )
}

export const registerFlowmarkTools = (
  server: McpServer,
  identity: FlowmarkMcpAuthInfo,
  uiSupported = false,
) => {
  server.registerTool(
    "context_for_change",
    {
      title: "Context for change",
      description:
        "Version 1 diagnostic read. Retrieve bounded production examples from a ticket, plan, diff, file or symbol in an authorized repository and project. Explicit source matches can also return reviewed artifact lessons separately from observations. Optionally supply decision to receive one supported alternative or investigation lead with applicability, source and uncertainty. Omit decision for the ordinary version 1 response. Unknown versions fail. Resolve missing project access through get_connection. Optionally supply a versioned runtime question to return supporting and contrary cases for a supported distinction with gap diagnosis and citations. Results label revision differences and uncertainty. Share the citation URL in a pull request to let authorized reviewers reopen the exact sample.",
      inputSchema: fromJsonSchema(
        toJsonSchemaDocument(ContextForChangeSchema).schema as Parameters<
          typeof fromJsonSchema
        >[0],
      ),
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (input, extra) =>
      toolResult(
        await runMcpTool(
          identity,
          input,
          true,
          contextForChangeForMcp(identity, input),
          extra.mcpReq.signal,
        ),
      ),
  )
  server.registerTool(
    "evaluate_release",
    {
      title: "Evaluate release",
      description:
        "Version 2 diagnostic read. Reopen a sealed citation under the current grant and read stored cases for selected deployment receipts. Returns artifact-scoped supporting and contrary cases. A rate requires an independent compatible population, which this read cannot establish.",
      inputSchema: fromJsonSchema(
        toJsonSchemaDocument(EvaluateReleaseSchema).schema as Parameters<
          typeof fromJsonSchema
        >[0],
      ),
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (input, extra) =>
      toolResult(
        await runMcpTool(
          identity,
          input,
          true,
          evaluateReleaseForMcp(identity, input),
          extra.mcpReq.signal,
        ),
      ),
  )
  server.registerTool(
    "maintain_questions",
    {
      title: "Maintain questions",
      description:
        "Version 2. Read an authorized installation and stored manifests for a question. Optional fixture run and traffic selections derive readiness and answerability from stored observations. A semantic split identifies the next question revision. A repair is a proposal with a stable identity.",
      inputSchema: fromJsonSchema(
        toJsonSchemaDocument(MaintainQuestionSchema).schema as Parameters<
          typeof fromJsonSchema
        >[0],
      ),
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (input, extra) =>
      toolResult(
        await runMcpTool(
          identity,
          input,
          true,
          maintainQuestionForMcp(identity, input),
          extra.mcpReq.signal,
        ),
      ),
  )
  server.registerTool(
    "assess_coverage",
    {
      title: "Assess coverage",
      description:
        "Version 2 diagnostic read. Joins an independently described population to stored scoped observations only. Caller delivery, discovery and readiness claims are rejected. Missing persisted discovery or fixture checks remain unknown. The returned Studio handoff seals scope and time only; it is computed, not saved, and contains no population handles. Duplicate logical cases count once. Missing counters, immature traffic, truncation, loss, expiry or unsupported joins limit rates. Production traffic is not a merge gate.",
      inputSchema: fromJsonSchema(
        toJsonSchemaDocument(AssessCoverageSchema).schema as Parameters<
          typeof fromJsonSchema
        >[0],
      ),
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (input, extra) =>
      toolResult(
        await runMcpTool(
          identity,
          input,
          true,
          assessCoverageForMcp(identity, input),
          extra.mcpReq.signal,
        ),
      ),
  )
  server.registerTool(
    "propose_lesson",
    {
      title: "Propose runtime lesson",
      description:
        "Version 1 diagnostic read. Verify a stored question case or fixture and return an evidence-backed repository lesson file for human review.",
      inputSchema: fromJsonSchema(
        toJsonSchemaDocument(ProposeLessonSchema).schema as Parameters<
          typeof fromJsonSchema
        >[0],
      ),
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (input, extra) =>
      toolResult(
        await runMcpTool(
          identity,
          input,
          true,
          proposeLessonForMcp(identity, input),
          extra.mcpReq.signal,
        ),
      ),
  )
  server.registerTool(
    "propose_observation_repair",
    {
      title: "Propose observation repair",
      description: proposeObservationRepairDescription,
      inputSchema: fromJsonSchema(
        toJsonSchemaDocument(ProposeObservationRepairSchema)
          .schema as Parameters<typeof fromJsonSchema>[0],
      ),
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (input, extra) =>
      toolResult(
        await runMcpTool(
          identity,
          input,
          true,
          proposeObservationRepairForMcp(identity, input),
          extra.mcpReq.signal,
        ),
      ),
  )
  server.registerTool(
    "discover_boundaries",
    {
      title: "Discover evidence boundaries",
      description:
        "Version 1 diagnostic read. Reconcile up to 24 source registrations with deployment receipts and an independent deployment inventory. Returns matched, source-only, deployed-only, unsupported and policy-excluded boundaries. Does not read executions or invent observed cases.",
      inputSchema: fromJsonSchema(
        toJsonSchemaDocument(DiscoverBoundariesSchema).schema as Parameters<
          typeof fromJsonSchema
        >[0],
      ),
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (input, extra) =>
      toolResult(
        await runMcpTool(
          identity,
          input,
          true,
          discoverBoundariesForMcp(identity, input),
          extra.mcpReq.signal,
        ),
      ),
  )
  server.registerTool(
    "compare_behavior",
    {
      title: "Compare behavior",
      description:
        "Version 1 diagnostic read. Compare retained executions across two deployment windows of the same behavior. Returns exact recorded counts, matching execution examples, and evidence limitations.",
      inputSchema: fromJsonSchema(
        toJsonSchemaDocument(CompareBehaviorSchema).schema as Parameters<
          typeof fromJsonSchema
        >[0],
      ),
      annotations: { readOnlyHint: true, destructiveHint: false },
    },
    async (input, extra) =>
      toolResult(
        await runMcpTool(
          identity,
          input,
          true,
          compareBehaviorForMcp(identity, input),
          extra.mcpReq.signal,
        ),
      ),
  )
  registerConnectionTool(server, identity)
  registerListWorkflowsTool(server, identity)
  registerFindRunsTool(server, identity)
  registerExecutionReadTools(server, identity)
  registerGetRunTool(server, identity, uiSupported)
  registerEvidenceResource(server, async (signal) => {
    const admitted = await runMcpResourceRead(identity, signal)
    Exit.match(admitted, {
      onSuccess: () => undefined,
      onFailure: () => {
        throw new Error("Evidence resource access denied or unavailable.")
      },
    })
  })
  registerCompareRunTool(server, identity)
  registerWorkflowInsightsTool(server, identity)
}

export const createFlowmarkMcpSdkHandler = (
  runtime: ResolvedAgentAccessRuntime,
) => {
  const handlers = new Map<boolean, ReturnType<typeof createMcpHandler>>()
  return (uiSupported = false) => {
    const cached = handlers.get(uiSupported)
    if (cached) {
      return cached
    }
    const handler = createMcpHandler(async (ctx) => {
      const identity = ctx.authInfo?.extra as FlowmarkMcpAuthInfo | undefined
      if (!identity) {
        throw new Error("Agent access context is missing.")
      }
      const server = new McpServer(
        { name: "flowmark", version: "0.1.0" },
        { capabilities: { tools: {}, resources: {} } },
      )
      registerFlowmarkTools(server, identity, uiSupported)
      return server
    })
    handlers.set(uiSupported, handler)
    void runtime
    return handler
  }
}
