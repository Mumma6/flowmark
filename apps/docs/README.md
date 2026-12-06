# Flowmark documentation

The public site uses Stato. Start at [the introduction](https://docs.flowmark.dev/docs/introduction/).

## Edit and preview

Use Node.js 24.15 or later in the 24.x line and the repository's pinned pnpm. From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm --filter @flowmarkdev/core build
pnpm --filter @flowmark/docs dev
```

Open [localhost:3002](http://localhost:3002). Edit a Markdown file in `content/docs/`, or add one with a `title` and `description` between frontmatter delimiters. Start sections at H2. Add the page's filename without the extension to the appropriate section in its folder's `nav.json`. Use a directory entry to place a new subdirectory and its pages. Save and follow its sidebar link. Document links use `/docs/...`.

## Build and check

```sh
pnpm exec turbo build --filter=@flowmark/docs
pnpm --filter @flowmark/docs test
pnpm --filter @flowmark/docs typecheck
pnpm --filter @flowmark/docs lint
pnpm --filter @flowmark/docs preview
```

Stop the dev server before previewing on port 3002. The build writes static HTML, search, Markdown downloads and assets to `apps/docs/dist/`. The build uses `stato check-urls` to compare its URL inventory with the original published routes and fragments in `test/bookmarks.json`. Use a trailing slash in each route key. Run `pnpm --filter @flowmark/docs exec stato check --json` to get structured validation diagnostics.

The [reference registry](references.ts) selects public Effect schemas from `@flowmarkdev/core` for generated pages and static embeds. Edit the method guides for usage, business meaning and rules implemented by custom validators. SDK snippet checks use the actual SDK source. The diagrams in `public/diagrams/` include their editable Mermaid sources and pre-rendered SVGs.

## Release and rollback

The existing `flowmark-docs` Vercel project builds from `apps/docs/vercel.json`. Check the Staging deployment's introduction, method search, mobile deep link, assets and missing-page response before promoting through the [release workflow](../../docs/releases.md). To roll back, restore the previous verified docs deployment through the approved recovery procedure and revert the migration through a PR. The Markdown content is licensed under [Apache 2.0](content/LICENSE).
