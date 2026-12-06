import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { URL } from "node:url"

const dist = new URL("../dist/", import.meta.url)

// Check the published projection across the two pinned versions of Effect.
const schema = await readFile(
  new URL("docs/reference/workflow-failure/index.md", dist),
  "utf8",
)
for (const field of [
  "`code` · Required",
  "`message` · Optional",
  "`retryable` · Optional",
  "at least 1",
  "at most 128",
  "at most 2048",
]) {
  assert.ok(
    schema.includes(field),
    `Missing WorkflowFailure contract detail: ${field}`,
  )
}
