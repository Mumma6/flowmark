---
title: flush and shutdown
description: Explicit delivery boundaries for Node.js and browser clients.
tocTitleId: toc-title
---

## Signatures

```ts
flowmark.flush(): Promise<void>
flowmark.shutdown(): Promise<void>
flowmark.deliveryHealth(): DeliveryHealth
```

Available on Node.js and browser clients. The Next.js adapter exposes neither;
it drains request-scoped delivery automatically with `after()`.

## flush

Waits for pending delivery without closing the client. Rejects with
`FlowmarkDeliveryError` if the drain reports delivery/validation errors or queue
overflow. A successful flush does not prove business work succeeded.

```ts
try {
  await flowmark.flush()
} catch (error) {
  console.error("Flowmark could not flush telemetry", error)
}
```

Recorded failures are counted by the drain, with at most 20 original causes
retained in `failures`; `failureCount` includes all of them. This per-drain state
is cleared afterward. Cumulative `deliveryHealth()` counters remain available,
including after shutdown. Do not
interpret a later clean flush as proof that previously lost events arrived.

## shutdown

Stops accepting new workflows, drains pending events, and releases resources.
Repeated shutdown calls return the same result. Starting another run afterward
throws `FlowmarkConfigError`; existing markers cannot restart delivery.

```ts
try {
  await flowmark.shutdown()
} catch (error) {
  console.error("Flowmark shutdown reported delivery failures", error)
}
```

Place this at a job/process exit boundary, not after every function using a
shared client. It does not call `done()` or `fail()` for open runs.

## Browser limits

Browser `flush()` can be used before full-page navigation, but neither it nor
keepalive guarantees delivery during unload or offline operation. Before the
first browser workflow, flush is a no-op; shutdown still closes the client.

Read [delivery and diagnostics](/docs/delivery) for queue limits and error
reporting without replacing your business result.

## Conflicting terminal reports

A new terminal event ID after the server has accepted a terminal returns HTTP 409. It is not automatically retried. The original final result/outcome stay
unchanged; the conflict reaches onInstrumentationError and explicit drain
failures. A real retry reuses the envelope event ID and is acknowledged as a
duplicate. An older backend may still apply its previous terminal policy.
