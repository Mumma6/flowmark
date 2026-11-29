# Local SDK diagnostics

This loopback host provides one browser delivery check and a renderer for supplied
portable evidence. Keep it local.

```sh
pnpm exec turbo build --filter=@flowmark/dev-harness...
pnpm --filter @flowmark/dev-harness start
```

- [Browser SDK delivery](http://127.0.0.1:3004/diagnostics) sends one synthetic
  workflow to the local API. Follow the [local setup guide](../../docs/development.md#local-demo-with-postgresql)
  first, then use the returned run ID in the SDK diagnostics project in Studio.
- [Supplied evidence](http://127.0.0.1:3004/evidence) opens a portable JSON
  snapshot locally. Use [the portable evidence example](../../examples/portable-evidence/README.md)
  to try it with a file. Snapshot rendering requires no API or credentials.

Use `pnpm --filter @flowmark/dev-harness dev:diagnostics` when editing these pages.
Run `pnpm --filter @flowmarkdev/node test:consumer` for automated Node and Next.js
delivery checks. To connect an application to Flowmark, start with
[sample payments](../sample-payments/README.md).
