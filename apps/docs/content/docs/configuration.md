---
title: Configuration
description: Choose an entry point, configure a client, and keep credentials in the right place.
tocTitleId: toc-title
---

## Choose your entry point

| Runtime                                   | Import                                                      | Delivery lifecycle                   |
| ----------------------------------------- | ----------------------------------------------------------- | ------------------------------------ |
| Node.js scripts, workers, servers         | `@flowmarkdev/node`                                         | Explicit `flush()` / `shutdown()`    |
| Next.js Route Handlers and Server Actions | `@flowmarkdev/node/next`                                    | Drained automatically with `after()` |
| Browser event handlers and effects        | `@flowmarkdev/node/browser`                                 | Best-effort keepalive delivery       |
| Same-origin backend proxy                 | `@flowmarkdev/node/proxy` or `@flowmarkdev/node/next/proxy` | Web Request/Response POST handler    |

Do not import the server entry into a browser bundle.

## Hosted configuration

Set one server environment variable:

```dotenv
FLOWMARK_API_KEY=<project server-write key>
```

The API defaults to `https://api.flowmark.dev` in every environment. Set
`FLOWMARK_API_URL` explicitly for a local or staging API.

## Server settings

```ts
import { createFlowmark } from "@flowmarkdev/node"

export const flowmark = createFlowmark({
  apiKey: process.env.FLOWMARK_API_KEY,
  apiUrl: process.env.FLOWMARK_API_URL,
  environment: "production",
  release: "2026.10.2",
})
```

| Option                   | Default            | Meaning                                             |
| ------------------------ | ------------------ | --------------------------------------------------- |
| `apiKey`                 | `FLOWMARK_API_KEY` | Required private project write key                  |
| `apiUrl`                 | `FLOWMARK_API_URL` | API origin; defaults to hosted Flowmark             |
| `environment`            | Not set            | Default run environment                             |
| `release`                | Not set            | Default run release/version                         |
| `delivery.progress`      | `"all"`            | Opt into `"latest"` for unsent progress replacement |
| `onInstrumentationError` | SDK warning log    | Receives delivery/validation failures               |

Explicit options take precedence over environment variables, then the hosted
API default. HTTPS is required except for permitted loopback development origins.
Environment/release defaults come from options, not automatically from
environment variables. Per-run values override client defaults.

The SDK does not load `.env` files. Next loads its environment; scripts must
load or inherit variables before creating the client. Explicit empty or invalid
settings are errors, not requests to use another default.

Node validates settings at `createFlowmark()`. Next construction is inert and
validates at the first workflow/settlement call inside a request; importing the
module during builds needs no credentials. Invalid server credentials or origin configuration throws
`FlowmarkConfigError`. See [createFlowmark](/docs/reference/create-flowmark).

## Browser settings

Choose one mode:

```ts
import { createFlowmark } from "@flowmarkdev/node/browser"

// Direct ingestion: both values are public.
const direct = createFlowmark({
  publicKey: "fm_browser_...",
  apiUrl: "https://your-flowmark-api.example",
})

// Or use your own same-origin backend route.
const proxied = createFlowmark({ proxyPath: "/api/flowmark" })
```

Direct mode requires both `publicKey` and `apiUrl` and cannot be combined with
`proxyPath`. Without direct settings, `proxyPath` defaults to `/api/flowmark`.
Browser configuration does not read server environment variables. See the
[browser guide](/docs/browser) for the distinct security models.

The same `delivery` option is available in browser configuration. The Next entry
also accepts `onDeliveryHealth` to observe final health after its automatic drain;
its `defineConfig` supports that callback. See [delivery limits and health](/docs/delivery).

## Optional configuration helper

[`defineConfig()`](/docs/reference/define-config) gives autocomplete and
preserves literal types. It returns the same object. No filename is special:
import the config and pass it explicitly to `createFlowmark()`.

## Secrets and data

Never expose private write keys in `NEXT_PUBLIC_*`, frontend config, or copied
client code. Use a separate browser key for public delivery. Dashboard access
uses a signed-in session, not a write key.
Read [security and privacy](/docs/security-privacy) before recording real data.
