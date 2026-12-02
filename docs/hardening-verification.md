# Hardening verification contract

This review accepts one source revision with automated fixture evidence. The
accompanying PR records its exact commit and each command's result. The inventory
in [implementation status](implementation-status.md) names the reviewed staging
baseline; it does not identify a hosted deployment or an npm artifact.

## Evidence classes

| Evidence                                      | What it establishes                                                                                                              | What it does not establish                                                                   |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Source and contract checks                    | Current ownership, accepted schemas, registered tool names/versions and intentional compatibility.                               | That a deployed environment or published package contains this source.                       |
| Automated fixtures and disposable integration | The tested artifact, stored case selection, current-grant checks, error paths and regression contract work on synthetic records. | Observed production coverage, vendor-client certification or a universal business guarantee. |
| Historical operational/client records         | Only the revision, environment, client and outcome stated in that record.                                                        | Readiness of a newer source revision or every client version.                                |
| Unverified hosted/consumer state              | An explicit evidence gap with the existing operational owner.                                                                    | A pass inferred from source, a successful build or a previous rollout.                       |

## One revision, independent gates

Use a checkout with exclusive ownership of generated outputs and no active dev
watchers. Record `git rev-parse HEAD` and the tracked diff before verification.
Run these commands sequentially when they share build outputs:

```sh
pnpm check
pnpm factory:check origin/staging
pnpm test:integration
pnpm release:verify
```

`pnpm check` includes Rust, TypeScript format/lint/typecheck/unit tests, the
packed Node/Next.js consumer and production WASM verification. The consumer also
checks browser/read exports and public declaration examples; this is not a
runtime matrix across every supported Node version. CI independently builds
applicable public apps. Dashboard tests run in the normal workspace gate.

The managed integration runner owns unique disposable Compose PostgreSQL,
allocated loopback resources and complete database/server report checks. It also
runs auth and synthetic demo lifecycle tests. Invalid, missing, skipped or
incomplete required reports fail. Synthetic provisioning stays inside that target;
cleanup removes only the owned containers/network and never persistent volumes.
Do not substitute a hosted database, exported target or manual editor session.

`release:verify` tests, builds and packs core/Node, validates that exact pair and
runs the consumer against those files. It does not publish. Negative regression
fixtures reject missing/mismatched tarballs, missing exports/types, workspace
protocols, invalid core dependencies and invalid release refs/dist-tags before
publish inputs are exposed. The [core export disposition](sdk/core-exports.md)
reserves retired fixture symbols for the next paired SDK 0.5.0 release review.

The separate `infrastructure/` workspace is outside root Turbo. Use its pinned
CLI/provider SDK generation and frozen install in a clean fixture with an empty
Pulumi home, local file backend and no provider credentials, then run:

```sh
pnpm --dir infrastructure typecheck
pnpm --dir infrastructure test
```

[Credential-free setup](../infrastructure/README.md#credential-free-ci) describes
the PR job. Provider mocks exercise the resource declarations without a selected
hosted stack, preview or apply. The final review runs these separately even when
an application-only PR legitimately skips provider work. Applicable mock failure,
missing/invalid applicability output or unexpected skip fails the required CI
aggregate. A green unrelated applicability job is not counted as a mock run.

## Memory → Experience → Judgment at the fixture boundary

The [persisted two-session fixture](../apps/server/test/http/two-session-loop.test.ts)
uses the local repository adapter, an accepted deployment manifest and SDK
observations. A serialized handoff carries scope, revision and grant identity;
it does not carry a case transcript. The next invocation retrieves supporting
and contrary cases and a reviewed lesson, then reopens both pinned citations
under current authority and checks their emitting artifact.

The allowed scoped digests become opaque synthetic application inputs to the
[ordinary payment regression](../apps/sample-payments/test/confirmation-link.test.ts).
Application intent fixes its assertions: a matching change may confirm the
original; a different change must remain pending. The intended implementation
passes. The unsafe alternative passes the happy path but fails the same complete
contract on the retrieved contrary case. The classifier does not choose the
expected result. No production application behavior is changed by this test.

The reviewed lesson refers to that concrete test path and survives in the stored
manifest. After revocation, the same scope and pinned handles disclose no case,
event, reference or lesson. Generated-onboarding tests separately cover the full
deployment callback, policy-bound observations, semantic readback and first change
read. Missing binding, bad reference or absent authority cannot turn ingestion
success into fixture readiness.

## Boundaries retained for review

- Automatic hosted GitHub bootstrap writes remain disabled until a verified
  owner/repository association exists. A plan with `pr-not-opened` creates no
  repository files, branch, PR, receipt or read grant. Local `opened` is synthetic.
- Installed observations enforce namespaces and decoded event-byte limits.
  Rate/overhead budgets and physical retention cadence are not implemented as
  per-installation guarantees. Approved retention operations remain separate.
- Coverage requires exact question/receipt scope to resolve a case. Without it,
  compatible input can return an unsupported join, never an inferred rate.
  Caller `observedAt` cannot control the server's maturity or expiry clock.
- Stored coverage/maintenance/release tools require version 2. Older question
  citations may remain inspectable under the current grant but cannot authorize
  a version-2 release selection. Retired shared/captured products are removed.
- The bounded query-cost baseline retains current storage/cache. Larger caps,
  distinct contracts/receipts, concurrency, cold caches or the documented review
  threshold require a new measurement before an architectural change.
  [Measured disposition](question-read-cost.md)
- Actual npm trusted-publisher settings, staged/partial publication, rollout,
  physical cleanup and external consumers require their separate owner and
  approval/evidence. None is inferred or executed by this review.

No new feature roadmap, live traffic, external pilot, manual editor acceptance,
provider mutation, hosted migration or publication is part of this verification.

The Core ordering-session fixture creates an offline importer Git history and reads a reviewed declaration from the successor checkout. Deterministic execution waves represent barriers. Its application oracle rejects both same-account reordering and global serialization, then permits full concurrency under a commutative successor contract. Repeated incident accounts remain one source, and unrelated ordering work receives no match. The paired outcomes demonstrate synthetic repository recall and applicability, without measuring model behavior or elapsed performance.

The Core search-session fixture uses an offline repository with a reverted global normalizer and a reviewed source declaration. A fresh checkout recalls the decision from query-normalization alternatives, while an independent Turkish dotted/dotless-I matrix checks the selected implementation against the legacy index. The rebuilt index and unrelated UI copy receive silence. Denied remote access preserves the repository result. The fixture reports parity when repository tests already select the correct implementation and makes no production claim.

Ordinary recall is measured in the disposable query-cost fixture with three warm reads per workload. The initial local baseline used sparse and duplicate selections plus 16 extra accepted revisions and a no-benefit ticket. Each measured eight Drizzle statements; compact abstention/conflict responses were 66–67 bytes, with warm p50 of 12.65–13.89 ms and observed maxima of 14.00–16.02 ms. These are local fixture observations. The regression statement budget is 16, allowing twice the measured baseline for grant fences; the first-page response budget is 4 KiB. Existing limits select 12 receipts, 32 experience revisions and one first-page decision. Matcher regressions cover 1,000 irrelevant entries, 1,000 copies and 100 revisions, preserving five-result bounds and stable reasons. No-benefit recall performs no event expansion.
