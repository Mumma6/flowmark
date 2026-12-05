# Implementation status

Source inventory reviewed against staging `6479b7a94b14534f50a884a39d88819d5e0e7251`
on 1 December 2026, plus the test/documentation changes in the accompanying PR.
This describes the [implemented product contract](product.md), not a deployed
revision or the contents of an already published SDK. The PR records the exact
verification SHA and outcomes under the [hardening verification contract](hardening-verification.md).
Hosted rollout, npm publication and historical client records remain separate.

## Implemented foundation

| Capability                                                                                                                        | Source owner and authoritative guide                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node, Next.js and browser SDK; typed definitions, outcomes, reports, progress, operations, retries, continuation and expectations | `packages/sdk`, `packages/core`; [SDK](../packages/sdk/README.md), [contracts](./sdk/result-contract.md), [expectations](./sdk/expectations.md)                     |
| Studio connections, evidence inspector, citations and coverage exceptions                                                         | `apps/dashboard/features`; [Studio](../apps/dashboard/README.md)                                                                                                    |
| Reviewed code-owned result revisions and search-field imports                                                                     | API result-declarations feature; [definition imports](./definition-imports.md)                                                                                      |
| Linked execution comparisons                                                                                                      | API workflow use cases, DB query owners; [comparisons](./linked-process-comparisons.md)                                                                             |
| Fixed project owner and diagnostic viewers                                                                                        | API project-sharing feature; [sharing](./project-sharing.md)                                                                                                        |
| Account recovery, optional email verification, password/session controls and verified email changes                               | `packages/auth`, API account features; [auth boundary](./auth-perimeter.md), [account security](./account-security.md), [email changes](./account-email-changes.md) |
| Bounded account/project exports, erasure fencing and resumable deletion                                                           | API lifecycle/export features and DB stores; [exports](./data-exports.md), [lifecycle](./data-lifecycle.md)                                                         |
| Delegated OAuth discovery, project grants, refresh/revocation and bounded read-only MCP tools                                     | `packages/auth`, `packages/mcp`, server adapters; [MCP](../packages/mcp/README.md), [security audit](./agent-access-security-audit.md)                              |
| Ordinary TypeScript public read client and standalone query-to-view example                                                       | `@flowmarkdev/node/read`, server `/v1/read/run` and `/v1/read/period`; [run reads](./sdk/public-run-read.md), [period reads](./sdk/public-period-read.md)           |
| Supplied-data portable view and one locally tested MCP Apps reference-host boundary                                               | `packages/evidence-view`; [compatibility](../examples/portable-evidence/COMPATIBILITY.md)                                                                           |
| Deterministic operation summaries, percentiles, peer comparison and cycle detection                                               | Rust `crates/flowmark-engine`, TypeScript `packages/engine`; [Engine](./engine.md)                                                                                  |
| Local contributor path, synthetic examples, help and session-expiry recovery                                                      | [Contributing](../CONTRIBUTING.md), [examples](../examples/README.md), [troubleshooting](../apps/docs/content/docs/troubleshooting.md)                              |

These capabilities preserve application-owned execution. Completion is reported
telemetry, not verified business correctness. Missing terminal evidence proves
neither activity nor failure. Related/linked samples are not a complete conversion
funnel, and release associations do not establish causality.

## Explicit deferrals and limitations

- Historical client records describe only their stated versions and revisions.
  They do not certify every current commercial client. Automated HTTP, OAuth,
  SDK consumer and local host fixtures are the hardening acceptance path;
  manual editor sessions or external pilots are not acceptance gates.
- Broad whole-product accessibility, assistive-technology, reduced-motion and
  design acceptance is deferred. Targeted browser checks do not certify the
  entire product. Concrete functional/accessibility bugs remain actionable.
