import { Data, Match, Result, Schema } from "effect"

export const AGENT_ENTRY_START = "<!-- flowmark:agent-entry -->"
export const AGENT_ENTRY_END = "<!-- /flowmark:agent-entry -->"
export const CURSOR_AGENT_ENTRY_PATH =
  ".cursor/rules/flowmark-runtime-memory.mdc"
export const REPOSITORY_INSTRUCTION_PATH = "AGENTS.md"

export const AgentEntryHostSchema = Schema.Literals(["cursor", "other"])
export type AgentEntryHost = typeof AgentEntryHostSchema.Type

export const AgentEntrySessionSchema = Schema.Literals(["planning", "review"])
export type AgentEntrySession = typeof AgentEntrySessionSchema.Type

export const AgentEntryChangeSchema = Schema.Literals([
  "consequential",
  "docs-only",
])
export type AgentEntryChange = typeof AgentEntryChangeSchema.Type

export const AgentEntryGrantSchema = Schema.Literals([
  "authorized",
  "revoked",
  "read-failed",
])
export type AgentEntryGrant = typeof AgentEntryGrantSchema.Type

export const AgentEntryTriggerSchema = Schema.Literals([
  "cursor-rule",
  "unsupported-host",
])
export type AgentEntryTrigger = typeof AgentEntryTriggerSchema.Type

export const AgentEntryStateSchema = Schema.Literals([
  "checked",
  "deliberately-skipped",
  "denied",
  "unavailable",
])
export type AgentEntryState = typeof AgentEntryStateSchema.Type

export const AgentEntryCapabilitiesSchema = Schema.Struct({
  question: Schema.Boolean,
  repair: Schema.Boolean,
})
export type AgentEntryCapabilities = typeof AgentEntryCapabilitiesSchema.Type

const CitationUrl = Schema.String.check(
  Schema.isMinLength(8),
  Schema.isMaxLength(256),
  Schema.makeFilter((value) => {
    try {
      const parsed = new URL(value)
      return (
        parsed.protocol === "https:" && !parsed.username && !parsed.password
      )
    } catch {
      return false
    }
  }),
)

export const AgentEntryDecisionSchema = Schema.Struct({
  session: AgentEntrySessionSchema,
  trigger: AgentEntryTriggerSchema,
  state: AgentEntryStateSchema,
  reason: Schema.String.check(Schema.isMaxLength(400)),
  tools: Schema.Array(
    Schema.Literals(["context_for_change", "explain_execution"]),
  ).check(Schema.isMaxLength(2)),
  claim: Schema.Literals(["none", "citation-only"]),
  citationUrl: Schema.NullOr(CitationUrl),
})
export type AgentEntryDecision = typeof AgentEntryDecisionSchema.Type

export interface AgentEntryScope {
  readonly projectId: string
  readonly repository: string
  readonly service: string
  readonly environment: string
  readonly mcpOrigin: string
  readonly capabilities: AgentEntryCapabilities
}

export interface AgentEntryInput {
  readonly host: AgentEntryHost
  readonly session: AgentEntrySession
  readonly change: AgentEntryChange
  readonly grant: AgentEntryGrant
  readonly citationUrl?: string | null
}

const sessionLead = (session: AgentEntrySession) =>
  Match.value(session).pipe(
    Match.when("planning", () => "Planning started from the ticket."),
    Match.when("review", () => "Review started from the diff."),
    Match.exhaustive,
  )

const triggerFor = (host: AgentEntryHost): AgentEntryTrigger =>
  Match.value(host).pipe(
    Match.when("cursor", () => "cursor-rule" as const),
    Match.when("other", () => "unsupported-host" as const),
    Match.exhaustive,
  )

const acceptedCitation = (value: string | null | undefined) =>
  Result.getOrElse(
    Schema.decodeUnknownResult(CitationUrl)(value ?? ""),
    () => null,
  )

const decision = (
  input: AgentEntryInput,
  state: AgentEntryState,
  reason: string,
  claim: AgentEntryDecision["claim"],
  citationUrl: string | null,
  tools: AgentEntryDecision["tools"],
): AgentEntryDecision => ({
  session: input.session,
  trigger: triggerFor(input.host),
  state,
  reason,
  tools,
  claim,
  citationUrl,
})

/**
 * Classify one planning or review session. Unsupported hosts, docs-only
 * changes, revoked grants and failed reads never carry a production fact.
 */
