import { Schema } from "effect"

const QuestionId = Schema.String.check(
  Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}$/),
)
const PullRequestUrl = Schema.String.check(
  Schema.isPattern(
    /^https:\/\/github\.com\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+\/pull\/[1-9][0-9]{0,8}$/,
  ),
)

export function coverageQuestion(params: {
  readonly question?: string | readonly string[]
}) {
  return Schema.is(QuestionId)(params.question) ? params.question : undefined
}

export function coverageHandoffHandle(hash: string) {
  const value = hash.startsWith("#") ? hash.slice(1) : hash
  return value.length <= 2048 && /^v1\.[A-Za-z0-9_-]+$/.test(value)
    ? value
    : undefined
}

export function storedPullRequest(installation: {
  readonly status: string
  readonly repository: string
  readonly bootstrapPr: { readonly url: string; readonly number: number } | null
}) {
  const url = installation.bootstrapPr?.url
  return installation.status !== "revoked" &&
    Schema.is(PullRequestUrl)(url) &&
    url.toLowerCase() ===
      `https://github.com/${installation.repository.toLowerCase()}/pull/${installation.bootstrapPr?.number}`
    ? url
    : null
}
