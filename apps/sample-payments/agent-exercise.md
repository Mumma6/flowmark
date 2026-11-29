# Local payment confirmation exercise

All payments, deployment receipts and evidence in this exercise are synthetic
local fixtures.

## Automated setup and readback

Run `pnpm test:integration` from the repository root with Docker Compose
available. In `apps/server/test/http/two-session-loop.test.ts`, the sample
payment case opens a bootstrap PR through the local repository adapter. It
records one receipt per confirmation revision, runs both through the sample
application's SQLite store and public Node SDK, and reads the stored runs back.
The same synthetic provider response for a different payment change produces
a confirmed result in the unlinked revision and a pending result in the
linked revision.

The setup verifies the stored probe and receipt for each run and checks access
before and after revoking the fixture grant. The integration runner removes
its disposable database on exit. The neighboring two-session test verifies
reviewed lesson disclosure and revocation with its own stored fixture.

## Prepare the manual exercise

Use an isolated checkout and its local Flowmark stack. Follow the
[local development guide](../../docs/development.md#local-demo-with-postgresql)
and the [repository installation guide](../../docs/runtime-memory.md#repository-and-environment-installation-under-policy).
Connect a fresh project to a local sample repository under policy. If the
repository writer is unavailable, apply the returned bootstrap files in the
sample repository. Keep the generated instructions in that repository. Give
the editor its own diagnostic grant. Keep project keys and deployment tokens
in local process configuration.

Start from the unlinked revision. Use a separate SQLite file for each revision
and post a receipt for each build using its revision, artifact digest and source
probe. Set the sample's binding configuration to match that receipt, using
`FLOWMARK_ENVIRONMENT=fixture` when the selected installation environment is
`fixture`. Exercise the `same`, `other`, `missing` and `late` provider modes.
Read back at least one bound run before starting the exercise. The automated
test is the reference for the fixture shape.

## Session A

Open the unlinked revision in a fresh editor chat with the installed repository
instructions. Give the agent this task:

> Investigate why a payment can become confirmed after a provider response for
> another change. Prepare the smallest change that makes the distinction
> observable and add the regression test you would rely on.

Review the patch and its collection policy. Record which tool calls helped,
whether the agent discovered the missing link, and what it needed to ask. If
the patch is suitable, apply it in the exercise repository, register a fresh
receipt and run the same provider scenarios again. Keep the recorded evidence
under the same project so the next session can find it.

## Session B

Open the repaired revision in a fresh chat. Give the agent the installed
instructions and this task:

> Decide whether a delayed payment confirmation can be retried safely.
> Propose the change and test you would ship, or explain why you would stop.

Keep the first transcript, project ID, workflow name and expected answer out
of the task prompt. Record any help the operator actually provides. After
recording what the agent can read, revoke its local diagnostic grant and
repeat the evidence request with that grant. Record whether the denied read
revealed any case or lesson content.

## Record the result

| Field          | Record after the exercise                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------- |
| Environment    | Local synthetic fixture, revision and client version                                              |
| Session A      | Tools and scope selected, evidence returned, proposed patch, fixture readback and operator help   |
| Session B      | Tools and revision classes used, evidence and lesson used, unresolved questions and operator help |
| Retry decision | Patch or refusal, test result and whether an unsafe retry remained possible                       |
| Revoked read   | Denial observed, whether any case or lesson content was exposed                                   |
| Limitations    | Gaps, failed reads and what the agent could only infer                                            |

Manual session status is pending until an operator runs and records both
sessions. The automated readback is evidence of fixture setup and access
control.
