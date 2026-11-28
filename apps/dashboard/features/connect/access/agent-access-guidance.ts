import { Match } from "effect"
import type { RemoteAgentAccessDeployment } from "./agent-access-capability"

type AgentAccessKind = RemoteAgentAccessDeployment["kind"]
export type AgentClientId = "cursor"
export type AgentClientGuide = {
  readonly id: AgentClientId
  readonly label: string
  readonly summary: string
  readonly steps: readonly string[]
  readonly pasteHint: string
}
export const agentClientOrder: readonly AgentClientId[] = ["cursor"]
export type AgentExampleQuestion = {
  readonly id: string
  readonly label: string
  readonly prompt: string
}

export function agentClientGuides(
  mcpUrl?: string,
): readonly AgentClientGuide[] {
  return [
    {
      id: "cursor",
      label: "Cursor",
      summary: mcpUrl
        ? "Connect Cursor to read your Flowmark evidence alongside your application code."
        : "The MCP endpoint could not be confirmed. Retry, or continue with manual SDK setup.",
      steps: mcpUrl
        ? [
            "Merge the configuration into .cursor/mcp.json in your repository. Create the file if needed.",
            "In Cursor Settings → Tools & MCP, enable flowmark and choose Connect or Sign in.",
            "Sign in to Flowmark in the browser, select this project and allow read access. Return to Cursor.",
          ]
        : [
            "Reload this page to check the endpoint again.",
            "You can install the SDK manually and inspect evidence in Studio while the connection is unavailable.",
          ],
      pasteHint:
        "Flowmark does not write your Cursor configuration. Keep write keys out of this file.",
    },
  ]
}

export function cursorConnectionPrompt(
  project: { readonly id: string; readonly name: string } | null,
): string {
  return [
    "Use Flowmark MCP to call get_connection.",
    project
      ? `Confirm access to project ${JSON.stringify(project.name)} (project ID: ${project.id}), and report the installation scope when available.`
      : "Ask me which authorized project to use, and confirm its scope.",
    "Report whether the connection succeeded and whether the project is authorized. If access is denied, ask me to reconnect and approve this project. Start with my next code change and use context_for_change to retrieve relevant evidence.",
  ].join("\n")
}

const projectLabel = (projectName: string | null) =>
  projectName ?? "this project"

const manualExampleQuestions = (
  project: string,
  availability: string,
): readonly AgentExampleQuestion[] => [
  {
    id: "explain-run",
    label: "Check a planned change",
    prompt: `Remote MCP ${availability}. For ${project}, I will paste a proposed change and an Evidence summary. Identify which recorded behavior the change must preserve and state what remains unknown.`,
  },
  {
    id: "failure-code",
    label: "Use a contrary case",
    prompt: `Remote MCP ${availability}. For ${project}, use the cited case and diff I supply to suggest a regression test for the intended guarantee.`,
  },
  {
    id: "workflow-change",
    label: "Find an evidence gap",
    prompt: `Remote MCP ${availability}. For ${project}, use the Coverage exception I provide to identify the observation or link needed for this decision.`,
  },
]

export function agentExampleQuestions(
  projectName: string | null,
  kind: AgentAccessKind,
): readonly AgentExampleQuestion[] {
  const project = projectLabel(projectName)
  return Match.value(kind).pipe(
    Match.when("enabled", (): readonly AgentExampleQuestion[] => [
      {
        id: "explain-run",
        label: "Check a planned change",
        prompt: `For ${project}, use get_connection to confirm the project. Use context_for_change with my repository, change and an explicit UTC window. Explain which recorded behavior should influence the patch and what remains unknown.`,
      },
      {
        id: "failure-code",
        label: "Write a regression test",
        prompt: `For ${project}, use context_for_change to find a relevant contrary case for my diff. Use explain_execution for the returned execution if needed. Propose a test for the intended guarantee and cite the evidence.`,
      },
      {
        id: "workflow-change",
        label: "Find an evidence gap",
        prompt: `For ${project}, use context_for_change to explain what is missing for the proposed decision. Point me to Evidence or Coverage for the relevant case or exception.`,
      },
    ]),
    Match.when("unavailable", () =>
      manualExampleQuestions(
        project,
        "could not be confirmed for this deployment",
      ),
    ),
    Match.exhaustive,
  )
}

