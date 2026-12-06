---
title: Next.js integration
description: Start workflows in Route Handlers or Server Actions; let Next own delivery.
tocTitleId: toc-title
---

Use Next.js 16 or newer with the Node.js runtime. Install `@flowmarkdev/node`.
Set `FLOWMARK_API_KEY` in the server environment. Hosted delivery is the default;
local or staging Flowmark APIs use an explicit `FLOWMARK_API_URL`. Never use
`NEXT_PUBLIC_*` for a private key. See [configuration](/docs/configuration).

## Create one shared client

```ts
// lib/flowmark.ts (server only)
import { createFlowmark } from "@flowmarkdev/node/next"

export const flowmark = createFlowmark()
```

This is the entire lifecycle setup. Construction and typed workflow definitions
are inert: they read no credentials, start no delivery and call no `after()`.
Importing this module during `next build` needs no runtime credentials.
Configuration is validated when a workflow starts or an expectation is settled.
Missing credentials then throw explicitly; they do not create a silent no-op client.

## Instrument an existing handler

Keep your existing authentication, validation and response behavior. `saveInvoices`
below is your application's business logic:

```ts
import { flowmark } from "@/lib/flowmark"

export const runtime = "nodejs"

export async function POST() {
  const result = await flowmark.workflow("invoice.import", async (flow) => {
    flow.step("file-validated")
    const result = await flow.operation("save-invoices", () => saveInvoices())
    flow.done({
      outcome: result.rejected > 0 ? "partial" : "complete",
      result: { imported: result.imported, rejected: result.rejected },
    })
    return result
  })
  return Response.json(result)
}
```

`operation()` measures work and preserves its return value or original rejection.
It closes its operation, but a rejected operation does not fail the workflow.
An unexpected callback exception records a generic workflow failure and preserves
the application's original exception. `done()` supplies the reported business
outcome; a partial outcome can still be a completed execution. See
[completion](/docs/reference/completion).

## Server Actions

An action uses the same shared client and marker API:

```ts
"use server"

import { flowmark } from "@/lib/flowmark"
import { importInvoices } from "@/business/import-invoices"

export async function importAction() {
  // Preserve the action's existing authorization and validation here.
  return importInvoices(flowmark)
}
```

The shared business function owns its workflow callback, operations and outcome, as shown in
the [Node.js guide](/docs/nodejs#share-business-logic-with-nextjs). It imports neither
runtime adapter. A standalone script creates a Node client and owns shutdown;
it never imports the Next client module or probes request scope with exceptions.

## Supported execution boundaries

| Context                                                 | Behavior                                                            |
| ------------------------------------------------------- | ------------------------------------------------------------------- |
| Route Handler / Server Action, Node.js runtime          | Start instrumentation here; delivery drains automatically           |
| Module import or typed workflow definition during build | Inert; credentials are not needed                                   |
| Server Component render / static generation             | Import is safe; move business instrumentation to its handler/action |
| Application work deliberately inside `after()`          | Start and finish the workflow inside the application's callback     |
| Separate background worker / standalone script          | Use the Node entry point and process-owned shutdown                 |
| Client Component, Pages API route, Edge/Proxy           | This Next adapter is not supported                                  |

Next's `after()` can run during prerender and does not make a page dynamic.
Rendering can repeat during build, revalidation or navigation. It is therefore
not a reliable boundary for business executions. Starting a workflow during
static rendering is real instrumentation and requires credentials; the SDK does
not guess whether it should suppress it.

For intentional post-response business work:

```ts
import { after } from "next/server"
import { flowmark } from "@/lib/flowmark"
import { importInvoices } from "@/business/import-invoices"

export async function POST() {
  after(async () => {
    await importInvoices(flowmark)
  })
  return Response.json({ accepted: true })
}
```

Nested `after()` is supported. This remains subject to the route/host's maximum
duration; Flowmark does not extend arbitrary job lifetimes. Await business work
inside its owner; an unawaited promise or timer is not a lifecycle guarantee.

## Automatic delivery and diagnostics

Each workflow start or expectation settlement creates an independent delivery
client and registers `after()` before emitting. The callback drains and releases
it even if the handler throws. There is no manual `flush()`/`shutdown()`, React
provider, special config file or runtime fallback.

Delivery errors are logged and do not replace the response or undo application
changes. Pass `onInstrumentationError` for marker/delivery diagnostics and
`onDeliveryHealth` for the final counters after each client drains, including
failed drains. Those callbacks' errors are contained. Configuration errors remain
explicit at the instrumentation call. See [delivery](/docs/delivery).

The adapter exposes `workflow`, `defineWorkflow`, `resolveExpectation` and
`cancelExpectation`. Expectation settlements require the accepting
`expectations-v1` server; see [expectations](/docs/reference/expectations).
