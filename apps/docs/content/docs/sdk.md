---
title: SDK integration guide
description: Give a repository agent a supported capture path and verify what the application reported.
tocTitleId: toc-title
---

Use this guide in the application repository. The agent traces the change to
an observation the application can report within the team's policy. Select the
installed path before supplying a credential. Studio Connections can prepare
bootstrap files and open a pull request when the repository writer is
configured. [Connect a reader](/docs/mcp) to verify what reached Flowmark.

## Run your first example locally

Use Node.js 20.19 or later. In an empty directory, install the published SDK:

```bash
npm init -y
npm install @flowmarkdev/node@0.4.1
```

Save this as `first-run.mjs`. The in-memory transport keeps the events on your machine, so you can inspect a complete run without a project or a key.

```js
import { createFlowmarkWithTransport, MemoryTransport } from "@flowmarkdev/node"

const transport = new MemoryTransport()
const client = createFlowmarkWithTransport({ transport })
const run = client.workflow("invoice.import")
run.step("read-invoice")
run.done({ result: { imported: 1 } })
await client.shutdown()
console.log(transport.events.map((event) => event.type).join(", "))
```

Run `node first-run.mjs`. You should see `started, step, completed`. To send events to your own project, follow the server integration below.

## Select the path the installed SDK supports

Inspect the runtime, the repository lockfile, and the installed package entry points. Do not choose a path from matching version strings. Do not query a registry or install a package to discover an API.

Unsupported runtime. This SDK requires Node.js 20.19 or newer. Stop before setting credentials.

Mismatched SDK pair. The lockfile must resolve @flowmarkdev/node and @flowmarkdev/core to one paired release. Stop before setting credentials.

Missing SDK export. The bound path needs createRuntimeObservationEmitter from @flowmarkdev/node and createArtifactManifest from @flowmarkdev/core. Stop before setting credentials.

Bound question pending. The installed SDK can ingest workflows and does not provide the observation emitter and manifest builder.

When both bound exports are present, the lockfile pair matches, and the runtime is supported, use the bound question path.

## Record an invoice import in Next.js

Create a Studio project and save its server write key. Install the SDK:

```bash
npm i @flowmarkdev/node
```

Set `FLOWMARK_API_KEY` in your server environment. For a local or staging
Flowmark API, set `FLOWMARK_API_URL` to its origin. Keep the key out of
`NEXT_PUBLIC_*` variables and client code.

Create one shared server-only client:

```ts
// lib/flowmark.ts
import { createFlowmark } from "@flowmarkdev/node/next"

export const flowmark = createFlowmark()
```

In an existing Route Handler or Server Action on the Node.js runtime, import that
client and wrap your application's existing function. Keep the handler's usual
authorization, validation and response behavior.

```ts
const result = await flowmark.workflow("invoice.import", () => importInvoices())
```

The callback reports completion on return and records unexpected failures while
preserving the original error. Next.js handles delivery after the request.
For a standalone script or worker, use the [Node.js guide](/docs/nodejs) and
its process-owned delivery steps.

## Open the recorded run

Use a safe existing application action or test that runs the instrumented path.
In Studio, select the project that owns the write key. Under **Setup instructions**,
select **Check for a run**, then **Open recorded run** when a run appears.
You can also open it from **Evidence**.

If the job cannot run safely now, open Studio and return after normal traffic.
If an expected run still does not appear, verify the project write key, API origin
and [SDK delivery diagnostics](/docs/troubleshooting). Studio distinguishes a waiting
project from a failed read.

The basic callback reports timing and execution status. To see how many invoices
were imported or skipped, add the [reported result](/docs/reference/completion)
your application already knows. In Studio, **Reported results** shows those values
and **Timeline** shows any milestones or operations you add.

## Bind a run to a deployment

Pass the server client's [`deployment` option](/docs/reference/create-flowmark#deployment-binding)
when you have the project binding, accepted deployment receipt and matching
artifact probe. Ordinary workflow starts can then report the emitting deployment.

## Verify a first bound question

Ingestion is the first check. It does not show that an agent can distinguish the
cases a change needs to preserve. After repository installation, review one
versioned question in `.flowmark/questions/` and map its probes to source.
For a later payment confirmation, test the original change, a different change
and a confirmation without a reference. Use the approved change namespace and
an executable disposable fixture.

The generated `.flowmark/bootstrap-fixture.json` records scope and pending work;
it is not an automated test. First confirm that the installed SDK supports the
generated observation and manifest APIs. Generate a complete deployment callback:

```bash
node scripts/flowmark-manifest.mjs <built-artifact> <probes.json> <git-sha> <deployment-id>
```

Send its `bindingId`, `deploymentId` and `manifest` to `POST /v1/deployments` with
the deployment token. The script hashes the artifact as a stream and includes
checked-in question revisions. Match the runtime deployment ID, artifact digest
to the accepted receipt; the helper fixes the installation environment. Use the generated
`createServiceObservationEmitter` at each declared probe; drain SDK delivery.

A separate diagnostic reader calls the HTTP procedures
`repositoryInstallation.verifyDisposableReadback` with the reviewed semantic
reference, then `run.questionReadiness` with all three persisted cases. Require
`verified`; missing bindings, wrong references or missing grants cannot pass.
These procedures are not MCP tool names.

Then use MCP `context_for_change` with version 1, the project, repository,
environment, tested revision, source files or symbols, bounded UTC start/end
and the same question declaration. Require same-change and different-change
cases with citations. Report **fixture readiness**, not observed production
behavior. The [question contract](https://github.com/Mumma6/flowmark/blob/staging/docs/runtime-memory.md#check-a-repository-owned-runtime-question)
describes the complete declaration and readback inputs.

When the repository writer is unconfigured, plan-only output creates no files,
branch, PR, receipt or read grant. Apply the reviewed plan through the normal PR
process and provision ingestion, attestation and delegated reading separately.
Keep their credentials outside source and chat.

## Use a coding agent

Choose **Set up with a coding agent** in Studio and copy the setup prompt into a
client that can inspect your application repository. Ask it to shortlist two or
three processes. Review the resulting patch and the fields it records in the normal PR. The current setup prompt also asks for explicit approval before editing. Set the write key in your server environment, outside the chat.
Ask the agent to distinguish what it tested, what reached Flowmark and what it
could read back.

After evidence arrives, you can separately [connect a read-only MCP client](/docs/mcp)
to investigate the recorded run.

## Go further

- [Next.js integration](/docs/nextjs) and [Node.js scripts and workers](/docs/nodejs)
- [Workflow and run lifecycle](/docs/concepts/runs)
- [SDK reference](/docs/reference) and [delivery diagnostics](/docs/delivery)

## Repository experience and package availability

A reviewed experience and its ordinary test can be used in the checkout before SDK setup. Start from the change, compare the declared conditions with the current source, and keep an unknown condition as an investigation. The installed agent rule can negotiate optional decision recall with MCP after access is configured.

The last documented npm publication is the core/Node 0.4.1 pair. Source features and locally packed consumer verification describe the tested checkout. Confirm the installed exports using the capability check above before choosing ingestion or bound observations. Publication, accepted deployment receipts and observed traffic have their own verification.
