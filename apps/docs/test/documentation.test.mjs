import assert from "node:assert/strict"
import { readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { URL, fileURLToPath } from "node:url"
import process from "node:process"
import { test } from "node:test"
import ts from "typescript"

const root = fileURLToPath(new URL("../content/docs/", import.meta.url))
const files = readdirSync(root, { recursive: true }).filter((file) =>
  file.endsWith(".md"),
)
const documents = new Map(
  files.map((file) => [
    `/docs/${file.replace(/\.md$/, "").replace(/\/index$/, "")}`,
    { file, content: readFileSync(path.join(root, file), "utf8") },
  ]),
)
const withoutCode = (content) => content.replace(/```[\s\S]*?```/g, "")

test("the historical bookmark baseline uses canonical Stato routes", () => {
  const bookmarks = JSON.parse(
    readFileSync(new URL("./bookmarks.json", import.meta.url), "utf8"),
  )
  for (const route of Object.keys(bookmarks)) {
    assert.match(route, /^\/docs\/.*\/$/, `Invalid bookmark route: ${route}`)
  }
})

test("each document has frontmatter and a single layout-owned title", () => {
  for (const { file, content } of documents.values()) {
    const frontmatter = content.match(/^---\n([\s\S]*?)\n---(?:\n|$)/)?.[1]
    assert.ok(frontmatter, `${file}: missing frontmatter`)
    assert.match(frontmatter, /^title: .+$/m, `${file}: missing title`)
    assert.match(
      frontmatter,
      /^description: .+$/m,
      `${file}: missing description`,
    )
    assert.doesNotMatch(withoutCode(content), /^# /m, `${file}: duplicate H1`)
    assert.match(content, /^## /m, `${file}: missing content sections`)
  }
})

test("SDK client and run methods all have linked API reference pages", () => {
  const sdkTypes = readFileSync(
    new URL("../../../packages/sdk/src/types/index.ts", import.meta.url),
    "utf8",
  )
  const reference = documents.get("/docs/reference").content
  const interfaces = sdkTypes.match(
    /export interface (?:Flow|FlowmarkClient) \{[\s\S]*?\n\}/g,
  )
  assert.equal(interfaces.length, 2)
  for (const declaration of interfaces) {
    for (const [, method] of declaration.matchAll(
      /^ {2}(\w+)(?:<[^>]+>)?\(/gm,
    )) {
      assert.ok(
        reference.includes(`\`${method}(`),
        `Missing API index link for ${method}`,
      )
    }
  }
})

const blocks = (url) =>
  [...documents.get(url).content.matchAll(/```ts\n([\s\S]*?)```/g)].map(
    ([, code]) => code,
  )

test("representative documented snippets typecheck against the actual SDK", () => {
  const filename = fileURLToPath(
    new URL("../../../packages/sdk/test/docs-contract.ts", import.meta.url),
  )
  const code = `
import { createFlowmark, workflow, MemoryTransport } from "../src/index.js"
import { createFlowmark as createBrowserFlowmark } from "../src/browser/index.js"
import { createFlowmark as createNextFlowmark } from "../src/adapters/next.js"
import { createFlowmarkProxy } from "../src/adapters/proxy.js"
declare const confirmationId: string
declare const logger: { error(context: unknown, message: string): void }
declare function importInvoices(): Promise<{ imported: number; skipped: number }>
declare function chargeCustomer(): Promise<{receiptId: string}>
declare function reserveStock(): Promise<void>
declare function canRecordWorkflow(request: Request): Promise<boolean>
declare function countProducts(id: string): Promise<number>
declare function fetchProductPages(id: string): AsyncIterable<unknown[]>
declare function updateStock(page: unknown[]): Promise<void>
declare const supplierId: string
const flowmark = createFlowmark()
const run = flowmark.workflow("test.run")
async function quickstartExample() {
${blocks("/docs/sdk")[0]
  .replace(/^import .+$/gm, "")
  .replace("export const", "const")
  .replace("createFlowmark(", "createNextFlowmark(")}
${blocks("/docs/sdk")[1]}
return result
}
function expectationExamples() {
${blocks("/docs/reference/expectations")[0]}
${blocks("/docs/reference/expectations")[2]}
}
async function operationExamples() {
${blocks("/docs/reference/operation")[1]}
${blocks("/docs/reference/operation")[2]}
}
async function progressExample() {
${blocks("/docs/reference/progress")[1]}
}
function browserExample() {
${blocks("/docs/reference/create-flowmark")[2]
  .replace(/^import .+$/gm, "")
  .replace("createFlowmark(", "createBrowserFlowmark(")}
}
function nextExample() {
${blocks("/docs/reference/create-flowmark")[1]
  .replace(/^import .+$/gm, "")
  .replace("createFlowmark(", "createNextFlowmark(")}
}
function advancedExample() {
${blocks("/docs/reference/advanced")[0].replace(/^import .+$/gm, "")}
}
${blocks("/docs/public-reads")[0].replaceAll('"@flowmarkdev/node/read"', '"../src/reads/index.js"')}
function proxyExample() {
${blocks("/docs/reference/proxy")[1]
  .replace(/^import .+$/gm, "")
  .replace("export const", "const")}
}
`
  const options = {
    noEmit: true,
    strict: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
  }
  const host = ts.createCompilerHost(options)
  const original = host.getSourceFile.bind(host)
  host.getSourceFile = (
    file,
    languageVersion,
    onError,
    shouldCreateNewSourceFile,
  ) =>
    file === filename
      ? ts.createSourceFile(file, code, languageVersion, true)
      : original(file, languageVersion, onError, shouldCreateNewSourceFile)
  const program = ts.createProgram([filename], options, host)
  const diagnostics = ts.getPreEmitDiagnostics(program)
  assert.equal(
    diagnostics.length,
    0,
    ts.formatDiagnosticsWithColorAndContext(diagnostics, {
      getCanonicalFileName: (file) => file,
      getCurrentDirectory: () => process.cwd(),
      getNewLine: () => "\n",
    }),
  )
})
