# SDK release verification

The public release is a pair: `@flowmarkdev/core` and `@flowmarkdev/node` at the
same version. Application release tags and SDK tags are separate.
The [core export cleanup](core-exports.md) records the named fixture removals
reserved for the next paired SDK 0.5.0 release; they must not ship as a 0.4.x patch.

## Before publishing

Obtain explicit maintainer approval for every publication. Run `pnpm release:verify`
from a checkout with installed dependencies and no active build watchers. It runs
both package test suites, cleans their generated output, builds and packs with
pnpm, validates both tarballs, then runs the automated Node/Next.js consumer against
that exact pair. The consumer uses synthetic data and loopback HTTP fixtures.
It does not contact a hosted Flowmark application.

The shared validator checks package identity, version agreement, the exact core
dependency, absence of workspace protocols, the existing Node engine range, public
exports, JavaScript entry points and declarations present in the archives. The
consumer compiles declarations and examples and exercises the existing runtime
entry points. This preserves current coverage on the repository's Node version;
it does not claim a runtime matrix across every supported Node version.

To verify an existing pair without rebuilding or repacking it:

```sh
node scripts/release-verify.mjs --packs /absolute/path/to/packs
```

The directory must contain exactly one core tarball and one Node tarball.
Missing, ambiguous, malformed or incompatible artifacts fail before publication.

## Reviewed release path

`.github/workflows/publish-sdk.yml` is triggered only by an explicitly approved
manual dispatch or an explicitly approved `sdk-v*` tag push. A dispatch must use
`main`. A tag must exactly match `sdk-v<packed version>`, and its commit must be
an ancestor of the fetched `main`. Stable versions use `latest`; prerelease
versions use `alpha`. A dispatch choosing an incompatible dist-tag fails.

The workflow calls the same verifier. Only after structural validation, release
policy and the packed consumer have passed does it expose the two artifact paths
to the ordered core/Node publish steps. Both steps publish those pnpm-generated
tarballs through npm OIDC, without extracting, rebuilding or repacking them.
Consumer or validation failure prevents both publish steps.

## Publisher configuration and approval

Source declares OIDC `id-token: write`, no npm token secret, and **no GitHub
Environment binding** on the publish job. Keep setup-node's registry configuration
unset; each publish step clears `NODE_AUTH_TOKEN` so npm can use trusted publishing.
The workflow does not itself enforce an environment approval. The maintainer's
explicit release approval is still required before dispatch or tag creation;
any registry staging/2FA approval remains a separate human step.

Actual npm Trusted Publisher settings and GitHub environment protection are not
verified by repository tests. Historical operating instructions mention an
intended `npm-publish` environment. Do not treat that intended configuration as
an active gate: this workflow does not select it. Changing to that binding needs
separate approval and reviewed infrastructure adoption, with matching settings
for **both** npm packages and the workflow. Do not change only one side, weaken
OIDC or introduce a long-lived token to bypass a mismatch.

## Partial publication and recovery

The registry cannot publish the two packages atomically. A failure after the core
upload may leave core published or staged while Node is absent. A successful CLI
exit alone does not establish that both packages are installable.

After an approved publication, inspect the run's reviewed revision, artifact pair,
version and dist-tag. Then inspect both exact registry versions and staging state
under the release operating procedure. Do not infer the result from `latest`
alone or repeatedly rerun the whole workflow: an existing immutable core version
can make the first step fail before Node is attempted.

If only one artifact exists, obtain approval to complete the missing package from
the same reviewed, verified pair. Reconstruct from the reviewed revision only if
the original artifacts are unavailable, and reverify the pair before any upload.
Do not overwrite a published version, publish a different core dependency, unpublish,
or change dist-tags automatically. If the artifact pair is no longer trustworthy,
prepare a new paired version and obtain release approval. If packages are staged,
follow their separate human approvals before checking installability. No registry
polling, staging or publication is part of `release:verify` or ordinary PR tests.
