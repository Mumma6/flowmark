import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { URL } from "node:url"

const dist = new URL("../dist/", import.meta.url)

// Check the published projection across the two pinned versions of Effect.
const references = {
  "workflow-failure": [
    "`code` · Required",
    "`message` · Optional",
    "`retryable` · Optional",
    "at least 1",
    "at most 128",
    "at most 2048",
  ],
  "workflow-error": [
    "`code` · Required",
    "`message` · Optional",
    "`retryable` · Optional",
    "`handled` · Required",
    "at least 1",
    "at most 128",
    "at most 2048",
  ],
  "workflow-progress": [
    "`completed` · Required",
    "`total` · Optional",
    "`unit` · Optional",
    "greater than or equal to 0",
    "at least 1",
    "at most 64",
  ],
}

for (const [page, details] of Object.entries(references)) {
  const markdown = await readFile(
    new URL(`docs/reference/${page}/index.md`, dist),
    "utf8",
  )
  for (const detail of details) {
    assert.ok(markdown.includes(detail), `Missing ${page} detail: ${detail}`)
  }
}
