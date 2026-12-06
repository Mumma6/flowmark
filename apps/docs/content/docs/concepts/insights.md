---
title: Coverage and release verification
description: Check whether stored observations answer a runtime question and support the intended change.
tocTitleId: toc-title
---

Start with a question from the change. For example, ask whether a delayed
confirmation belonged to the same booking change. Use `context_for_change`
with a reviewed question declaration to get supporting or contrary cases,
citation links and any gap the retained evidence exposes.

## Improve memory from a stored gap

Open **Coverage** in [Studio](/docs/concepts/dashboard) for installation status
and stored assessments. With version 2 of `assess_coverage`, supply an
independent population and a bounded observation window. Flowmark derives
observed answerability by matching authorized observations to that population.
The caller describes the population. Missing observations, immature traffic,
truncation or a missing denominator can leave a rate unavailable.

Boundary discovery and fixture checks return separate results. Their results
have no reusable stored record for this assessment, so discovery and fixture
readiness remain unknown in the coverage response. Version 2 rejects
caller-provided delivery, readiness and discovery verdicts.

Use `propose_observation_repair` or `maintain_questions` for an eligible
question and review the resulting proposal in the application repository.
A local fixture can test whether the revised capture path produces the
intended observation. Real eligible executions establish observed coverage.

## Verify a release against a cited case

Turn a relevant contrary case into an ordinary regression test. Version 2 of
`evaluate_release` takes the sealed citation handle, the intended guarantee
and test path, the reviewed question, and the selected deployment receipts and
run-start windows. It reopens the citation under the current grant and reads
supporting or contrary cases from the stored observations on those artifacts.

An expired or inaccessible citation yields no cases. Incompatible behavior
revisions or immature windows can limit the answer. The release read returns
examples and withholds a rate because it has no independent compatible
population. A receipt records a deployment report. It does not establish
serving time or prove that the release caused a change in behavior.

Period aggregates and peer comparison remain available for bounded run
inspection. See the [MCP tool guide](/docs/mcp#run-inspection) and
[reported results](/docs/concepts/results).
