# Runtime memory and coverage contract

This is the target domain and verification contract. Existing run and event contracts are described in [architecture](architecture.md). Storage may evolve within those boundaries.

## What is retained

| Record             | Identity and minimum fields                                                                                                                                                                 | Interpretation                                                                                                                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deployment         | Project, environment binding, repository/service ID, artifact digest, build revision, manifest digest and deployment interval or instance identity                                          | Several versions can serve concurrently. Rollback reactivates an artifact. A Git SHA or an SDK release string alone cannot establish deployment.                                                        |
| Behavior revision  | Stable behavior ID, versioned meaning and permitted fields, source sites with symbol/relative locator, stable probe IDs and supported runtime questions                                     | A file move may preserve meaning. A semantic split or changed unit gets a new revision. Dynamic or generated sites can be unresolved.                                                                   |
| Observation        | Project, behavior revision if known, workflow/run, attempt/operation, unique event ID, source channel, occurrence and receipt times, artifact/probe if known, typed decision or disposition | Technical completion, handled failure, business result, progress and later confirmation stay independent. A retry of delivery deduplicates by event identity. A new application attempt stays distinct. |
| Reference and link | Namespace and kind (entity, logical change, envelope, attempt or receipt), scoped opaque value, explicit edge kind and provenance                                                           | Two changes on one booking are distinct. Shared entity or timing permits lookup only. Explicit links support following an async boundary. Preserve partial order, forks, ambiguity and unlinked work.   |
| Evidence selection | Scope, exact window, definition versions, conditions, sampling, count method, observation time and authorized case handles                                                                  | Distinguish observed facts, application reports, source inferences and hypotheses. Known loss, missing fields, late records and expired support travel with the answer.                                 |

Capture selected operation codes and outcomes at the boundary that can attest them. Reuse a committed outbox event to report a committed move. An HTTP 202 supports acceptance. A later partner receipt supports acknowledgment. Recipient delivery requires its own source. Filter at origin using an allowlist and cardinality, byte and latency budgets. Default capture excludes credentials, headers, payloads, raw queries, arbitrary attributes and customer text. Namespace any linkable identifier per project and restrict its readers. A scoped HMAC can support exact equality where policy permits. Enforce expiry, erasure and revocation for mappings, citations and derived selections as well as the underlying events.

## Runtime Memory Coverage

The unit is a **versioned question about consequential behavior in a defined environment, artifact and eligible population**. For example, “Can an agent distinguish one redelivery from a second legitimate reschedule?” The identity and policy of the question must survive its probe being renamed or broken.

| Measurement            | Inputs and result                                                                                                                                                                                    | Example states                                                                               |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Discovery              | Reconcile versioned source registrations with independent deployed entry points, jobs, queues and domain events. Record scope, adapter support, observation time and exclusions.                     | matched, source only, deployed only, unsupported, explicitly excluded                        |
| Readiness              | Question revision, importance, eligibility predicate, required facts/links, meaning, test fixture, expected answer, counterexample, tested artifact/manifest, persisted readback and policy checks.  | verified, missing, stale, failed, excluded with rationale                                    |
| Observed answerability | Same question on a deployed artifact, observation window, maturity delay, independent denominator identity, scoped distinct eligible cases, resolved cases, unknowns, drops, sampling and freshness. | observed, partial, waiting for eligible traffic, unknown population, known loss, unsupported |

Count each eligible logical case once. Compute the numerator by joining resolved admissible cases to the same eligible population. An independent scoped outbox containing 200 mature distinct changes and evidence answering 192 gives 192/200 with eight unresolved. A sampled collector with 192 examples and no independent counter gives 192 retained examples and an unknown rate. Incompatible revisions, biased sampling, overlapping cohorts or a missing population key can invalidate a comparison. Zero independently observed eligible cases means waiting. Missing or stale counters mean unknown. Keep low-volume critical questions visible and give each exclusion an owner and reason. Dropping a question or changing a denominator appears in the PR diff.

`discover_boundaries` performs the discovery row. It reconciles at most 24 source registrations with deployment receipts and an independent inventory, including a renamed route, a deployed-only worker, an ambiguous event, an inaccessible service and an already sufficient signal. It does not read a telemetry feed, so an unexercised path has no observed case.

`assess_coverage` returns discovery, fixture readiness and observed answerability separately for one question. It joins an independent population of at most 200 cases to project-scoped evidence and counts each logical case once. A missing counter, changed sample, expired question or unsupported join does not become a rate. Production traffic is not a merge gate.

## Engineering experience

A reviewed engineering experience is a versioned repository declaration. It records one decision, its alternatives, where it applies, and four separate roles: an observation, an interpretation, the required intent, and optional advice. Existing receipt and confirmation predicates stay exact validators for those relations. An experience does not add a domain predicate. A runtime lesson can be mapped onto the declaration; the mapping keeps the lesson statement out of the new record.

A hypothesis may explain an observation, including a Git revert whose motivation is not independently supported. Advice can cite only an interpretation established by a test, a verified fixture, or a citation. Repository history alone remains unverified. Two interpretations may read the same observation differently. The declaration rejects an unknown role, overlapping applicability, an unsafe or incident path, a revision identity that disagrees with the declaration, and an established finding without that support.

Build manifests can carry a digest and identity for the declaration. MCP supports optional decision recall through context_for_change. Studio continues to inspect authorized case citations and coverage gaps. A hosted projection contains identifiers, decision cues, applicability, support classes, interpretation status, and the advice alternative. It omits source paths, citation handles, interpretation accounts, and investigation procedures. Those stay with the repository copy. A citation handle is omitted from both projections.

## Judgment comparison

