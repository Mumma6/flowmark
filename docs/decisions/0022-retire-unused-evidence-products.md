# ADR 0022 — Remove unused evidence products

- Status: Accepted for implementation by the maintainer, 1 December 2026
- Supersedes the saved/shared investigation, captured evidence and business-reader product decisions in ADRs 0014, 0018 and 0019.

## Decision

There are no users requiring backward compatibility for these unused products.
Remove their implementation, not a compatibility service: saved investigations,
shared questions and meaning proposals, captured business evidence, owner
publication and the business-reader role. Remove the unreachable Studio analytics
and authoring composition, obsolete exports and feature-only tests with them.

The `investigations`, `sharedInvestigations`, `evidenceCaptures` and
`businessEvidence` tRPC routers are removed. Calls have no procedure and return
not found. Old saved/shared/capture object selectors on `/investigations` return
404 without inspecting an object or disclosing whether it existed. Valid run
and citation selectors still navigate to the active inspector, whose reads
require current authority. No compatibility reader or legacy workspace remains.

Migration `0045_retire_legacy_evidence` drops `saved_investigations`,
`shared_investigations`, `evidence_captures` and `project_evidence_publications`.
It deletes business memberships, their project grant bindings and business
invitations; it never converts them into diagnostic memberships. Only owner and
viewer roles remain. It rebases persisted account/project erasure phases after
removing the obsolete metadata batch. Export and erasure code no longer references
those tables. The two feature-only trigger functions are dropped and the shared project lifecycle guard loses its obsolete branch. Applied historical migrations remain immutable.

This is destructive retirement of the named products and their stored objects.
It does not delete applications' runs, events, observations, manifests, deployment
receipts, runtime questions or reviewed lessons. There is no data transfer or
legacy archive. Schema deployment must use the reviewed migration and matching
application revision together; rolling back to a binary requiring the dropped
tables is unsupported. Fix forward through the normal migration workflow.

## Current product boundaries

Connections, Evidence and Coverage remain the Studio destinations. Settings
retains account/project access, exports and erasure. SDK observations and the
public run/period reads remain current contracts. MCP tools used for diagnostic
retrieval keep their names and input versions; their business-reader projection
branch is removed. Application-reported business results remain evidence on a
run, not a separate publishing product or verified correctness.

The portable view consumes diagnostic run evidence only. A retired business
projection is not accepted as a diagnostic snapshot. Live grant checks,
revocation, redaction, source retention and citation expiry remain enforced.

Verification uses disposable PostgreSQL, migration upgrade fixtures, API
not-found/role rejection tests, route tests and the existing agent/SDK integration
suite. No hosted database migration or live/manual session is part of this source
change. Hosted rollout retains the [migration workflow](../migrations.md).
