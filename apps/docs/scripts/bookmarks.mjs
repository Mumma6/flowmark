import assert from "node:assert/strict"
import { readFile, writeFile } from "node:fs/promises"
import { URL } from "node:url"

// Captured from the rendered public site before changing generators.
const bookmarks = JSON.parse(
  await readFile(new URL("../test/bookmarks.json", import.meta.url), "utf8"),
)
const dist = new URL("../dist/", import.meta.url)
const oldIntroduction = "connect--understand--improve-memory--verify-changes"
const currentIntroduction = "connect-understand-improve-memory-verify-changes"

for (const [route, ids] of Object.entries(bookmarks)) {
  const file = new URL(route.slice(1) + "/index.html", dist)
  const original = await readFile(file, "utf8")
  const html = original
    .replace(/(<nav id="toc"[^>]*><p)>/, '$1 id="toc-title">')
    .replace(
      `<h2 id="${currentIntroduction}"`,
      `<span id="${oldIntroduction}"></span><h2 id="${currentIntroduction}"`,
    )
  for (const id of ids) {
    assert.ok(html.includes(`id="${id}"`), `Missing bookmark: ${route}#${id}`)
  }
  if (html !== original) {
    await writeFile(file, html)
  }
}

// Check the published projection across the two pinned versions of Effect.
const schema = await readFile(
  new URL("docs/reference/workflow-failure/index.md", dist),
  "utf8",
)
for (const field of [
  "`code` · Required",
  "`message` · Optional",
  "`retryable` · Optional",
  "at most 128",
  "at most 2048",
]) {
  assert.ok(
    schema.includes(field),
    `Missing WorkflowFailure contract detail: ${field}`,
  )
}
