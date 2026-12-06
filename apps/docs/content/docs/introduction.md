---
title: Application memory for coding agents
description: Use recorded application behavior to make and verify your next code change.
headingAliases: connect--understand--improve-memory--verify-changes=connect-understand-improve-memory-verify-changes
tocTitleId: toc-title
---

Flowmark gives a coding agent memory of what your application reported during earlier runs. [Try the SDK locally](/docs/sdk#run-your-first-example-locally) to record a complete run, or [connect your agent](/docs/mcp) to read evidence from an existing project.

Start with the ticket, diff, file or symbol you plan to change. Ask your coding
agent to call `context_for_change` for the repository, project and an explicit
UTC window. Flowmark returns relevant stored application reports, their
revision context and citations an authorized reviewer can reopen.

In a synthetic booking example, two callbacks name the same booking. One
confirms the original reschedule, and the other belongs to a different change.
That distinction can turn a plausible deduplication patch into a regression
test that preserves the second update.

## Connect → Understand → Improve Memory → Verify Changes

1. **Connect.** Approve diagnostic MCP access in [Connections](/docs/mcp).
   Repository setup binds a GitHub repository, service and environment under
   explicit collection policy. The current GitHub connection returns a plan with `pr-not-opened`;
   credentials alone do not enable automatic repository writes. Review and apply
   the returned files through the repository's normal pull request workflow.
2. **Understand.** Use `context_for_change` before editing. Read the cited
   execution in [Evidence](/docs/concepts/dashboard) or with `explain_execution`.
   Keep observed reports, source inference and reviewed lessons distinct.
3. **Improve Memory.** Inspect a missing or stale observation in
   [Coverage](/docs/concepts/insights). A stored gap can inform a repair
   proposal. Review the instrumentation or lesson in an ordinary pull request.
4. **Verify Changes.** Turn a contrary case into a regression test. When
   deployment receipts and relevant cases exist, use `evaluate_release` to
   read supporting and contrary cases under the current grant. Coverage,
   question maintenance and release reads require version 2. A release read
   without an independently compatible population withholds a rate and conclusive
   verdict; deployment alone does not verify the guarantee.

## What the evidence establishes

An application reports its own outcomes. Missing observations leave an answer
unknown, and a deployment receipt does not establish when an artifact served
traffic. Local fixture checks and production observations answer different
questions. The [verification guide](/docs/concepts/insights) describes what
coverage and release reads can establish today.

People grant access, choose collection policy and approve merges. The
[SDK](/docs/sdk) observes work the application already owns.

## What automated verification proves

The synthetic two-session fixture recovers both cases and a reviewed lesson,
then exercises the application's ordinary regression contract. The intended
implementation passes; the alternative that treats every acknowledgement as the
original change fails on the contrary case. Revoking the grant hides the pinned
cases and lesson. This verifies the handoff at a test boundary. It does not
establish production coverage or certify a commercial coding client.

The [SDK guide](/docs/sdk#verify-a-first-bound-question) shows the generated
onboarding inputs and distinguishes ingestion from fixture readiness. Declared
collection rate, overhead and retention budgets are not per-installation
limiters or a physical deletion guarantee.
