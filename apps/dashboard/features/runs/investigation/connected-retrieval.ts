import { runSelectionToolInput } from "@flowmarkdev/core"
import { Result } from "effect"
import { handoffRunSelection } from "./investigation-selection"

export type RetrievalCall = {
  readonly tool: "get_run" | "find_runs" | "get_workflow_insights"
  readonly input: Readonly<Record<string, unknown>>
}

/** Copied figures and a later tool read are different observations. */
export const separateObservationNotice =
  "Separate observations: figures in this text are the Studio read at copy time. A later Studio or tool read can see different evidence. Do not treat them as one frozen snapshot." as const

/** A copied call is not a grant. An empty list means do not invent a wider query. */
export const connectedRunCalls = (
  projectId: string,
  runId: string,
  rawSelection: string | null = null,
): readonly RetrievalCall[] =>
  Result.match(handoffRunSelection(projectId, runId, rawSelection), {
    onFailure: () => [],
    onSuccess: (selection) =>
      Result.match(runSelectionToolInput(selection), {
        onFailure: () => [],
        onSuccess: (input) => [{ tool: "get_run", input }],
      }),
  })

export const retrievalInstructionLines = (
  calls: readonly RetrievalCall[],
): readonly string[] =>
  calls.length === 0
    ? [
        "Supported tool query: none. This selection stays explicit. Do not replace it with a broader project, window, revision, or filter.",
        "",
      ]
    : [
        "Supported tool queries (same project, window, revision, and filters as this Studio selection; copying does not authorize the agent):",
        ...calls.flatMap((call) => [
          `Tool: ${call.tool}`,
          JSON.stringify(call.input),
          "",
        ]),
      ]