- Installed bound-observation acceptance enforces namespace and decoded event-byte
  limits. Collection rate, overhead and retention settings are declared budgets,
  not per-installation runtime limiters or physical expiry guarantees. Scheduled
  cleanup requires separate approved operations and environment evidence.
  Exported copies cannot be recalled. [Enforcement boundaries](runtime-memory.md#repository-and-environment-installation-under-policy)
- Source permission and lifecycle tests do not establish a completed hosted
  rollout, privacy/legal acceptance, backup restore or incident rehearsal.
- Optional MFA is not part of this implemented foundation.

## Operational follow-ups

Before exposing the relevant capability, record its exact deployed revision,
configuration and migration state through the existing [rollout](./migrations.md)
and [release](./releases.md) workflows. Preserve separate approval for hosted
operations and every npm publish.

Remaining records include email plan/quota/cost and bounce/complaint monitoring;
operator/privacy disclosures and rights/incident/backup procedures; and approved
physical retention operations. These are separate operational records, not new
manual editor acceptance gates. MCP itself is not behind an environment flag.

## More recent implemented work

- Agent-guided setup preserves the quick ingestion check, then walks through a generated deployment callback and a versioned question with expected, look-alike and missing-link cases. The packed consumer compiles the generated helper; the persisted fixture verifies the first authorized change read. Successful disposable readback is fixture readiness. [Served guide](../apps/server/src/instrumentation-guide.ts)
- Code-owned result definitions and artifact mappings distinguish source suggestions from recorded examples. Retired Studio analytics and handoff presentation are not current destinations. [Definitions](definition-imports.md)
- A local compatibility probe compared explicit operation, selected dependency signals and trace references. The explicit operation already explained the primary provider failure. General automatic collection remains unshipped. [Probe results](sdk/capture-compatibility-probe.md)

## Runtime context for coding agents

Diagnostic agents can use `find_executions` and `explain_execution` to retrieve
scoped runtime cases with observations and delayed settlements. See the
[versioned tool contract](decisions/0021-runtime-execution-reads.md).
`context_for_change` retrieves bounded candidates and cases from deployment
receipts for an explicit repository and time window. Ticket and plan matching
use lexical hints. `compare_behavior` compares retained run counts and
matching cases across two deployment windows with compatible behavior revisions.
The existing MCP investigation tools remain available. `discover_boundaries`
reconciles source registrations with stored deployment receipts and an
independent inventory. It reports where a fact can first be attested and does
not read executions.

`propose_observation_repair` reads the gap from stored question evidence and rejects a caller-supplied gap. From that stored gap it proposes the smallest in-policy change: reuse a trusted event, repair a mapping, add a permitted reference, or add one typed observation. A denied read, immature traffic or a restricted field adds no capture. The proposal stays on one branch and does not merge itself. Production evidence stays pending.

`assess_coverage` accepts an application-owned population and reads stored observations for one question, release, environment and window. Caller discovery, readiness and delivery claims are rejected. Discovery and fixture readiness stay `unknown` because those checks are not persisted on the coverage read. The read returns a sealed Studio handoff of scope and time only. That handoff is computed, not saved, and recording stays a separate owner action. The join counts each logical case once and withholds a rate when the counter, sampling, support or join cannot support one. Eligible production traffic is not a CI gate.

An [engineering experience](runtime-memory.md#engineering-experience) is a repository declaration for one reviewed decision. It keeps observations, interpretations, intent, and advice separate, and it does not extend the receipt or confirmation predicates. Hosted projection omits paths, citation handles, and unpublished accounts. Manifests carry an experience identity and digest. Version 1 of context_for_change supports an optional decision request through API and MCP. It rechecks active binding access, matches exact declaration bytes to accepted digests and returns one supported alternative or investigation lead. Clients omitting decision retain the ordinary response.

The [judgment comparison](runtime-memory.md#judgment-comparison) is a test oracle for payments, ledger ordering and search. Both arms see the same ticket and repository. Gold labels stay out of that inquiry. A correct baseline counts as parity, and recalling every offered experience does not count as a better decision. It does not measure a model.

[Repository evidence](runtime-memory.md#repository-evidence) reads a local checkout. A revert, its subject, a test, and an uncorroborated note stay distinct, and copied account files share one origin. Incident text is cited testimony. It is not fetched from a host and it does not set collection policy.

An [experience proposal](runtime-memory.md#experience-proposal) drafts one local, unreviewed declaration from those sources. Advice requires an author-reported test result that ties the failed and passing alternatives to the same decision and source records. An unsupported cause stays a hypothesis, and a note that changes no decision is not admitted. Policy approval is not inferred.

A [manifest experience](runtime-memory.md#experience-in-a-manifest) carries only the reviewed id, revision, logical id and content digest. Old manifests stay verifiable. A draft is not deployment guidance, and a receipt cannot turn a mismatched digest or revision into a reviewed claim.

The API can read the safe experience projection from accepted receipts for an exact repository, service, environment and binding under the current project grant. It retains split and rollback provenance and reports missing, truncated and conflicting support. [Deployed experience read](runtime-memory.md#experience-in-a-manifest)

`maintain_questions` re-evaluates that question from the stored installation, manifests and observations when source, deployment or traffic changes. A traffic trigger may include the independent population. A moved probe keeps its meaning. A semantic split records the next revision and leaves earlier cases on the previous meaning. The repair is a proposal. It does not open a branch. A wait, insufficient authority, revocation or expired support opens no instrumentation. Fixture readback restores readiness. Only eligible observations on the repaired deployment restore live answerability. The fresh read contains no earlier transcript.

Review carries the decision, the intended guarantee, the ordinary regression test, one citation, a contrary case and any missing evidence. Protected payloads and identifiers stay out of the pull request. A reviewer reopens a citation under that reviewer's own grant. An expired or denied citation states the limitation and includes no case. The booking reschedule fixture is synthetic: deduplicating by the logical change yields one suppression, two intents and two acceptances, and recipient delivery stays unknown. Deduplicating by the envelope or the booking reference fails that guarantee. Test expectations come from the application intent, including a test that asserts the opposite of an observed bug.

[`evaluate_release` version 2](runtime-memory.md#stored-release-evaluation) reopens a sealed question-case citation with the current grant, matches its versioned question contract and emitting artifact, and reads supporting and contrary predicate cases from selected deployment receipts. Older handles and ordinary run citations remain inspectable in Studio but do not unlock release selection. Cases retain their emitting artifact, including rollback and mixed traffic. A contrary case remains visible when the population is unknown. This read withholds a rate. A missing, expired or unauthorized citation yields no examples.

Connected repositories can check a versioned receipt question in CI against
three persisted fixture executions. The API checks an authorized deployment
mapping, scoped change links and the rollback control. [Fixture readiness](runtime-memory.md#check-a-repository-owned-runtime-question)

Project owners can connect a GitHub repository and Node environment under
explicit field, retention and overhead policy via Studio and
`repositoryInstallation` procedures, receive a scoped deployment token and
deterministic bootstrap PR plan, handle signed installation webhooks at
`POST /v1/installations/github`, and verify disposable readback with a separate
diagnostic read identity. The runtime returns bootstrap files with
`pr-not-opened`, including when GitHub App credentials are present. Automatic
repository writes await a verified association between the Flowmark owner and
GitHub installation. The local adapter's opened PR remains synthetic fixture
evidence. The returned plan includes the Cursor planning/review rule and a marked
repository instruction for the team to apply through its review workflow.
[Repository installation](runtime-memory.md#repository-and-environment-installation-under-policy)

## Persisted loop

The [two-session fixture](../apps/server/test/http/two-session-loop.test.ts) is the deterministic loop. It is a fixture, not production traffic. The first session gets `opened` from the local repository adapter, receives a repair for a missing confirmation link from stored evidence, and reads the linked, other-change and unlinked confirmations back from PostgreSQL. A second invocation receives a serialized scope/grant handoff and retrieves the supporting case, contrary case and applicable reviewed lesson from stored evidence, without a case transcript. Authorized pinned references become opaque synthetic inputs to the [ordinary payment regression](../apps/sample-payments/test/confirmation-link.test.ts). Both candidate implementations pass the happy path; the intended linked implementation passes the complete contract and the unsafe unlinked alternative fails on the recovered contrary case. Expected outcomes come from application intent, not the classifier or historical frequency. The same read after the grant is revoked returns no case body, citation or lesson statement. Release evaluation and coverage in that test reject a caller-supplied resolution.

The [warehouse rules unit](../packages/core/test/independent-lifecycle.test.ts) checks pure coverage, maintenance, repair and review rules. Release assessment is tested through the API-owned stored-evidence path; the warehouse orchestration is test-only. It does not install a repository, persist a run or start a second session.

Historical manual sample-payment records remain separate. This acceptance uses no live traffic, external pilot or manual editor. Two fixture invocations are not a claim that two commercial coding clients were exercised.

`discover_boundaries` is implemented. It reconciles supplied source registrations with stored receipts and an optional inventory. Studio exposes connections and policy, the evidence inspector, and coverage exceptions. Insights, overview and attention routes redirect to coverage. Retired saved/shared/capture object selectors return not found. See [the product surfaces](product.md) and [coverage](runtime-memory.md).

The unused saved/shared investigation, captured-evidence and business-reader products, their API routers and database tables are removed by [ADR 0022](decisions/0022-retire-unused-evidence-products.md). Their former feature suites are replaced by retirement/migration regression tests; current authority and agent-loop suites remain.

## Source and package cleanup

Saved/shared investigations, captured-evidence objects, business-reader admission
and their tables are retired; current run/citation reads still use the viewer's
authority. Unused Studio analytics/journey/process-health surfaces are removed.
Synthetic warehouse orchestration is test-only. The older caller-labelled pure
release evaluator and auth dependency proposal metadata are removed.
[Core export and next-release disposition](sdk/core-exports.md)

Infrastructure has an independent credential-free typecheck/mock gate. The SDK
publication workflow verifies the exact paired tarballs and automated consumer
before either upload. Neither gate authorizes infrastructure mutation or npm
publication. [Verification commands and evidence boundaries](hardening-verification.md)