Acceptance of a later recall change uses a fixed, versioned corpus for payments, ledger ordering and search. Each held-out case has a ticket, a repository scope, alternatives with different consequences, and an independent expected outcome. A tuning case is stored separately and is not an acceptance case. A correction to a gold case has to name that case and give a reason. The current corpus has no corrections.

The inquiry given to both arms is only the ticket and repository. Gold ids, the expected patch, the historical choice and future observations stay in the oracle. The two arms receive equal copies and do not share process state. Experience is withheld from the baseline and available to the assisted arm.

The report records parity, an improved decision, valid silence, a miss, a regression or false confidence, plus inaccurate recall, missed relevant experiences, added disclosure and preparation cost. A reader that recalls a distractor fails even when it chooses the expected alternative. A reader that always chooses the historically successful patch fails when that patch is no longer the expected outcome. A baseline that already chooses the expected outcome is parity, not an improvement. These fixtures show what the interface can distinguish. They do not measure a model.

## Repository evidence

A local checkout can attribute a reverted change, the revert's stated subject, a test file, and an unresolved note as different kinds of evidence. Identical copies of one account share one content origin. A supplied incident or pull-request excerpt is cited testimony and stays uncorroborated. The resolver does not fetch remotes, does not run commands found in repository prose, and does not turn that prose into collection policy. A missing revision, a deleted or renamed path, a path that escapes the checkout, or an inaccessible incident is reported and is not filled in.

## Experience proposal

A repository agent can draft one experience from those attributed sources. To include advice, the author reports which alternative failed and which passed the same test. The result must match the decision, the reverted source, and the test source at its recorded path and revision. The proposal names both sources and recommends the reported passing alternative. With only a test file or a mismatched report, the draft keeps the cause as a hypothesis and omits advice. A note that changes no decision is not admitted. The same draft produces the same entry, so a second review does not create a duplicate. An investigation can stop without promotion. Customer approval of collection policy is not inferred, and the proposal stays unreviewed until the repository accepts it.

## Experience in a manifest

A manifest can carry a reviewed experience as an id, revision, logical id and content digest. It does not carry paths, accounts or policy. A legacy lesson and an experience with the same logical id are one item when their revisions agree, and a conflict fails. A local unreviewed draft is not deployment guidance. A reviewed source file can be used in the checkout without a receipt. A deployment receipt attests that an artifact carried that digest. A receipt for a different repository, artifact digest, revision or content digest does not upgrade the claim, and a receipt does not prove that a pull request was reviewed.

The API's `readDeployedExperiences` checks the current project reader and selects accepted receipts for one repository, service, environment and deployment binding. It accepts up to 12 explicit deployment IDs or considers the 12 most recently received in that scope. A revoked repository installation hides that binding's receipts on this read. A missing grant is unauthorized. An unavailable binding or receipt yields no protected evidence and does not disclose whether the scope exists elsewhere.

The response carries up to 32 logical experience revisions with the deployment ID, artifact and manifest digests, source revision and receipt time for each carrier. Repeated deployments of the same revision share an entry. Split deployments and rollbacks keep their receipt identities. A receipt with no experience, a requested receipt that could not be joined, either bound being reached, and conflicting content for one logical revision are reported as limitations. Conflicting revisions are omitted. Receipt time orders the read and gives no serving interval. The response carries only manifest projection and receipt provenance. Applicability, advice and drilldowns are separate from this read.

## Decision matching

Core ranks reviewed decision cues against the current repository, affected behavior, alternatives and known provider or contract. The same candidate shape accepts cues from repository and authorized hosted projections. A receipt that supplies only an identity and digest cannot supply decision cues. In the API, a resolved path, rename or symbol can establish the affected behavior without requiring that the current patch touch the original experience file.

A shared choice requires an exact decision anchor or independent cues for two alternatives and the same affected behavior. Missing scope or a single shared alternative can produce a qualified lead. An incompatible contract or lexical similarity alone produces no candidate. Results are capped at five and ties are reported. Matching supplies candidates for an applicability check.

## Verification and maintenance

The Core applicability evaluator checks a reviewed experience lineage against the revisions selected for a checkout or exact artifacts. Provider, behavior, contract and declared conditions must be established when required. An unknown condition leaves an investigation lead. A challenge to an assumption is reported separately from a finding that contradicts the advice's named interpretation. Verified support is supplied by the owning test, fixture, or authorized evidence read. Expiry and missing fresh traffic remain explicit.

A narrowed successor adds a condition or restricts a scope field and keeps earlier revisions in history. Retirement suppresses advice for the selected scope. A rollback can select its earlier revision explicitly. Overlapping selected revisions, broken lineage, and divergent content for one revision withhold advice. Receipt order and agent agreement do not determine applicability.

1. **PR.** Diff the inventory, question contracts, mappings and field policy. Exercise the actual emitter, delivery and authorized read path on a local fixture. Test an expected case and a discriminating counterexample, including rollback, redelivery or late confirmation where relevant. A critical applicable question with failed or stale readiness can fail CI. Production traffic is never a pre-merge requirement.
2. **Deployment.** Bind the manifest to the deployed artifact and routing environment. Split mixed artifacts. Start the maturity window from eligible work. A passed staging fixture remains staging evidence.
3. **Runtime.** Reconcile independent activity with evidence. Delay conclusions until the window matures. A queue reporting completed work with repeatedly missing joins is a capture gap. A provider with no delivery receipts is an unsupported question.
4. **Repair.** Record the question, affected site, observed symptom and smallest useful change. Deduplicate proposals by repo, behavior, question and failing revision. Attach the fix and its test to the open feature PR when applicable, otherwise open one scoped repair PR. Suppress repeats while open and re-evaluate after merge and deploy. Only fixture readback establishes restored readiness. Only eligible live cases establish restored observed answerability. `maintain_questions` applies that decision to one question: a moved probe keeps its meaning, a semantic split records the next revision, and a wait, missing grant or expired case opens no instrumentation.
5. **Presentation.** MCP returns the three results independently with reason codes, revision, count units and citations. Studio renders the same response with labels, last observation and repair link. Rechecking after expiry, late arrival or revocation can change what the viewer can establish.

