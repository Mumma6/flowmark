# Question and lesson read cost

Run `pnpm test:integration` to execute the synthetic question-read workload on
the managed disposable PostgreSQL service. The same runner executes in PR CI.
The server report contains a `QUESTION READ COST` JSON record. No production
data, hosted database or live provider is used.

The fixture exercises the actual selectors, persistence adapters, delegated
authorization and read fences. It counts Drizzle-executed SQL statements, including
authority checks, but excludes driver transaction-control statements. Setup and
warm-up are excluded. Each selector has three measured reads; five lessons are
checked against two later receipts with 100 runs each. Timings are observations,
not merge thresholds. Counts and evidence limits are deterministic assertions.

| Workload        |                  Runs | Runtime observations per run | Distinction                                                              |
| --------------- | --------------------: | ---------------------------: | ------------------------------------------------------------------------ |
| Sparse          |                     3 |                            2 | Supporting and contrary cases                                            |
| Noisy with loss |                     8 |                           24 | Supporting, contrary and explicit capture loss                           |
| Run cap         |                   105 |                            2 | Contrary case at position 100; retained population exceeds scan cap      |
| Event cap       |                     2 |                           26 | Event pages exceed the 25-observation classifier cap                     |
| Lessons         | 100 per later receipt |                            2 | Five equivalent question contracts, two later receipts, no contrary case |

Before choosing a change, compare component cost with the existing 15-second MCP
execution deadline, 5-second SQL timeout and 64 KiB tool result limit. A component
using half the tool deadline, a deadline exhaustion, or repeated equivalent scans
multiplying SQL work warrants a bounded existing-owner comparison. Selector result
bytes are diagnostic and are not the complete presented MCP response. HTTP,
admission, presentation and network costs are excluded from these timings.

Plans contain only whitelisted node/relation/index names, row estimates and
observations, buffer counts and execution time. SQL text, parameter values,
references, credentials and row bodies are not printed. The source revision and
lesson-selector digest identify the measured implementation. Do not treat local
or CI fixture timing as a production SLO or evidence of production behavior.

## Measurement disposition

The managed PostgreSQL CI workload passed on 30 November 2026 in
[verification run 46507742715](https://github.com/Mumma6/flowmark/actions/runs/46507742715).
The tested merge revision was `c06783f018eff1d1dcf27312f09d124d261c2a22`;
lesson-selector SHA-256 was
`33425c1f5916f8348c6c44db11a87616e6023cebc40930844042c6fd3f28725f`.
Each distribution has three measured samples after warm-up; p95 is only a
nearest-rank summary of these samples, not a population latency estimate.

| Workload                                    | SQL statements per read | Median ms | Maximum ms |
| ------------------------------------------- | ----------------------: | --------: | ---------: |
| Sparse                                      |                      44 |     98.27 |     111.49 |
| Noisy with loss                             |                      99 |    194.69 |     201.03 |
| Run cap                                     |                   1,144 |  1,675.86 |   1,708.54 |
| Event cap                                   |                      33 |     64.18 |      68.86 |
| Five equivalent lessons, two later receipts |                   2,288 |  2,908.54 |   3,502.32 |

The run-cap selector examined 100 of 105 eligible runs and reported truncation.
The event-cap case reported truncation and withheld selected cases. Reported loss
remained explicit. Selected case identity/order and counts were stable across
samples; a revoked delegated grant denied the subsequent read. Equivalent lesson
contracts reused the request-local cache: two receipts cost twice the capped
selector's statement count, rather than five times that work per receipt.

Representative EXPLAIN executions were 0.186 ms for the event page and 6.523 ms
for the captured count query. The event page used the existing run timeline index;
the count plan still visited the fixture's 319 runs. These warm, small-table plans
do not justify adding an index or assuming cost stays constant as data grows.
Full sanitized node and buffer summaries are in the linked CI log.

Keep the current storage and request-local cache. None of these measured components
reached the predeclared 7.5-second review threshold or exhausted a deadline.
SQL fan-out remains significant; this is a bounded fixture baseline, not a
production performance guarantee. Distinct question contracts, more later receipts,
concurrent requests, cold caches and larger retained populations can cost more
and are not certified by the equivalent-lesson workload.

Repeat the workload before expanding caps or lesson/receipt limits. A component
at or above 7.5 seconds, deadline exhaustion, or loss of equivalent-contract cache
reuse triggers comparison with a bounded query through the existing persistence
owner before any structural proposal. Preserve case selection, order, loss,
counters, truncation and current grant checks in that comparison. No projection,
index, schema or language change is selected by this measurement.
