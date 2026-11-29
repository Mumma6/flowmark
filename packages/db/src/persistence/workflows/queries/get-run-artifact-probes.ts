import type { RuntimeProbeReference } from "@flowmarkdev/core"
import { and, eq, sql } from "drizzle-orm"
import { Effect } from "effect"
import {
  deploymentBindings,
  workflowEvents,
  workflowRuns,
  workflows,
} from "../../../schema/index.js"
import { Database } from "../../database.js"
import { DatabaseOperation } from "../../database-operation.js"
import { runQuery } from "../../run-query.js"
import { runTimelineJoins } from "./run-timeline-mapping.js"

const probeLimit = 25

export const getRunArtifactProbes = Effect.fn("getRunArtifactProbes")(
  function* (projectId: string, runId: string) {
    const db = yield* Database
    const observation = workflowEvents.runtimeObservation
    const reference = sql<RuntimeProbeReference>`${observation} #> '{observation,probe}'`
    const environment = sql<string>`${observation} #>> '{binding,environment}'`
    const manifestDigest = sql<string>`${observation} #>> '{binding,manifestDigest}'`
    const probes = yield* runQuery(
      DatabaseOperation.ReadRunArtifactProbes,
      () =>
        db
          .selectDistinct({
            reference,
            environment,
            manifestDigest,
            repository: deploymentBindings.repository,
          })
          .from(workflowEvents)
          .innerJoin(workflowRuns, eq(workflowEvents.runId, workflowRuns.id))
          .innerJoin(workflows, eq(workflowRuns.workflowId, workflows.id))
          .leftJoin(
            deploymentBindings,
            and(
              eq(deploymentBindings.projectId, projectId),
              sql`${deploymentBindings.id}::text = ${observation} #>> '{observation,probe,bindingId}'`,
            ),
          )
          .where(
            and(
              runTimelineJoins(projectId, runId),
              sql`${observation} #>> '{binding,status}' = 'bound'`,
              sql`${observation} #>> '{observation,kind}' = 'observation'`,
              sql`${reference} IS NOT NULL`,
            ),
          )
          .orderBy(
            reference,
            manifestDigest,
            environment,
            deploymentBindings.repository,
          )
          .limit(probeLimit + 1),
    )
    return {
      probes: probes.slice(0, probeLimit),
      truncated: probes.length > probeLimit,
    }
  },
)
