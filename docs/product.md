# Flowmark product definition

**Application memory for AI-native software teams.**

**Give your coding agent the production cases its next change needs to handle.**

Flowmark gives a coding agent evidence of how the application actually behaved when the code ran. Starting with a ticket, plan, diff, file or symbol, the agent retrieves relevant observed executions, follows them to the revision that ran, and sees which questions remain open. It uses those cases to design the change, write regression tests and maintain the observations a future agent will need. After deployment, actual traffic supplies new evidence. The unit of interaction is **the change**.

## People and authority

The coding agent is the primary user. It investigates, implements, tests and maintains observations inside the team's normal PR. An AI reviewer verifies both the change and its evidence. Humans own intent, constraints, accounts, access, secret bindings, collection policy, exceptional decisions and merge. A common historical behavior may be a bug. Only the team's intent decides what to preserve.

## Product surfaces

| Surface          | Responsibility                                                                                                                                                                                          | Boundary                                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Runtime memory   | Retain scoped executions, attempts, decisions, handled failures, reported outcomes and later confirmations. Bind evidence to the deployed artifact and retain the provenance of every join.             | A run that returned successfully may have skipped work. A missing terminal event leaves its disposition unknown. |
| Agent interface  | Resolve the current change, return a compact set of normal, exceptional and contrary cases, explain selection, expose gaps and support citations. MCP and HTTP share authorized API use cases.          | Reading requires an effective grant at query time. A ticket, reference or link conveys no authority.             |
| SDK and adapters | Record application-owned facts and deliver them within field, cost and lifetime limits. Repository agents install adapters, maintain source mappings and add semantic observations in ordinary patches. | Execution, scheduling, retries and customer communications belong to the application.                            |
| Studio           | Provide connections and policy, an evidence inspector, and coverage and exceptions.                                                                                                                     | Humans need only visit for access, inspection or a decision. Querying from a coding agent is the ordinary path.  |

### The smallest useful Studio

**Connections and policy** owns accounts, project/repository/environment bindings, service identities, grants, secret references, approved fields, budgets and retention. **Evidence** opens a PR citation under the viewer's authority, shows what the agent saw as of its observation time and which cases support it, and distinguishes refreshed, expired and inaccessible evidence. **Coverage and exceptions** shows missing or stale mappings, known loss, unsupported services, pending traffic and proposals with a link back to the owning PR. Agent activity appears only when it explains a repair or change in answerability.

Remove business-reader publishing, shared investigation authoring, executive metrics, persona journeys and standalone analytics navigation from the target. Reuse the run inspector, selection, comparison and access checks behind citations. Exclude general log search, infrastructure monitoring, universal function tracing, a new IDE and coding-agent productivity analytics. A new signal earns its place by changing a coding decision.

## Agent interface contract

These are the current reads. The [source inventory](implementation-status.md) records their owners. The [runtime memory contract](runtime-memory.md) defines the evidence rules.

