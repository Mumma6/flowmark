---
title: Use Flowmark with a coding agent
description: Connect Cursor and retrieve stored application evidence for a ticket, diff, file or symbol.
tocTitleId: toc-title
---

Start with the ticket, diff, file or symbol you are about to change. After
confirming scope with `get_connection`, call `context_for_change` with the
project, repository, an explicit UTC window and the change inputs. Keep the
agent's source analysis alongside the returned runtime evidence.

## Connect Cursor

1. Sign in to Studio and select the project. In **Connections**, copy the
   environment's MCP configuration into `.cursor/mcp.json`, preserving any
   existing `mcpServers` entries.
2. In Cursor Settings → Tools & MCP, enable **Flowmark** and choose
   **Connect** or **Sign in**. Sign in through the browser, select the intended
   project and approve read access.
3. Run the connection-check prompt from Studio. Verify that `get_connection`
   lists the intended project and check its repository, service, environment
   and cold-start status when available. If several projects are authorized,
   select one explicitly for subsequent reads.

Use the exact endpoint shown in Connections. Cursor uses the public client
`flowmark-cursor` with the `openid`, `offline_access` and `flowmark:read`
scopes. Keep ingestion keys out of MCP configuration. If the endpoint cannot
be confirmed, you can use a manually copied Evidence summary and run the
[SDK integration guide](/docs/sdk) independently. Manage or revoke the grant
in Connections. Signing out of Studio leaves the agent grant in place.

Cursor is the verified reference client. Activation and compatibility depend
on the environment and client. The application continues to own its execution,
scheduling and retries.

## Ask about a change

> For this payment confirmation diff, use `get_connection` to confirm the
> project. Use `context_for_change` with the affected file and symbol and a
> bounded UTC window. Cite a case that should change the patch or its test.
> Explain which artifact emitted it and what remains unknown.

If you have a reviewed runtime question, pass its versioned declaration with
the change. Use `explain_execution` for a returned execution. Forward the
revision context, change inputs and question to preserve the interpretation.
Cite the returned Studio URL in the PR so authorized reviewers can reopen the
same sample. Keep recorded reports, source inference and reviewed lessons
distinct. A proposed or stale lesson is not current guidance.

## Recall a prior decision

Use the installed repository rule during planning and review. Identify the alternatives in the ticket or diff and inspect reviewed checkout declarations. In get_connection, check toolContracts.versioned.context_for_change for optional-decision-field. When available, add decision to the version 1 request. Supply only permitted decision IDs and bounded alternative cues. If the contract is absent, omit decision and use the ordinary read.

The response carries at most one decision. A lead states the condition or check needed before an alternative applies. Source tests and fixtures retain their own provenance. A protected citation is reopened under the current grant and can expire. Record the intended guarantee, chosen alternative and ordinary test in the application PR.

With no runtime installation, inspect the reviewed declaration and run its ordinary repository test through the team's existing workflow. For a locale-index change, compare the Turkish-I query cases against the declared index format. An unrelated UI-copy diff receives no search advice. A rebuilt compatible index can make the old workaround obsolete. A denied remote read leaves the repository result labeled as source evidence.

Studio owns connections and policy, authorized evidence inspection, and coverage gaps. Reopen a setup plan from Connections after dismissing its credential receipt. A computed coverage handoff is a read selection; recording coverage remains a separate owner action. Observation repair uses the installation's effective policy and proposes a repository patch for review.

## Change-facing tools

| Tool                         | Evidence and limits                                                                      |
| ---------------------------- | ---------------------------------------------------------------------------------------- |
| `get_connection`             | Authorized projects, visible installations and supported tool contracts.                 |
| `context_for_change`         | Version 1. Stored cases, revision classes, citations and matching reviewed lessons.      |
| `find_executions`            | Version 1. Search scoped executions by workflow, reference digest, artifact or behavior. |
| `explain_execution`          | Version 1. Read one execution and a bounded section of its evidence.                     |
| `assess_coverage`            | Version 2. Join an independently described population to stored observations.            |
| `maintain_questions`         | Version 2. Inspect stored installation, mapping and traffic for a question.              |
| `propose_observation_repair` | Version 1. Return an in-policy proposal from a stored gap.                               |
| `propose_lesson`             | Version 1. Return an evidence-backed repository lesson for human review.                 |
| `evaluate_release`           | Version 2. Reopen a citation and read cases for selected deployment receipts.            |

The change-facing evidence tools require diagnostic access. Coverage and
release reads have explicit [evidence limits](/docs/concepts/insights).
Use [Studio](/docs/concepts/dashboard) for connections, citations and exceptions.

## Run inspection

For an explicit investigation or a known workflow, use `list_workflows` to
discover workflows, `find_runs` for a bounded start window, and `get_run`
for a run's summary and detail. `compare_run` describes a bounded peer sample.
`get_workflow_insights` returns period comparisons or declared-result aggregates.
These tools inspect recorded runs and aggregates. Begin a code change with
`context_for_change`.

When paging, reuse the same project and query with the returned cursor. See
[project access](/docs/project-access) and the
[MCP adapter contract](https://github.com/Mumma6/flowmark/blob/staging/packages/mcp/README.md).
