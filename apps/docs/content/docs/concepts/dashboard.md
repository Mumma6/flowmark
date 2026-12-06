---
title: Studio
description: Manage connections, inspect cited executions and review evidence gaps.
tocTitleId: toc-title
---

Use Studio when you need to grant access, inspect a cited case or follow up on
a question the evidence could not answer. Select the project before acting on
a connection, execution or coverage exception.

## Connections

**Connections** shows repository and environment setup and the agent's
read access. Choose a project, check the connected repository and deployment
status, and use the [MCP setup guide](/docs/mcp) to verify the agent's own
grant. A copied configuration or signed-in client alone does not establish a
successful project read.

Repository connection prepares bootstrap files under the owner's collection
policy. Use the returned files in the team's normal repository review workflow.
Automatic GitHub writes await a verified association between the Flowmark owner
and repository installation, including when App credentials are configured.

## Evidence

Open a citation from `context_for_change` or select a recorded execution in
**Evidence**. A citation reopens its scoped sample under the current viewer's
permissions. Preserve the selection and revision class when linking a run
from a pull request. Cases can be reported-current, historical, affected by the
diff or uncertain in their mapping. A reviewed lesson may be stale even when the run is still
available.

Use the reported outcome, timeline and related runs as needed. A completed
execution can report skipped items. An absent terminal event leaves the
outcome unknown. [Run inspection](/docs/concepts/runs) explains the lifecycle.

## Coverage

**Coverage** shows installation cold-start state and stored question exceptions.
Check the question and revision when an assessment is waiting, unavailable or
stale. Follow the stored repair pull request when one exists. Revoked or
forbidden access returns you to Connections without exposing the case.

See [coverage and release verification](/docs/concepts/insights) for the input
and evidence requirements.