export function decideAgentEntry(input: AgentEntryInput): AgentEntryDecision {
  const started = sessionLead(input.session)
  if (input.host === "other") {
    return decision(
      input,
      "unavailable",
      `${started} This host has a repository instruction only, so no production fact is available.`,
      "none",
      null,
      [],
    )
  }
  if (input.change === "docs-only") {
    return decision(
      input,
      "deliberately-skipped",
      `${started} Docs-only change skipped. No production fact applies.`,
      "none",
      null,
      [],
    )
  }
  if (input.grant === "revoked") {
    return decision(
      input,
      "denied",
      `${started} The read grant is revoked. No production fact is available.`,
      "none",
      null,
      [],
    )
  }
  if (input.grant === "read-failed") {
    return decision(
      input,
      "unavailable",
      `${started} The authorized read failed. No production fact is available.`,
      "none",
      null,
      [],
    )
  }
  const citationUrl = acceptedCitation(input.citationUrl)
  return decision(
    input,
    "checked",
    `${started} Consulted context_for_change and can expand a cited case with explain_execution.`,
    citationUrl ? "citation-only" : "none",
    citationUrl,
    ["context_for_change", "explain_execution"],
  )
}

const capabilityLines = (capabilities: AgentEntryCapabilities) =>
  [
    capabilities.question
      ? "- Question checks are available. A repository fixture checks readiness for its test build. Use authorized stored observations to establish observed answerability."
      : "- Question checks are not advertised for this installation.",
    capabilities.repair
      ? "- Repair proposals are available. Call `propose_observation_repair` with the reviewed question and its scope. Flowmark derives the gap from stored evidence. Apply an eligible proposal as a repository edit in the feature PR."
      : "- Repair proposals are not available yet. Do not invent an instrumentation repair.",
    "- Boundary discovery is available through `discover_boundaries`. It reconciles source registrations with the deployment inventory and does not read a telemetry feed.",
  ].join("\n")

export function renderAgentEntryInstruction(scope: AgentEntryScope): string {
  return [
    "# Flowmark runtime evidence",
    "",
    `Installation scope: project \`${scope.projectId}\`, repository \`${scope.repository}\`, service \`${scope.service}\`, environment \`${scope.environment}\`.`,
    `MCP reads: \`${scope.mcpOrigin}\`.`,
    "",
    "Cursor loads `.cursor/rules/flowmark-runtime-memory.mdc` automatically. That rule is the exercised trigger. Other hosts keep this repository instruction and must treat invocation as unavailable.",
    "",
    "Start from the ticket, diff, file or symbol. Confirm which project the grant covers with `get_connection` when the scope is unknown. If it lists multiple projects, select the intended authorized project explicitly. When runtime evidence could change the decision, call `context_for_change` with the connected project, repository and a bounded UTC window. Expand a case with `explain_execution` using the returned run ID and the same revision context, change inputs and question.",
    "",
    "For planning or review, identify the consequential alternatives from the ticket or diff and inspect reviewed checkout experience declarations. A formatting-only change exits quietly. Match exact decision cues and affected behavior with rankDecisionMatches; then check applicability. Retrieve candidates without requiring a supplied experience ID, predicate or expected answer.",
    "",
    "Read get_connection toolContracts.versioned.context_for_change before remote recall. When optional-decision-field is advertised, include decision with only bounded decision IDs and alternative cues, plus the selected installation binding, service and environment when known. Omit decision for an older contract. Never send private incident prose, transcripts, credentials or raw cases. A declaration JSON may be sent only after repository review confirms it is safe for that audience; its exact digest must match an accepted manifest.",
    "",
    "A denied remote read, missing SDK or unsupported automatic trigger still permits manual repository reasoning under existing repository access. Label it repository evidence. Keep remote failure explicit and make no runtime claim. A candidate is a lead until applicability and support justify the alternative. Publish one short explanation only when recall changes the patch, test or investigation, including the discriminating check.",
    "",
    "Preserve the reported-current, historical, diff-affected and mapping-uncertain revision classes. Reported-current names the latest accepted receipt for the scope. It does not establish a serving interval. Mapping-uncertain cases cannot establish current behavior. Treat a reviewed lesson as a constraint only when the read says it applies. Proposed or stale lessons supply no production fact.",
    "",
    "Pair the decision and the intended guarantee with the ordinary regression test, the citation, one contrary case and any missing evidence. Leave protected payloads and identifiers out of the pull request. Reopen a citation under the reviewer's own grant. An expired or denied citation states that limitation and carries no case. Label every synthetic execution as synthetic. Test expectations come from the application intent. An observed bug can justify a test that asserts the opposite behavior.",
    "",
    "After release, call version 2 of `evaluate_release` with the reviewed question, intended guarantee, regression test path, sealed citation handle, deployment receipts and selected run-start windows. Flowmark reopens the citation under the current grant and reads cases from the emitting artifacts. Leave business labels and citation status out of the request. A contrary case can challenge the guarantee. The read supplies examples without a population rate or a causal verdict.",
    "",
    "Record the state of the evidence read.",
    "",
    "- `checked` — the tool call ran under the current grant.",
    "- `deliberately-skipped` — a docs-only change, or evidence cannot change the patch.",
    "- `denied` — the grant is revoked or missing.",
    "- `unavailable` — the host cannot run the trigger, or the read failed.",
    "",
    "A docs-only change, a skipped or failed read, a denied grant or an unavailable host supplies no production fact.",
    "",
    capabilityLines(scope.capabilities),
    "",
    "Never read, print or commit `FLOWMARK_API_KEY`, `FLOWMARK_REFERENCE_KEY` or `FLOWMARK_DEPLOYMENT_TOKEN`.",
  ].join("\n")
}

