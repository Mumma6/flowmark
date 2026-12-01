import { Option, Schema } from "effect"

const RunId = Schema.String.check(Schema.isUUID())
const CitationHandle = Schema.String.check(
  Schema.isPattern(/^v1\.[A-Za-z0-9_-]+$/),
  Schema.isMaxLength(8192),
)

export type RetiredStudioParams = Readonly<
  Record<string, string | string[] | undefined>
>

export function retiredStudioDestination(
  params: RetiredStudioParams,
  workflow?: string,
) {
  const citation = Schema.decodeUnknownOption(CitationHandle)(params.citation)
  if (Option.isSome(citation)) {
    return `/runs/citation#${citation.value}`
  }
  const run = Schema.decodeUnknownOption(RunId)(params.runId)
  if (Option.isSome(run)) {
    return `/runs/${run.value}`
  }
  if (!workflow) {
    return "/coverage"
  }
  const next = new URLSearchParams({ workflow: workflow.slice(0, 200) })
  if (typeof params.search === "string") {
    next.set("search", params.search.slice(0, 200))
  }
  return `/runs?${next}`
}

/** Retired object selectors never resolve or disclose stored evidence. */
export const hasRetiredEvidenceSelection = (params: RetiredStudioParams) =>
  retiredStudioDestination(params) === "/coverage" &&
  (params.shared !== undefined ||
    params.capture !== undefined ||
    params.saved !== undefined)
