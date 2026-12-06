---
title: workflow and runId
description: Start a new execution under a stable workflow name.
symbols: FlowmarkClient.workflow
tocTitleId: toc-title
---

## Signature

```ts
flowmark.workflow<Value>(
  name: string,
  callback: (flow: Flow) => Value | PromiseLike<Value>,
  options?: WorkflowRunOptions,
): Promise<Value>
flowmark.workflow(name: string, options?: WorkflowRunOptions): Flow
```

Use a callback for one complete invocation; its Promise preserves the business
return value. The manual form returns a run handle for explicit lifecycle markers.
Both queue a start event.

## Example

```ts
const run = flowmark.workflow("invoice.import", {
  properties: { batchId },
  environment: "production",
  release: "2026.10.2",
})
console.log(run.runId)
```

## Options

| Field           | Type                 | Behavior                                                          |
| --------------- | -------------------- | ----------------------------------------------------------------- |
| `id`            | `string`             | Execution ID; generated if omitted. Reuse it to continue this run |
| `properties`    | `WorkflowProperties` | Bounded context on the start event                                |
| `environment`   | `string`             | Overrides the client default                                      |
| `release`       | `string`             | Overrides the client default                                      |
| `correlationId` | `string`             | Explicit grouping; nonblank, max 128 characters                   |
| `parentRunId`   | `string`             | Parent's external run ID; nonblank, max 200 characters            |

Use stable names such as `invoice.import`; put instance IDs in properties.
Reuse `id` across requests of the _same_ execution. Do not reuse an order ID
as the run ID across retries or later jobs.

## Returned handle

`Flow` exposes `runId`, `step`, `operation`, `progress`, `error`,
`setProperties`, `done`, and `fail`.

`runId` is the external SDK identifier, not the dashboard database UUID.
Propagate it explicitly if you need [parent links](/docs/concepts/related-runs).

## Errors and lifecycle

Invalid start context/configuration or a shut-down client can throw
`FlowmarkConfigError`. Delivery errors after starting use instrumentation
diagnostics. `workflow()` after shutdown is not supported.
See [delivery and diagnostics](/docs/delivery).

## Qualified execution reference

Node, Next and browser exports include the plain `WorkflowRunReference` type:
`{ readonly workflow: string; readonly runId: string }`. Persist/transport it in
your application and resume with `workflow(ref.workflow, { id: ref.runId })`.
Validate and authorize application callbacks yourself. This does not query remote
state, transmit TypeScript types, coordinate work or grant project access.

A repeated start is acknowledged as ignored and never rewrites the original
properties/environment/release/correlation/parent metadata. Accepted amendments
use `setProperties`. A later attempt uses a fresh ID. See
[cross-request terminal decisions](/docs/concepts/runs#terminal-decisions).

## Explicit application-owned attempts

See [Attempts and retries](/docs/reference/attempts) for operation `attempt: { groupId, number }`, qualified new-run `retryOf` links, bounds, project scoping and the required `attempts-v1` accepting-server acknowledgment. Supplying these options is explicit opt-in; deploy accepting storage/API/readers before enabling them. Transport retries remain separate from business attempts.

## Expected confirmations

See [Expected confirmations](/docs/reference/expectations) for `flow.expect()`, client-level `resolveExpectation()` and `cancelExpectation()`, the serializable reference, bounded deadlines and delivery/runtime restrictions. These reports remain separate from execution status and final run results.

## Callback workflows

For a process that finishes in one invocation, the same `workflow` method can
observe a callback.

```ts
const result = await flowmark.workflow(
  "invoice.import",
  async (flow) => {
    const result = await flow.operation("save", () => saveInvoices())
    flow.done({ outcome: result.rejected ? "partial" : "complete", result })
    return result
  },
  { properties: { batchId } },
)
```

Normal callback return requests completion. An unhandled synchronous throw,
Promise rejection or thenable rejection reports `{ code: "workflow_failed" }`
and preserves the original thrown value. The SDK does not inspect the exception
or infer a business outcome from the callback's return value. Use `done`/`fail`
for an explicit result/outcome; the first accepted terminal still wins. Put the
explicit terminal at the final decision point, immediately before returning or
throwing. Rejection can supersede completion still waiting on open operations.

The returned Promise preserves the business value; it is not a delivery receipt.
Await all application work. Already-open manual operation handles still need to
close before completion can be sent. Node clients still drain at their process
boundary; Next clients still drain automatically. No work is scheduled or retried.

Use manual `workflow(name, options)` for multi-request continuations. Next, Node
and browser share both signatures; typed `defineWorkflow(...).start(callback, options)`
also keeps its context, result and outcome types.