export function renderCursorAgentEntryRule(scope: AgentEntryScope): string {
  return [
    "---",
    "description: Consult Flowmark runtime evidence during planning and review",
    "alwaysApply: true",
    "---",
    "",
    renderAgentEntryInstruction(scope),
    "",
  ].join("\n")
}

export class InvalidAgentEntryMarkers extends Data.TaggedError(
  "InvalidAgentEntryMarkers",
)<{
  readonly message: string
}> {}

export function mergeAgentEntryInstructionResult(
  existing: string,
  instruction: string,
): Result.Result<string, InvalidAgentEntryMarkers> {
  const start = existing.indexOf(AGENT_ENTRY_START)
  const end = existing.indexOf(AGENT_ENTRY_END)
  const starts = existing.split(AGENT_ENTRY_START).length - 1
  const ends = existing.split(AGENT_ENTRY_END).length - 1
  if (
    !(
      (starts === 0 && ends === 0) ||
      (starts === 1 && ends === 1 && end > start)
    ) ||
    instruction.includes(AGENT_ENTRY_START) ||
    instruction.includes(AGENT_ENTRY_END)
  ) {
    return Result.fail(
      new InvalidAgentEntryMarkers({
        message:
          "Flowmark instruction markers are ambiguous; preserve the file for review.",
      }),
    )
  }
  const wrapped = `${AGENT_ENTRY_START}\n${instruction.trim()}\n${AGENT_ENTRY_END}`
  if (start >= 0) {
    return Result.succeed(
      `${existing.slice(0, start)}${wrapped}${existing.slice(end + AGENT_ENTRY_END.length)}`,
    )
  }
  if (existing.length === 0) {
    return Result.succeed(`${wrapped}\n`)
  }
  const separator = Match.value(existing).pipe(
    Match.when(
      (text) => text.endsWith("\n\n"),
      () => "",
    ),
    Match.when(
      (text) => text.endsWith("\n"),
      () => "\n",
    ),
    Match.orElse(() => "\n\n"),
  )
  return Result.succeed(`${existing}${separator}${wrapped}\n`)
}

/** Ordinary string boundary retained for existing callers; invalid markers fail explicitly. */
export function mergeAgentEntryInstruction(
  existing: string,
  instruction: string,
): string {
  return Result.getOrThrow(
    mergeAgentEntryInstructionResult(existing, instruction),
  )
}

export function renderDecisionSummary(decision: AgentEntryDecision): string {
  const citation =
    decision.claim === "citation-only" && decision.citationUrl
      ? `Citation: ${decision.citationUrl}`
      : "Citation: none"
  return [
    "<!-- flowmark:decision -->",
    `Session: ${decision.session}`,
    `Trigger: ${decision.trigger}`,
    `State: ${decision.state}`,
    `Claim: ${decision.claim}`,
    decision.reason,
    citation,
    "<!-- /flowmark:decision -->",
  ].join("\n")
}