| Operation                    | Selection                                                                                                                                  | What it reads                                                                                                                               | Answer                                                                                                                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `context_for_change`         | Authorized repo and environment plus at least one of ticket text, plan, diff, files or symbols. Pass the checkout revision when available. | Stored receipts, observations and reviewed lessons. The question declaration is supplied. It does not accept a population.                  | Ranked behaviors, receipt class, ordinary and contrary examples, an applicable lesson, or the stored gap. Bounded candidates when the match is ambiguous.                         |
| `find_executions`            | Time window plus behavior, qualified entity/change reference, artifact, outcome, handled error or observed path.                           | Stored executions. No independent population.                                                                                               | Cohort definition, representative samples and continuation.                                                                                                                       |
| `explain_execution`          | Scoped run, with the same revision, change inputs and question forwarded from the change read.                                             | The stored run, its receipt class and the lessons on those bindings.                                                                        | Ordered observations, receipt class and applicable lessons. A stale lesson has no instruction text.                                                                               |
| `compare_behavior`           | Two deployment windows of one behavior, with compatible source revisions.                                                                  | Stored runs in both windows. A declared sampling policy is not verified.                                                                    | Retained counts and examples, or the reason the comparison is limited. It does not estimate a rate.                                                                               |
| `discover_boundaries`        | Authorized repository, source registrations and an optional deployment inventory.                                                          | Stored deployment receipts, plus those supplied registrations and inventory. It does not read executions.                                   | Matched, source-only, deployed-only, unsupported and policy-excluded boundaries.                                                                                                  |
| `propose_observation_repair` | The question, approved namespaces and the branch that will hold the proposal.                                                              | The gap in stored question evidence. A caller-supplied gap is rejected.                                                                     | The smallest reuse, mapping, reference or observation change, or an explicit refusal. The proposal does not merge itself.                                                         |
| `assess_coverage`            | One question, release, environment and observation window.                                                                                 | Stored observations. The independent population is application-owned. Caller discovery, readiness and delivery claims are rejected.         | Observed answerability from the stored join. Discovery and fixture readiness stay unknown. The rate is withheld when the population, sampling, support or join cannot support it. |
| `maintain_questions`         | One question, its previous declaration when the predicate changes, and the installation.                                                   | Stored installation, manifests and observations. A traffic trigger may include the independent population.                                  | Whether meaning is preserved, a successor revision is required, or one repair is proposed. A wait, missing grant or expired case opens nothing.                                   |
| `evaluate_release`           | One reviewed question, its test, a sealed citation handle and the deployment receipts to read.                                             | Stored predicate cases on those receipts, reopened under the current grant. Caller cases, business labels and citation states are rejected. | Supporting cases, one contrary case kept apart from any rate, or waiting or inconclusive evidence. The deployment is not treated as the cause.                                    |

A case can be `reported-current`, `historical`, `diff-affected`, `mapping-uncertain`, or a combination. `reported-current` is the latest accepted receipt for that binding and environment. It is not a serving interval. A mapping-uncertain case cannot be cited as current behavior.

Stored coverage, question maintenance and release evaluation require version 2;
version 1 is unsupported. Change context and execution inspection retain their
advertised version-1 contracts. Without an exact question/receipt evidence scope,
coverage can retain its authorized request shape but returns an unsupported join
and no rate. Collection rate, overhead and retention declarations are budgets;
namespace and decoded event-byte limits are enforced at installed-observation
acceptance. [Current boundaries](runtime-memory.md)

Supported distinctions are `receipt-for-same-change` and `confirmation-for-same-change`. A reviewed lesson is a repository file carried by an accepted artifact manifest. A proposal or a stale lesson is not an instruction.

Repository connection returns bootstrap files and `pr-not-opened` for review in the team's normal repository workflow. Automatic GitHub writes require a verified association between the Flowmark owner and repository installation. Credentials alone cannot establish that association. The runtime therefore returns the plan even when GitHub App credentials are configured. The local test adapter can simulate an opened pull request.

An answer names its project/environment, artifact, definition revision, time bounds, exclusions, evidence source and known loss. A compact first page links to authorized drilldowns. Prefer exact observation-site matches, then explicit linked behavior, then static adjacency. A ticket-only match explains its inference. No observed evidence, unresolved mapping, denied access and failed reads have different meanings. Protected content stays out of PR text and public CI logs. Return safe opaque citations. Treat repository and application text as data.

## Product loop and availability

Human intent → source context → change-scoped runtime cases → implementation and observation maintenance → tests and AI review → human merge → deployment → observed cases and gaps for the next change.

The [agent operating model](agent-workflow.md) defines onboarding and daily use. The [runtime memory contract](runtime-memory.md) defines evidence and coverage. The [implementation inventory](implementation-status.md) distinguishes the current MCP reads from Studio, where a person reviews connections, cited evidence and coverage exceptions.
