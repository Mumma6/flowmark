<p align="center">
  <img src="docs/assets/flowmark-mark.svg" width="72" height="72" alt="Flowmark" />
</p>

<h1 align="center">flowmark.</h1>

<p align="center">
  <strong>Application memory for AI-native software teams.</strong><br />
  Give your coding agent the production cases its next change needs to handle.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@flowmarkdev/node"><img alt="npm" src="https://img.shields.io/npm/v/@flowmarkdev/node?color=b9f597&label=npm&labelColor=0d1311" /></a>
  <a href="./LICENSE"><img alt="FSL-1.1-ALv2 platform license" src="https://img.shields.io/badge/License-FSL--1.1--ALv2-b9f597?labelColor=0d1311" /></a>
  <a href="https://flowmark.dev"><img alt="flowmark.dev" src="https://img.shields.io/badge/flowmark.dev-0d1311" /></a>
</p>

Your agent knows the code. Flowmark remembers what happened in production.

- **Connect.** Grant the agent diagnostic access in Studio and connect the repository, service and environment.
- **Understand.** Ask `context_for_change` with a ticket, diff, file or symbol, then open the cited case.
- **Improve Memory.** When stored evidence cannot settle the change, review the proposed observation or lesson in the same pull request.
- **Verify Changes.** Carry a contrary case into a regression test, then check the stored observations with `evaluate_release`.

The team sets collection policy and approves the merge. The SDK records work the application still owns. Coverage joins those observations to a population the application supplies. Repository setup returns bootstrap files for the team to review and apply. Automatic GitHub writes await a verified repository connection.

## Start here

- [Run your first SDK example locally](https://docs.flowmark.dev/docs/sdk/#run-your-first-example-locally)
- [Connect a coding agent to Flowmark via MCP](https://docs.flowmark.dev/docs/mcp)
- [Product definition](docs/product.md)
- [How an agent uses runtime memory](docs/agent-workflow.md)
- [Runtime evidence and coverage](docs/runtime-memory.md)
- [What is implemented](docs/implementation-status.md)
- [SDK integration](packages/sdk/README.md)

## Documentation

- [flowmark.dev](https://flowmark.dev) — product
- [app.flowmark.dev](https://app.flowmark.dev) — Studio
- [docs.flowmark.dev](https://docs.flowmark.dev) — guides and SDK reference
- [api.flowmark.dev](https://api.flowmark.dev) — API
- [`@flowmarkdev/node`](https://www.npmjs.com/package/@flowmarkdev/node) — npm

## Repository

| Path                               | Role                                        |
| ---------------------------------- | ------------------------------------------- |
| `packages/sdk`                     | Public SDK, `@flowmarkdev/node`             |
| `packages/core`                    | Shared event contracts, `@flowmarkdev/core` |
| `packages/api`                     | Use cases and ports                         |
| `packages/db`                      | Schema, migrations, and persistence         |
| `packages/auth`                    | Sessions, local accounts, and agent access  |
| `packages/mcp`                     | Private read-only MCP adapter               |
| `packages/engine`                  | Effect adapter for the Rust Engine          |
| `crates/flowmark-engine`           | Deterministic Rust computation              |
| `packages/evidence-view`           | Portable supplied-data evidence views       |
| `packages/email`                   | Private transactional delivery              |
| `packages/ui`                      | Shared presentation and controls            |
| `packages/demo`                    | Synthetic local showcase tooling            |
| `packages/config`                  | Shared tool configuration                   |
| `apps/server`                      | HTTP, tRPC, and MCP route shell             |
| `apps/dashboard`                   | Studio                                      |
| `apps/web`                         | Landing page                                |
| [`apps/docs`](apps/docs/README.md) | Public Markdown guides and SDK reference    |

The [payment sample](./apps/sample-payments/README.md),
[SDK diagnostics host](./apps/dev-harness/README.md) and `apps/internal-docs`
are local-only and bind to loopback. The
[architecture guide](./docs/architecture.md) describes how the pieces connect.

## Local development

Node.js 24.x (see `.node-version`), pnpm 10.18.1, and Docker Compose. TypeScript, PostgreSQL and Rust ownership is in the [architecture guide](./docs/architecture.md#typescript-postgresql-and-rust).

```sh
pnpm install
pnpm dev:setup
pnpm infra doctor
pnpm infra up
pnpm db:setup
pnpm dev
```

`pnpm db:setup` runs once against this checkout's Compose database. Do not point
it at a hosted database. The dashboard is at <http://localhost:3001>.

Ports, checks, Drizzle Studio, and database safety are in the
[development guide](./docs/development.md).

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) and [SECURITY.md](./SECURITY.md).
Feature branches start from `staging` and open pull requests into `staging`.
Releases follow [application releases](./docs/releases.md). Maintained hosted
infrastructure follows the
[Pulumi writer policy](./docs/infrastructure.md#pulumi-is-the-infrastructure-writer).

- [Development](./docs/development.md)
- [Architecture](./docs/architecture.md)
- [Flowmark Engine (Rust/WASM)](./docs/engine.md)
- [Documentation index](./docs/README.md)
- [Decisions](./docs/decisions/)

## License

The platform uses [FSL-1.1-ALv2](./LICENSE): source-available, with restrictions
on competing commercial uses. Each version also becomes available under Apache
2.0 two years after it is made available. FSL is not OSI-approved open source.

The public SDK ([core](./packages/core/LICENSE) and [node](./packages/sdk/LICENSE)),
documentation and examples use Apache-2.0. SDK consumers can use the SDK in
personal, commercial, enterprise and open-source applications without adopting
FSL. Using the hosted service does not require licensing your application under FSL.

Previously distributed MIT versions retain their MIT rights. Code licenses do
not grant general rights to the Flowmark name or branding. See
[licensing scope and exceptions](./docs/licensing.md).
