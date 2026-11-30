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

Baseline measurement is pending completion of the managed workload. Do not make
storage, index, cache or language changes based on query fan-out alone. Preserve
case selection, order, loss, counters, truncation and current grant checks when
comparing an adjustment.