const manualHandoff = (
  project: string,
  studioOrigin: string,
  availability: string,
) =>
  [
    "Flowmark manual evidence handoff",
    `Project: ${project}`,
    `Studio: ${studioOrigin}`,
    `Remote MCP ${availability}. Do not call Flowmark tools or guess an endpoint.`,
    "Steps:",
    `1. Open ${studioOrigin}/ while signed in, or open ${studioOrigin}/runs.`,
    "2. Open one run, then Handoff, and copy the investigation summary.",
    "3. Paste the summary here and ask a focused question.",
    "Application-reported evidence only. Business correctness is not verified by Flowmark.",
  ].join("\n")

export function manualEvidenceHandoffIntro(
  projectName: string | null,
  studioOrigin: string,
  kind: AgentAccessKind,
): string {
  const project = projectName ?? "the selected project"
  return Match.value(kind).pipe(
    Match.when("enabled", () =>
      [
        "Flowmark MCP investigation",
        `Project: ${project}`,
        `Studio: ${studioOrigin}/`,
        "Remote MCP read tools are available on this deployment. Copying this text does not grant access.",
        "Steps:",
        "1. Register the MCP endpoint shown in Studio. Use OAuth and approve only the projects you select.",
        "2. Confirm the authorized project and tools with get_connection.",
        "3. Use context_for_change with the repository, the planned change and a UTC window of up to 31 days. Open a supporting execution with explain_execution.",
        "4. Open the citation in Evidence and check unresolved questions in Coverage.",
        "Do not paste an ingestion key, browser key, or dashboard cookie. Business correctness is not verified by Flowmark.",
      ].join("\n"),
    ),
    Match.when("unavailable", () =>
      manualHandoff(
        project,
        studioOrigin,
        "could not be confirmed for this deployment",
      ),
    ),
    Match.exhaustive,
  )
}

export function agentAccessIntroCopy(kind: AgentAccessKind): {
  readonly title: string
  readonly body: string
  readonly separation: string
} {
  const title = "Read evidence with Cursor"
  return Match.value(kind).pipe(
    Match.when("enabled", () => ({
      title,
      body: "MCP lets Cursor read process evidence alongside your code. Sign in and choose which projects it can read.",
      separation:
        "Cursor edits your code using its own coding tools. The Flowmark SDK sends evidence; MCP reads it.",
    })),
    Match.when("unavailable", () => ({
      title,
      body: "The MCP endpoint could not be confirmed for this environment. Retry the check. Your application can still report evidence through the SDK.",
      separation:
        "Your application can still report evidence through the SDK. Use the endpoint shown here when the connection is available.",
    })),
    Match.exhaustive,
  )
}

export function connectPageDescription(): string {
  return "Give Cursor read access to the evidence relevant to your next code change."
}

export function agentHandoffPresentation(kind: AgentAccessKind): {
  readonly title: string
  readonly description: string
  readonly questions: string
  readonly clients: string
} {
  return Match.value(kind).pipe(
    Match.when("enabled", () => ({
      title: "MCP investigation",
      description:
        "Use the read-only tools on an authorized connection. Copying this checklist does not grant access or start an agent.",
      questions:
        "Starter prompts for an authorized MCP connection. They name the existing read-only tools. Copying a prompt does not grant access.",
      clients:
        "Use the endpoint for this environment. Copying it does not write your client configuration or grant access.",
    })),
    Match.when("unavailable", () => ({
      title: "Manual evidence handoff",
      description:
        "Remote MCP could not be confirmed for this deployment. Open Studio, copy a factual summary, and paste it into your agent.",
      questions:
        "Starter prompts for manual paste. Remote MCP could not be confirmed for this deployment.",
      clients:
        "Remote MCP could not be confirmed for this deployment. Copy guidance into the surface you already use; nothing here registers OAuth or stores a connection.",
    })),
    Match.exhaustive,
  )
}
