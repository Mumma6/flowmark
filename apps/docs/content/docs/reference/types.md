---
title: Types and payload bounds
description: Public types for run markers and the values safe to send.
tocTitleId: toc-title
---

## Import types

```ts
import type {
  Flow,
  FlowmarkClient,
  DeliveryOptions,
  DeliveryHealth,
  FlowmarkConfig,
  WorkflowRunOptions,
  WorkflowRunReference,
  WorkflowStepOptions,
  WorkflowDoneOptions,
  WorkflowFailOptions,
  WorkflowOperation,
  WorkflowOperationOptions,
  WorkflowProperties,
  WorkflowResult,
  WorkflowProgress,
  WorkflowError,
  WorkflowFailure,
} from "@flowmarkdev/node"
```

The Next.js entry exports the common run/configuration types; the browser
entry exports `BrowserFlowmarkConfig` instead of `FlowmarkConfig`.
The Next.js client exposes workflow/definition and expectation settlement methods, not the full
`FlowmarkClient` lifecycle.

`Flow.report(snapshot: WorkflowResult): void` uses the same bounded result type on all runtime surfaces. It has no revision option.

## JSON properties and results

`WorkflowProperties` and `WorkflowResult` are plain JSON-safe objects.
Values can contain strings, finite numbers, booleans, null, arrays, and nested
plain objects. Do not pass `undefined`, functions, dates, bigint, class
instances, cyclic objects, or raw errors.

| Bound                  | Maximum          |
| ---------------------- | ---------------- |
| Nested levels          | 5                |
| Keys across the object | 128              |
| Key length             | 128 characters   |
| String value length    | 2,048 characters |
| Encoded object size    | 16 KiB           |

Keep payloads well below these limits. Validation failures on markers are sent
to instrumentation diagnostics; invalid start context can throw.

## Structured telemetry types

```ts
type WorkflowDoneOptions = {
  readonly outcome?: WorkflowOutcome
  readonly result?: WorkflowResult
}

type WorkflowOutcome = string // ^[a-z][a-z0-9_-]{0,63}$, validated at runtime

type WorkflowFailOptions = WorkflowFailure & {
  readonly outcome?: WorkflowOutcome
  readonly result?: WorkflowResult
}

type WorkflowOperationOptions = {
  readonly properties?: WorkflowProperties
}
```

See the generated [WorkflowFailure fields and bounds](/docs/reference/workflow-failure/) for both workflow and operation failures. [Retryability](/docs/reference/workflow-failure/#field-retryable) records the application’s retry policy.
The [WorkflowError fields](/docs/reference/workflow-error/) describe a problem
recorded by [`error()`](/docs/reference/error). The [WorkflowProgress fields](/docs/reference/workflow-progress/)
describe the snapshot accepted by [`progress()`](/docs/reference/progress),
which also explains the safe-integer and total constraints.

## Identifiers

`WorkflowRunId` and `WorkflowCorrelationId` are string types, not business
identity or authorization. Use fresh run IDs and stable workflow names.
Correlation IDs are nonblank and at most 128 characters; parent run IDs are
nonblank and at most 200. Ingestion identifiers such as workflow names and
run IDs must be nonblank and at most 200 characters.

## Advanced types

The Node entry additionally exports `WorkflowEvent`, `JsonValue`,
`WorkflowOptions`, and `InstrumentationErrorHandler`.
See [advanced exports](/docs/reference/advanced) for Effect-based transports
and diagnostics errors. Ordinary consumers do not need to use Effect.

## Continued execution identity

`WorkflowRunReference` is `{ readonly workflow: string; readonly runId: string }`,
where runId is the external SDK execution ID. All public runtime entries export
this type. It carries no authorization or live state; the application explicitly
validates, saves and forwards it. Resume through the existing workflow method
using the same name and ID. Project scope is derived from credentials.

## Delivery policy and health

`DeliveryOptions` and `DeliveryHealth` are shared Node/Next/browser types.
`delivery.progress` is `"all"` (default) or `"latest"` (opt-in). Node/browser
clients provide `deliveryHealth()`; Next exports `NextFlowmarkConfig` with
`onDeliveryHealth` for final request-local health. See [delivery](/docs/delivery)
for counter, sample and queue limits.

`OperationErrorMapper` is exported as a type by Node, Next.js and browser entries:
`(cause: unknown) => WorkflowFailure`. Pass it as `WorkflowOperationOptions.mapError`
for callback operations. The ordinary Promise return type is unchanged; manual
handles still take explicit failure fields. Invalid/throwing mappers report the
Node-exported `FlowmarkErrorMappingError` through the shared diagnostics union.

## Explicit application-owned attempts

See [Attempts and retries](/docs/reference/attempts) for operation `attempt: { groupId, number }`, qualified new-run `retryOf` links, bounds, project scoping and the required `attempts-v1` accepting-server acknowledgment. Supplying these options is explicit opt-in; deploy accepting storage/API/readers before enabling them. Transport retries remain separate from business attempts.

## Expected confirmations

See [Expected confirmations](/docs/reference/expectations) for `flow.expect()`, client-level `resolveExpectation()` and `cancelExpectation()`, the serializable reference, bounded deadlines and delivery/runtime restrictions. These reports remain separate from execution status and final run results.
