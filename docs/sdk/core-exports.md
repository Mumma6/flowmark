# Core runtime exports and fixture ownership

`@flowmarkdev/core` exposes shared contracts, schemas and reusable pure rules.
Synthetic application walks belong in tests. API use cases own authorization,
stored evidence selection and release assessment; core does not orchestrate them.

## Retired fixture exports

The hardening cleanup removes these named exports from core's root module:

| Symbol                                                   | Repository evidence                                                                                           | Disposition                                                                                                                                                             |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `exerciseWarehouseLifecycle`                             | Only called by the warehouse rules unit.                                                                      | Move the synthetic walk to `packages/core/test/fixtures/warehouse-lifecycle.ts`; exclude it from package output.                                                        |
| `evaluateRelease`                                        | Called only by synthetic fixtures and its own unit tests.                                                     | Remove the caller-labelled release simulation. The production implementation is API-owned `evaluateReleaseChange`, exposed through version 2 of MCP `evaluate_release`. |
| `ReleaseEvaluationInputSchema`, `ReleaseEvaluationInput` | The stored API reused only the test-path and guarantee validators. No runtime consumes the full legacy input. | Keep those identical constraints in `StoredReleaseEvaluationSchema`; remove the obsolete input and API re-export.                                                       |

Core's package entry points and the Node, Next.js, browser and read SDK entry
points remain unchanged. `classifyReceiptCohort` remains a supported shared rule:
its production consumers are stored release assessment and the persistence-owned
behavior comparison query. Coverage, question maintenance and observation repair
retain their existing API callers and unit tests.

`planEvidenceReview` and its input schema remain as a reusable pure review-text
contract, exercised by their dedicated unit and the warehouse fixture. Their only
repository callers are tests. The function assembles intent, regression test,
contrary case and limitations and suppresses protected text; it does not read or
authorize runtime evidence. Keeping this offline formatting rule does not keep a
second implementation of stored release assessment. External consumers remain
unknown; this cleanup does not remove that existing named contract.

The warehouse unit still exercises its vocabulary, repair, maintenance, coverage
and review. It does not simulate an authoritative release verdict. API tests
exercise release selection, citation/grant failures, receipt cohorts, missing
population, server-owned maturity and input validation. Stored reads continue to
withhold rates and a conclusive verdict without an independently compatible
population. A caller's `business`, `access` or `maturity` label cannot establish
those facts. No second production release evaluator is kept solely for a fixture.

## Compatibility and publication decision

The repository's last documented SDK publication is core/Node 0.4.1 from revision
`b669ad644ab6323e51ef762c95dd2ef95d77cf1f` on 17 November 2026. Neither retired core
module exists at that source revision. Git history first adds the release
simulation and warehouse walk on 23 November 2026 (`1f46dad` and `a2488b1`). This
establishes their absence from that documented release, not the state of every
registry version or installed consumer. External use remains unknown; no registry
or external consumer verification was performed for this cleanup.

The cleanup decision proposed for review is to remove this fixture surface without a
compatibility shim. Preserve the supported package entry points and runtime
contracts. Include the named removals in the **next paired SDK 0.5.0 release**
notes and version review; do not ship this source change as a 0.4.x patch. This
PR does not bump versions, create a tag or publish packages. Every publication
still requires separate approval and [paired artifact verification](releases.md).
Consumers of an unrecorded/source-only fixture export must migrate to their own
test orchestration; release evidence comes from the authorized stored API.

## Private auth proposal retirement

`@flowmark/auth` is private. Its obsolete dependency proposal, the unused
`AGENT_ACCESS_PROTOCOL_CONTRACT` proposal metadata and deferred editor-pilot list
are removed without a public SDK compatibility shim. The proposal's old package
versions, six-tool count and absent-table assertions are historical facts, not
runtime policy. ADRs 0007 and 0008 retain the decisions.

Current executable contracts remain in provider/discovery tests, signed OAuth and
project-grant integration tests, proxy tests and MCP registration/schema parity
tests. Runtime scope, tool inventories, query/execution limits and route/native-loopback
mapping keep their current consumers. Other policy declarations remain unchanged;
their metadata alone is not evidence that a grant is enforced. Signed provider
and project-grant tests exercise that authority boundary. Automated fixtures and
integration tests remain the verification path; no manual editor acceptance gate
is introduced.