### Stored question maintenance

`maintain_questions` version 2 resolves the named installation and deployment
receipts under the current diagnostic grant. Pass the repository's question
declaration and the previous declaration and receipt when comparing a change
in predicate. A source trigger must match the selected manifest revision, and
a deployment trigger must match the selected receipt. With a traffic trigger,
supply the independent population and its window.

Moving a probe while preserving its identity and behavior revision preserves
the question. A semantic split returns the next question revision and keeps
prior observations on their original meaning. An optional fixture selection
is checked against authorized stored runs from the same build, under the
installed field policy. Without a fixture selection, readiness is unknown.

The authorized coverage read supplies answerability. A mature window with a
stored missing-link diagnosis can yield a stable repair proposal. The tool
does not open a branch or attach changes to a pull request whose current
state it cannot verify. Missing authority, expired support and immature
traffic block repair. Version 1 inputs containing verdicts are unsupported.

### Build artifact manifest

See also the [repository-owned question check](#check-a-repository-owned-runtime-question) for verifying these mappings with fixture events.

The version 1 manifest records a repository, full Git revision, SHA-256 digest
of the built file and up to 1,024 declared probes. Keep the probe and behavior
IDs when moving code. Update the behavior revision when its meaning changes.
Mark generated locations and list candidate paths and symbols when the source
location is ambiguous.

Build the core package, then produce the manifest alongside the build artifact.
The booking fixture provides an example declaration file.

```sh
pnpm --filter @flowmarkdev/core build
node scripts/build-artifact-manifest.mjs path/to/built-file \
  examples/booking-redelivery-probes.json "$(git rev-parse HEAD)" > artifact-manifest.json
```

The manifest describes the build. Deployment identity requires a separate
trusted receipt.

### Deployment receipts

A project owner uses the Studio API mutation `project.rotateDeploymentBinding`
to create or rotate a credential scoped to a project, repository, service and
environment. Store the returned token in the secret store of the deployment
system that can attest which artifact it deployed. Rotating the token keeps
the binding ID and its receipt history. The system stores a hash of the token.

### Repository and environment installation under policy

A project owner connects a GitHub repository and Node runtime to a project and
environment from Studio (`Connect`) or via `repositoryInstallation.connect`.
Connecting binds four authorities separately:

- **Repository PR writer**: narrow `contents:write`, `pullRequests:write` and
  `metadata:read` permissions on the selected repository only. Merge and
  repository administration permissions are rejected.
- **Deployment attestation**: reuses the project's scoped deployment binding
  (`FLOWMARK_DEPLOYMENT_TOKEN`, stored hashed and revealed once at creation).
- **Ingestion**: ordinary server write key (`FLOWMARK_API_KEY`) scoped to the
  project; kept out of bootstrap PR files and chat.
- **Diagnostic reads**: separate delegated OAuth/API read identity used to
  verify disposable readback (`repositoryInstallation.verifyDisposableReadback`).

Each installation declares explicit collection policy: allowed reference
namespaces (`kind:namespace`), retention window (1–90 days), max event byte
budget, overhead budget (1–100 ms), rate budget, and `allowRawPayloads: false`.

Policy fields have different enforcement boundaries:

| Field                     | Current behavior                                                                                                                                                                                                                  |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `allowedNamespaces`       | At acceptance, every reference on a server observation targeting an installed binding must match both kind and namespace. The SDK filters at origin too.                                                                          |
| `maxEventBytes`           | Acceptance checks the UTF-8 JSON byte size of the decoded workflow event, including its ordinary fields, against the current installation limit. The existing global HTTP envelope limit also applies.                            |
| `allowRawPayloads: false` | The emitter sends scoped HMAC digests, never raw reference values. Installed observations must match the closed observation shape. This is not a general redaction guarantee for application-owned ordinary telemetry properties. |
| `maxOverheadMs`           | A declared measurement budget; no per-installation runtime limiter or latency guarantee. Measure emitter overhead in the application's fixture.                                                                                   |
| `maxEventsPerMinute`      | A declared collection budget; no per-installation rate enforcement. Existing ingress and browser quotas retain their own scope.                                                                                                   |
| `retentionDays`           | A declared intended window. Per-installation scheduled physical cleanup remains deferred; it is not an expiry or deletion guarantee. Existing read grants, citation expiry and explicit erasure retain their own boundaries.      |

Pending-verification installations accept permitted observations so verification
can run. Acceptance holds a shared installation lock through persistence;
revocation refuses subsequent observations for that binding, and reconnect's
current policy governs subsequent acceptance. Accepted historical evidence is
not reclassified by a policy edit. A duplicate accepted envelope acknowledges
its original outcome rather than admitting new data. Standalone deployment
bindings without an installation policy and legacy unbound telemetry retain
their existing behavior. Browser observations cannot attest bound evidence.
Policy violations keep the existing invalid-input response class and persist no
observation; rejected delivery must be inspected through SDK diagnostics.

An enabled `createRuntimeObservationEmitter` with a short/missing key, invalid
namespace configuration or an explicitly incomplete probe reports a bounded
`FlowmarkObservationError` through the client's instrumentation callback,
`deliveryHealth()` and explicit `flush()`/`shutdown()`. Invalid supplied reference values
and invalid loss counts also produce diagnostics. An absent probe retains
supported unbound emission; `enabled: false` is an intentional silent no-op.
Generated service helpers keep missing required deployment configuration visible
instead of silently disabling capture. Diagnostics contain no key or raw
reference, and callback failure does not replace the application's result or
original error.

Valid reference-free observations remain recordable as counterexamples of a
missing link; an empty reference list is not itself a capture failure.
A reference-free deployment marker can bind an ordinary run, but cannot alone
verify a semantic probe. Disposable readback requires a nonempty permitted
reference and rejects reported capture loss. Supply `requiredReference` to
`verifyDisposableReadback` to require the exact kind, namespace and digest from
the reviewed fixture; a different reference cannot satisfy that check. Omitting
it preserves existing callers that verify any permitted nonempty reference.
The returned verified event IDs exclude reference-free markers.

Reconnecting creates a new internal installation generation and atomically
rotates the deployment attestation token. It clears current verification, PR
references and coverage assessments, and revokes the previously linked delegated
OAuth grant family. Independently issued credentials retain their authority;
the prior agent may need fresh OAuth authorization. Historical deployment
receipts, observations and webhook replay protection remain intact.
Verification, PR and coverage writes captured before reconnect or revocation
cannot publish results into the current installation state.

The deployment token is returned only after commit and is revealed once. If a
connect response is lost, reconnect again to obtain a fresh token and install
that token in the application; each successful retry invalidates the previous
deployment token. A failed transaction preserves the previous binding and
installation state. The additive generation migration assigns existing
installations a generation without changing their retained evidence.

The deterministic bootstrap PR plan (`flowmark/connect-<service>-<env>`) adds
`.flowmark/install.json`, a policy-checked Node helper, manifest script,
disposable test, a Cursor planning/review rule and a marked merge operation for `AGENTS.md`. `AGENTS.md` is deliberately
absent from the replacement-file list. Read its current content at the reviewed
target revision, then add or replace only the Flowmark markers; retain all other
text, including whitespace. An absent file may be created. A read/decode failure
or ambiguous markers must stop the write. Use a conditional revision check,
reread after conflicts and skip unchanged content. A supplied instruction preview
is not permission to replace the file. Repeating the install replaces only that
section and leaves the rest of the file in place. Cursor is the host whose rule actually runs. Other hosts
keep the instruction and record the read as unavailable.

`repositoryInstallation.prepareBootstrapPr` returns `pr-not-opened` and the
bootstrap files for the team to review and apply in its normal repository workflow.
Automatic GitHub writes are disabled until a verified association binds the
Flowmark owner, project, GitHub installation and repository. App credentials,
caller-supplied installation IDs, claimed permissions and signed webhooks cannot
establish that association. The runtime mints no installation token and makes no
outbound provider request. Existing stored installations have the same restriction.
A future verified connection flow requires a separate reviewed design.

The local fixture adapter can simulate `opened` and persist its synthetic pull
request. Studio shows a branch only when an adapter actually returned an opened
result. The normalized local fixture handler, like native webhooks, acknowledges
lifecycle input only; neither accepting nor deduplicating a delivery starts
bootstrap work or proves its completion. It is not the public HTTP webhook
protocol. Retrieve files or explicitly repeat interrupted bootstrap work through
owner-authorized `prepareBootstrapPr`.

An explicit repeat captures the current installation generation, rechecks owner
authority and reconciles the deterministic branch and existing provider PR.
Provider adapters must revalidate current authority at safe mutation boundaries
and before confirming completion. Final PR recording requires both the current owner and the captured
non-revoked generation in its database transaction. Interrupted work cannot publish stale completion after
revocation or reconnect. A provider-confirmed PR whose final recording failed can
be reconciled on repeat without duplicate branches or unchanged commits; receipts
are not a work queue. A failed attempt does not prove that provider resources
are absent: accepted side effects are reconciled by an explicit repeat, not
automatically rolled back. `opened` requires confirmation and final recording;
an unconfigured host returns `pr-not-opened` with the safe file/merge plan.
These phase-failure guarantees are exercised with the local
provider fixture. Actual GitHub writes remain disabled under the authority
boundary above. There is no automatic retry scheduler or background worker.

Before eligible traffic arrives, cold-start status explicitly distinguishes
`pending-deployment-receipt` (waiting for the first deployment attestation) from
`pending-eligible-traffic` (bootstrap readback verified, waiting for live
traffic).

`POST /v1/installations/github` authenticates the original body bytes (up to
64 KiB) using HMAC-SHA256 `x-hub-signature-256`, before UTF-8 and JSON decoding.
It requires `x-github-event` and `x-github-delivery`. The [GitHub payload contract](https://docs.github.com/en/webhooks/webhook-events-and-payloads#installation) supplies the native shapes. Supported events are
`installation` (`created`, `deleted`, `suspend`) and
`installation_repositories` (`added`, `removed`). Unsupported or malformed
requests return 400 without mutation; invalid signatures return 401. Valid
unmatched events return an acknowledgement with zero affected bindings.
Responses contain receipt counts, never installation records or credentials.

Created/added deliveries record receipts for existing matching bindings only.
They never connect, reactivate, authorize or open a PR. Repository removal
revokes all matching service/environment/project bindings for the explicitly
removed repository names; GitHub name matching is case-insensitive. Uninstall
and suspension revoke every stored binding for that provider installation.
Only linked delegated grant families are revoked; independently issued
credentials retain their authority. Each binding commits its receipt and
revocation atomically. If a batch partially fails, retry completes the remaining
bindings through per-binding delivery deduplication. Selection is rechecked
against the captured generation so an in-flight event cannot overwrite an
owner's replacement connection.

Native lifecycle payloads have no common event-order timestamp. Their stored
`sentAt` is null, and neither `installation.updated_at`, delivery IDs nor receipt
time is treated as provider ordering. Revocation dominates later non-revoking
deliveries until explicit owner reconnect. An unknown-order revocation not
previously deduplicated may conservatively revoke a reconnected binding; it
cannot silently restore access. Historical normalized fixture timestamps retain
their original ordering checks.

The verified owner/project/provider repository association remains deferred.
Signed installation IDs and repository names only narrow existing revocation
scope; native matching requires the canonical numeric GitHub installation ID
already stored on the connection. Synthetic fixture identifiers are not provider
identities. Numeric repository IDs in a webhook do not establish a trusted mapping.
Repository renames require owner review/reconnect. An empty removed list (for
example an unresolved all-to-selected transition) is rejected without inferring
which repositories lost access. These cases require owner review and explicit
revocation/reconnect rather than widening webhook authority.

After a successful deployment, that system sends `POST /v1/deployments` with
`Authorization: Bearer <token>` and a JSON body of up to 64 KiB:

```text
{ bindingId, deploymentId, manifest }
```

Use the provider's deployment instance identifier for `deploymentId`. Repeat
callbacks with equivalent manifests return the same receipt. Reusing an ID
with different evidence returns HTTP 409. A rollback uses a new deployment ID
with the original artifact manifest. Multiple artifacts can remain in the
history at once. The receipt records callback arrival time and does not
establish a serving interval. `reported-current` means the latest accepted
receipt for that binding and environment. Older receipts are `historical`.
A diff can also mark a case `diff-affected`. An ambiguous, lexical or
cross-revision match is `mapping-uncertain` and cannot be cited as current
behavior. These classes can combine.

Project owners can read an exact receipt through `project.deploymentReceipt`.
A receipt proves that a credential scoped to the binding reported the
deployment. Keep credentials off browsers and ordinary application
instrumentation. Provider-specific setup is separate.

### Resolve the agent's connection scope

Call `get_connection` to find the projects covered by the current OAuth
grant and their repository installations. A single granted project supplies
`projectId`. Multiple projects return their choices with a null `projectId`.
Subsequent evidence reads require the explicit project id.

A diagnostic grant can see repository, service, environment, cold-start
status and whether a bootstrap pull request was opened. The result reports
`not-connected` when a diagnostic project has no installation and
`diagnostic-access-required` when its grant has only business access. Each
project lists up to 12 installations and indicates if more exist. Issued
credentials and provider installation identifiers are excluded.

`toolContracts` lists change evidence separately from run inspection and
reflects the supported versions of coverage, release evaluation and question
maintenance for this deployment.

### Recording a bound observation

On the server, create an emitter from the Node or Next SDK entry point. Pass the
deployment binding ID, deployment instance ID, artifact digest and stable probe
ID from the build and deployment configuration. Supply a project-specific
reference key of at least 32 characters from the application secret store and
declare the entity, logical change and envelope namespaces collection policy
allows. Keep raw values out of ordinary workflow properties.

```ts
const emitter = createRuntimeObservationEmitter({
  key: referenceKey,
  namespaces: [
    { kind: "entity", namespace: "booking" },
    { kind: "change", namespace: "reschedule" },
  ],
  probe: {
    bindingId,
    deploymentId,
    artifactDigest,
    probeId: "booking-delivery",
  },
})

emitter.observe(flow, {
  entity: { booking: bookingRef },
  change: { reschedule: changeId },
})
```

The emitter only sends HMACs for declared references. It neither sends the key
nor copies the supplied object into telemetry. With `enabled: false`, the emitter
does no work. Application code keeps ownership of its return values and errors.

The accepting server joins the submitted probe to a receipt owned by the same
project. Missing receipts, conflicting environments, digest mismatches and
unsupported probe locations leave the binding unknown. The observation still
has its own event ID, occurrence time and receipt time. An HTTP retry preserves
the event ID. An application retry has its own execution and events.

Application collectors can call `emitter.reportLoss(flow, count)` to report a
known omission while delivery is available. Transport errors and queue drops
also remain visible in SDK delivery health.

### Context for a code change

The API also exposes `ContextForChangeWithDecisionSchema`. An optional `decision` request adds at most one decision to the ordinary response. It can name a deployment binding with its service and environment, supply decision cues, and attach up to five declaration JSON strings. A supplied declaration contributes only when its exact UTF-8 bytes match the SHA-256 digest and identity in an authorized accepted manifest. A plan or declaration can suggest an investigation. Scoped, reviewed lesson support can justify an alternative for a mapped change. Fixture support and observed support remain distinct.

The decision read checks the active binding again. Mixed experience revisions or conflicting copies withhold a choice. Truncation withholds the alternative. An observed citation is reopened under the current grant and links to the original bounded evidence. An expired or unavailable citation withholds both the link and its alternative. The existing change response and citation fields remain available. MCP advertises optional decision recall on version 1 through get_connection and the context_for_change tool schema. Clients omit decision for the ordinary response. Unsupported versions fail explicitly. A missing grant is resolved through get_connection or owner-authorized access.

`context_for_change` version 1 accepts an authorized project ID, repository,
a run-start window of up to 31 days, and a ticket, plan, diff, relative file
path or symbol. An optional environment narrows the deployment scope. Pass
the checkout's full Git revision when available.

The tool ranks exact source mappings ahead of explicit Git renames and
lexical ticket or plan matches. Mappings from other revisions remain
adjacent evidence. Ambiguity is visible when competing candidates tie or an
artifact cannot identify a unique source location. The tool only inspects
diff paths and rename headers and leaves patch text out of its response.

An optional versioned `question` turns the read toward a stored distinction.
The supported predicates are `receipt-for-same-change` and
`confirmation-for-same-change`. The response includes `questionEvidence`
with a supporting case, a contrary case when both were observed, citation
handles, the missing fact or link when the stored observations support that
diagnosis, and explicit scan limits. The question declaration is an input.
A caller gap, business label or citation status is not. The ordinary bounded
candidate list remains available when the field is omitted.

Reviewed lessons on the matched artifact are returned separately. Only a
lesson carried by an accepted manifest can be an instruction, and only while
it is not stale. A proposed file and a stale lesson supply no statement.

It considers up to 12 deployment receipts and reads up to four ranked probe
candidates. Each supported candidate can return a representative example
and a contrasting example with recorded event IDs. The comparison uses
recorded outcomes, status or multiple envelope references for one recorded
change. That last shape shows several envelopes, while their business
meaning still depends on the application. Use `explain_execution` with a
returned run ID to inspect the evidence.

The response distinguishes one observed artifact, evidence across multiple
artifacts, and no observed cases. Evidence across artifacts can come from
different times within the window. When scope exceeds a read limit, narrow
the environment or window. Missing observations and truncated samples
remain explicit.

### Propose a repository lesson

`propose_lesson` verifies an authorized stored case through a fresh question
citation or checks persisted fixture runs for the same question and artifact.
It returns one proposed JSON file under `.flowmark/lessons/`, tied to the
manifest source site and a repository regression test path. Its statement
comes from the supported predicate, keeping caller and runtime text out of
the lesson. The PR reviewer owns the decision to adopt it and checks the test.

A build manifest may include up to 32 repository lessons. The Node bootstrap
manifest script loads the proposed file after the team commits it in the
repository. Every included lesson requires a question identity and a sealed
citation or a verified fixture reference. New proposals carry the fields
needed to classify stored cases: question identity, scope, behavior, probe
roles, predicate and reference namespace. The proposal omits question text
and choices. Flowmark's proposal read makes no repository or persistence writes.

### Retrieve reviewed lessons for a change

An explicit file, symbol or diff match can surface up to five lessons carried
by accepted artifact manifests. `context_for_change` returns these as
reviewed constraints, with their source and manifest revisions, source of
support and regression test path. A vocabulary match in a ticket does not
retrieve a lesson. Case revision classes keep their own meaning. Unmatched
revisions and uncertain source mappings carry no active statement. A case
citation can carry the lesson ids without embedding the statements.

An accepted receipt can make a lesson stale by declaring a different behavior
or a higher revision of its question. A later different-change case stays
citable and names the assumption it challenges. It leaves the applicable
matching-change instruction available. Existing probes attest whether two
changes match. They do not record a retry or a settlement, so a mismatch can
justify investigation and is not a violation. A completed run or missing
handling evidence likewise yields no violation. The check samples retained
evidence within receipt and execution scan limits, independently of the
requested examples window. Quiet traffic gives no new reason to change the
reviewed state.
An explicitly selected older receipt is historical. Cases and lesson citations
keep their existing authorization and retention boundaries.

To record a question revision, commit its declaration under
`.flowmark/questions/`. To retire a lesson, remove its file and include its ID
in the `.flowmark/retired-lessons.json` array. The bootstrap manifest script
carries question IDs and revisions and the retirement IDs into the receipt.
Keep retirement IDs in subsequent builds while earlier receipts can surface
the retired lesson. Omitting a lesson from a manifest alone leaves the
historical entry available. A legacy lesson without the fields for case
classification needs a new review before it can guide a later receipt that
carries it forward.

### Carry context into an execution

`explain_execution` includes `runtimeContext` on the observations section.
It reads bound probe identities for the whole run independently of the displayed
page. Pass the same `environment`, `revision`, source inputs and `question` used
with `context_for_change` to preserve the same mapping and question interpretation.
The response labels the bindings with their receipt classes and returns only
lessons associated with those bindings. Older receipts remain historical and
stale lessons carry no instruction text. An unbound run has no receipt classes
or lessons. Missing diff and question inputs are reported explicitly.

Question classification uses the same bound observations and scan limits as the
change read. If the question's observations exceed the scan limit, the drill-down
reports that gap. The event page and the other sections keep their existing shape.

### Cite runtime evidence in a pull request

When a `context_for_change` candidate includes examples, copy its `citation`
URL into the PR. Keep execution IDs, payloads and entity references out of the
PR. The URL contains an encrypted reference to the selected observations,
artifact, time window and sample size. Studio checks the reviewer's current
diagnostic access to the cited project before showing those observations. If
prompted to sign in, reopen the original PR link after signing in.

The sample stays pinned when new events arrive. Citations expire after 24 hours
and become invalid after an auth secret rotation. If the underlying observations
have been removed, request a new citation. Project erasure or access revocation
prevents further reads.

### Compare two deployments of a behavior

`compare_behavior` version 1 selects one authorized project, deployment
`bindingId`, workflow and `behaviorId`. Supply `before` and `after` with
distinct deployment IDs and ordered, non-overlapping run-start windows of up
to 31 days. Windows include their start and exclude their end. The binding
fixes the repository, service and environment. Both receipts must declare the
same behavior revision with a source probe. Change that revision when the
meaning of the signals changes.

Specify the same `fallbackStep`, `normalStep` and `partialOutcome` for both
deployments. An eligible run has a bound observation for the selected
deployment, artifact and behavior revision. Runs with competing deployment
observations under that binding are excluded. Counts are per eligible recorded
run and categories may overlap.

- `handledError` requires a recorded error marked handled.
- `fallback` requires the named step.
- `partialOutcome` requires a terminal event with the requested outcome code.
- `normalPath` requires the named step and a recorded completion outside
  that partial outcome. Absence of a fallback marker never establishes normal.

Each count includes matching examples with the bound observation and signal
event IDs. Repeat the selection with `drilldown: { cohort, metric }` to page
those executions, passing `nextAfterRunId` as `afterRunId` on the next call.
Use `explain_execution` for the surrounding evidence. A call reads both
cohorts from one database snapshot. Later calls read current retained evidence.

Changed or unknown caller-declared `samplingPolicy`, fewer than five eligible
runs on either side, mixed traffic, unattributed runs and known reported loss
produce explicit limits. The tool reports retained counts and examples.
It cannot verify a sampling policy, estimate rates across all traffic or
attribute a difference to the deployment. If either window exceeds 1,000
candidate runs or 20,000 events, narrow the selection to get a complete count.

### Check a repository-owned runtime question

The repository bootstrap preserves the quick ingestion check, then describes a
first bound question. Its generated `scripts/flowmark-manifest.mjs` accepts a
built artifact, probes JSON, Git revision and deployment ID and prints the full
`POST /v1/deployments` body (`bindingId`, `deploymentId`, `manifest`). It streams
the artifact hash and carries checked-in question revisions.
`.flowmark/bootstrap-fixture.json` is scope metadata and pending work, not a
passing test. The executable generated-onboarding case in the persisted loop
fixture exercises the generated helper, receipt, SDK observations and authorized
`context_for_change`, including missing-binding, semantic and grant failures.
The packed SDK consumer separately typechecks the generated runtime helper and
executes the manifest script against the packed public packages. A successful
disposable readback establishes fixture readiness only.

Two predicates are supported. The [receipt declaration](../examples/questions/committed-receipt.json) asks whether the application committed a receipt for the original logical request (`receipt-for-same-change`). The [confirmation declaration](../examples/questions/later-confirmation.json) asks whether a later confirmation names that same change (`confirmation-for-same-change`). Each checks the scoped change reference reported at two stable probe sites within a controlled execution. Both sites must resolve to source in the fixture artifact. File and symbol moves can preserve their IDs. Change the question revision when the choice, eligibility, linkage, or exclusion changes. Change the behavior revision when the reporting sites change meaning.

A confirmation fixture maps `linked`, `otherChange` and `unlinked` to three completed runs. The linked confirmation matches the attempt. The other change does not. The unlinked confirmation is not the same change. The [persisted loop fixture](../apps/server/test/http/two-session-loop.test.ts) runs that distinction through a stored installation, repair and second read. It is a fixture, not production traffic. The [warehouse rules unit](../packages/core/test/independent-lifecycle.test.ts) keeps its orchestration under the test tree; it does not install a repository or start a second session. It does not supply release verdicts.

In a disposable fixture, commit a receipt for the same request, commit one for a different request, and force a transaction rollback. Assert the actual database effects independently. Report the receipt only after commit. Close each run, drain SDK delivery, and fail the fixture on lost or failed delivery. Resolve each fresh external run ID to its internal execution ID using an authorized run read. The [executable fixture](../apps/server/test/http/runtime-question.test.ts) includes two deliberately broken observation placements. Run it with `pnpm test:integration`.

Call `POST /api/trpc/run.questionReadiness` with a diagnostic project read credential and a JSON body. The fixture supplies the following inputs:

- `question` is the checked-in declaration. For an existing question, supply `previousQuestion` from the reviewed base revision. Removing a required declaration should fail the repository's CI check.
- `questionId`, `questionRevision`, `fixture` and `allowedChangeNamespaces` come from the reviewed CI policy, independently of the candidate declaration. Only scoped change digests are supported. For deliberate retirement, retain the revised declaration with `excludedReason` and supply the matching `approvedExclusion` from policy. These inputs constrain this check. They grant no collection or read authority.
- `environment`, `bindingId`, `deploymentId`, `sourceRevision` and `artifactDigest` identify the fixture build and its deployment receipt. The question can keep its meaning across environments. For a receipt question, `runs` maps `linked`, `otherRequest` and `rollback`. For a confirmation question, `runs` maps `linked`, `otherChange` and `unlinked`. Each map uses three distinct internal IDs from this fixture invocation.

The response contains a status, a reason and, for a case-specific limitation, the fixture case name. A check looks up the exact deployment receipt and reads at most 25 observation events per case.

| CI status  | Meaning                                                                                                                                                                                                                       |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `verified` | The persisted cases contain the required distinction. A receipt question requires both committed cases and a rollback with no commit marker. A confirmation question accepts only the linked confirmation as the same change. |
| `missing`  | A fixture, receipt, observation or required reference is absent from the checked scope.                                                                                                                                       |
| `stale`    | The declaration or source mapping disagrees with the fixture build or its observations.                                                                                                                                       |
| `failed`   | The fixture contradicts the expected distinction, violates field policy, reports loss or exceeds the read budget.                                                                                                             |
| `excluded` | The declaration and reviewed CI policy explicitly agree on the exclusion.                                                                                                                                                     |

For a required active question, require `result.data.status === "verified"`. Keep authorization, malformed input and transport failures as errors. Report only the safe verdict in public CI. Fixture readiness applies to the tested build and collection path. A production claim requires separately observed eligible traffic.

### Stored coverage contract

`assess_coverage` requires `version: 2`. It accepts an independently described
population and observation window. Population metadata describes the application's
counter and does not verify that counter. The API reads authorized retained
observations for the requested environment, artifact and behavior revision.
Caller `deliveries`, `discovery`, `readiness`, `stored` and version 1 payloads
are rejected. Duplicate population handles and observation deliveries count once.
Missing observations leave cases unresolved or waiting and cannot manufacture a
resolved rate. Truncated reads withhold the rate. Outcome handles are restricted
to the permitted set. Failed authorization returns no assessment or population.

Boundary reconciliation and question fixture checks currently return their
results without persisting a reusable result record. Coverage therefore reports
both discovery and fixture readiness as `unknown`. A supplied label cannot
establish either state. The read can seal a Studio handoff containing the
question, revision, environment, window and time. The handoff omits population
handles and does not record an assessment. Studio reopens it under the current
owner grant. An expired, foreign or denied handoff returns no rate. The pure
fixture evaluator remains available to local contract fixtures, separate from
the authorized public read.

Studio Coverage reads installation cold start and the latest stored assessment
for each question. A project owner can record an assessment through
`repositoryInstallation.recordCoverage` with the installation, accepted
deployment ID and the same coverage inputs. Flowmark validates the receipt and
recomputes the status from its scoped observations. The stored summary includes
the status, limitation and revision context. Population and case handles stay
out of the summary. The diagnostic MCP read keeps its existing permissions.
The `question` query parameter filters these rows. A `#v1.` handoff reopens a
computed selection and stays separate from the saved list. The only pull
request links come from stored installation records and are labeled as
installation setup, not repair.

### Stored release evaluation

`evaluate_release` requires `version: 2`, a reviewed question declaration, a
binding and environment, one or two after deployment receipts, an optional
before receipt, and their run-start windows. Pass the sealed fragment of a
question-case citation URL as `citationHandle`, the ordinary regression test path,
and the intended guarantee. The API reopens that citation under the caller's
current project grant before selecting cases. A missing, invalid, expired or
inaccessible citation yields no examples.

New question-case citations seal a versioned evidence contract: question identity
and revision, repository/service/workflow, predicate, behavior revision, change
namespace and ordered probe roles. Release evaluation requires that contract to
match the reviewed question and validates the cited emitting artifact against
its stored receipt. Sharing one probe does not establish the same distinction.
A mismatch returns `inconclusive` / `citation-unavailable` without selecting cases.
Decision text and caller-supplied evidence labels are not sealed as authority.

The encrypted `v1` handle and original 24-hour validity window are unchanged.
Older question citations without this provenance, and ordinary run citations,
remain readable in Studio under the current grant with the same redaction; they
cannot unlock release case selection. Obtain a new question-case citation for
release review. Question provenance remains internal and is not added to the
Studio response. Expiry, erasure and revocation still govern every reopening.

Supporting and different-change cases come from the stored predicate
observations on each selected emitting artifact. A different-change case, a
completed run, or missing handling evidence does not contradict the guarantee.
An identity mismatch can ask for investigation. A violation requires a separate
observation of the prohibited handling, which these probes do not record. The
result keeps the different-change case visible even when the population is
unknown. This read returns examples and withholds the rate because it cannot
establish an independent compatible population. A window can also be waiting
for maturity or use incompatible behavior revisions. The result makes no
causal claim. Version 1 caller cases, business labels and citation states are
unsupported.

### Question scope for stored coverage

Version 2 coverage accepts `evidenceScope` with the reviewed `question`,
`bindingId` and `deploymentId`. The declaration must match the requested question
identity and revision, behavior revision, repository, service and workflow. The
accepted receipt must identify the selected artifact and environment. Studio
assessment writes additionally require the scope to match their installation.
Question maintenance supplies that scope from its selected receipt.

The read classifies complete stored observation pages using the existing receipt
or confirmation predicate. Both same-change and different-change cases establish
answerability for the original request handle. A contrary case does not establish
that the intended guarantee held. Attempt-only and unlinked cases remain
unresolved. A single ordinary observation cannot resolve a question.

Legacy requests without `evidenceScope` still check authorization and return
`unsupported` with `unsupported-join` and no rate. They need the reviewed
question and exact receipt to establish answerability. This additive input
preserves the version 2 envelope and rejects caller-supplied verdicts.

The bounded read examines up to 25 executions and 25 observation events per
execution. Additional executions or incomplete event pages withhold the rate.
The cohort uses the execution start window and requires qualifying observations
inside that same half-open observation window. Loss remains explicit.

Coverage validates real UTC dates and a nonempty window of at most 31 days.
Timestamps with seconds or milliseconds denote the same instant. Cohorts include
the start and exclude the end. The authorized read uses server time for maturity
and support expiry. The version 2 `observedAt` field remains accepted for
compatibility, while its caller-supplied value cannot advance maturity or extend
support. Pure fixture evaluation takes its explicit test clock.

## Hardening acceptance evidence

The persisted loop links the question's ordinary regression path to the sample
payment test. The next invocation reopens supporting and contrary citations under
its current grant, uses their scoped references as opaque synthetic application
IDs, and runs that same application contract against the intended implementation
and an unsafe alternative. Both pass the happy path; only the intended one keeps
the different change pending. The expected result comes from application intent.
The reviewed lesson survives in the accepted manifest until the read grant is
revoked; the same pinned handles then return no case or lesson. See
[verification and evidence boundaries](hardening-verification.md). This is fixture
readiness and regression evidence, not observed production answerability.

Citation-derived lessons are filtered before hosted lesson selection and decision matching. Each read reopens their original support under the current reader. Unavailable, expired or mismatched support removes the derived declaration and its matching manifest projection from that response. The digest-only deployment lookup withholds projections associated with citation lessons and leaves their resolution to the authorized decision read. Repository fixture declarations retain their independent basis. No cross-request cache stores these derived decisions. Copies already committed by a repository owner remain repository material.

Release selection also returns an experience reassessment. A different-change input remains a look-alike unless observed handling challenges the recommendation. Unsupported, expired and immature evidence supplies no rate or causal verdict. Repository-only reassessment names the specific interpretation, keeps the ordinary test or investigation reference, and records the missing runtime evidence. A reported contrary application test can propose a higher repository revision. That proposal requires repository review before it affects current advice. Explicit retirement continues to suppress replayed advice.
