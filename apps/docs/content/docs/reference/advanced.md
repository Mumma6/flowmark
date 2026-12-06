---
title: Advanced exports
description: Custom Effect transports and typed diagnostic errors, outside the normal integration path.
tocTitleId: toc-title
---

## Prefer the configured client

Use `createFlowmark().workflow()` for ordinary application code.
The following exports exist for tests and custom integrations; they do not
require you to change the application into an Effect program.

## Low-level workflow

```ts
import { workflow, MemoryTransport } from "@flowmarkdev/node"

const run = workflow("test.import", {
  id: crypto.randomUUID(),
  transport: new MemoryTransport(),
})
run.done({ result: { imported: 1 } })
```

Signature: `workflow(name, options: WorkflowOptions): Flow`.
Unlike the client method, `id` and `transport` are required. It creates its own
delivery lifecycle and releases resources after terminal completion.
With open operations, successful completion waits for them.
Omitting a transport throws `FlowmarkConfigError`.

## Transport contract

`WorkflowTransport` is an exported Effect service/tag whose `emit` delivers one
validated `WorkflowEvent`. `new MemoryTransport()` records events in memory
and exposes its `events` array for inspection after delivery drains.
This is for testing, not durable storage or an offline queue.

## Typed errors

These error classes are exported by the **Node entry**:

| Export                   | Meaning                                                                                |
| ------------------------ | -------------------------------------------------------------------------------------- |
| `FlowmarkConfigError`    | Invalid settings, run context, unsupported context, or closed client                   |
| `FlowmarkDeliveryError`  | Explicit drain rejected; `failures` samples up to 20 causes; `failureCount` counts all |
| `FlowmarkHttpError`      | HTTP/encoding/network failure; optional `status`, original `cause`                     |
| `WorkflowTransportError` | Failed event and Effect cause, potentially wrapping HTTP failure                       |
| `FlowmarkQueueError`     | Event could not queue; `reason` is `capacity` or `closed`                              |

`FlowmarkObservationError` is exported by the Node entry. Its bounded `reason`
is `configuration`, `reference` or `loss`; it contains neither emitter keys nor
raw reference values. Enabled emitters report unusable configuration or invalid supplied
reference values through instrumentation diagnostics and explicit drains.
Intentional `enabled: false` emitters remain silent. Reference-free deployment
markers use the ordinary deployment option and do not verify a semantic probe.

Diagnostics can also contain the core `WorkflowEventValidationError`.
`onInstrumentationError` receives a `DeliveryFailure` union rather than
always receiving a bare `FlowmarkHttpError`. Use `_tag` to distinguish cases;
do not assume every failure has an HTTP status.

Browser and Next.js entry points do not re-export these runtime error classes.
See [delivery and diagnostics](/docs/delivery) for normal error handling.

`FlowmarkErrorMappingError` is also exported by the Node entry. Its only payload
is `reason: "threw" | "invalid"`; it deliberately retains neither the original
application cause nor the rejected mapped value. It is reported through the
existing diagnostics/drain channels when callback `mapError` fails. The advanced
custom-transport `workflow()` boundary uses the same mapping and queue accounting.

## Expected confirmations

See [Expected confirmations](/docs/reference/expectations) for `flow.expect()`, client-level `resolveExpectation()` and `cancelExpectation()`, the serializable reference, bounded deadlines and delivery/runtime restrictions. These reports remain separate from execution status and final run results.

`createFlowmarkWithTransport({ transport, onInstrumentationError?, delivery? })` owns one shared client lifecycle for custom transports, including settlement-only requests. It returns the ordinary `FlowmarkClient`; call `flush()`/`shutdown()` explicitly. Custom HTTP transports must honor the accepting-server capability and server protocol marker documented in the expectation guide.

The Node root export `FlowmarkExpectationError` carries only a bounded `reason`: `invalid-input`, `run-closed` or `source-forbidden`. It participates in existing instrumentation diagnostics, failure samples and delivery-health counters. A returned expectation reference is never delivery proof.
