---
title: Business results
description: Separate successful execution from what the process accomplished.
tocTitleId: toc-title
---

## Status and result together

An import can complete and still skip records. A failed order can have already
captured payment. Report the facts someone needs to decide what happens next.

```ts
run.done({
  result: { imported: 988, skipped: 12 },
})
```

`result` is an optional bounded JSON-safe object on `done()` or `fail()`.
Choose a small, explicit summary from your application's return value. Never
pass an entire response, invoice collection, or raw function result without
reviewing what it contains.

## Three different kinds of information

| Information                             | Example                          | API                                     |
| --------------------------------------- | -------------------------------- | --------------------------------------- |
| Context: what this execution concerns   | `batchId`, provider, environment | `workflow()` / `setProperties()`        |
| Progress: what was last reported so far | 600 of 1,000 products updated    | `progress()`                            |
| Result: what the run produced           | 988 imported, 12 skipped         | `done({ result })` / `fail({ result })` |

A failed run can still report what it produced before stopping. Use that
summary together with checkpoints, progress, and the failure code.

## Make summaries useful to people

Prefer domain names and small counts: `imported`, `skipped`, `booked`, or
`shipmentId`. Technical status codes alone rarely explain the outcome to
someone outside engineering.

Flowmark displays the summary your code attaches. Review what you put in
`result`, especially for browser instrumentation.

## Bounds and privacy

Results share the same [JSON bounds](/docs/reference/types#json-properties-and-results)
as properties. Avoid credentials, personal data, raw errors, and payment details.
See [`done()` and `fail()`](/docs/reference/completion) for terminal behavior.

## Live business snapshots

`flow.report(snapshot)` records a bounded, absolute non-final business result.
Each snapshot replaces the whole previous snapshot; omitted fields are unknown.
Use one cumulative reporter and report after committed batches. Latest means
latest received by the server, not greatest application timestamp. Reports never
become final results implicitly, change progress or set a business outcome.

```ts
flow.report({ imported: 6000, rejected: 50, reasons: { invalid: 50 } })
flow.report({ imported: 9600 }) // rejected and reasons are now unknown
flow.done() // final result remains unknown
```

The dashboard keeps last-reported work and its timestamps separate from final
results. Interrupted telemetry proves neither liveness nor failure. Reports
remain in the timeline after completion; post-terminal reports are ignored.
Browser-reported evidence remains untrusted. Optional result declarations also
label non-final snapshots using the original start's explicit definitionRevision.

`report()` is available since `@flowmarkdev/node` 0.2.0. It still requires
accepting server storage (migration 0010) before writer use. Older servers
reject report events through normal delivery diagnostics; there is no fallback
encoding. Existing queue limits and runtime-specific drains still apply. See
the report reference for bounds and single-reporter ordering limitations.

## Explicit aggregation

Result presentation stays available without aggregation. To add workflow-level
count/category/reason trends, create a new immutable revision with `aggregate: true`
on the selected fields. Category/reason fields also need a bounded `values`
vocabulary. This does not change terminal results, infer unique entities or
promote `report()` snapshots into final evidence. See the
[API limits](/docs/api#current-data-and-service-limits) for aggregate reads and
[coverage and release verification](/docs/concepts/insights) for question-specific evidence.
