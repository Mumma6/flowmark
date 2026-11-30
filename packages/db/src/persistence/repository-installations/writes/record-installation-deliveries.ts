import { and, asc, eq, inArray, sql } from "drizzle-orm"
import { Array, Effect } from "effect"
import { repositoryInstallations } from "../../../schema/index.js"
import { Database } from "../../database.js"
import { DatabaseOperation } from "../../database-operation.js"
import { runQuery } from "../../run-query.js"
import type { RecordInstallationDeliveriesInput } from "../types.js"
import { recordInstallationDeliveryForTarget } from "./record-installation-delivery-for-target.js"

/** Each target commits its receipt and revocation together; retries finish partial batches. */
export const recordInstallationDeliveries = Effect.fn(
  "recordInstallationDeliveries",
)(function* (input: RecordInstallationDeliveriesInput) {
  if (input.repositories?.length === 0) {
    return []
  }
  const db = yield* Database
  const targets = yield* runQuery(
    DatabaseOperation.RepositoryInstallationDelivery,
    () =>
      db
        .select()
        .from(repositoryInstallations)
        .where(
          and(
            eq(repositoryInstallations.host, input.host),
            eq(
              repositoryInstallations.externalInstallationId,
              input.externalInstallationId,
            ),
            input.repositories === null
              ? undefined
              : inArray(
                  sql<string>`lower(${repositoryInstallations.repository})`,
                  Array.map(input.repositories, (repository) =>
                    repository.toLowerCase(),
                  ),
                ),
          ),
        )
        .orderBy(
          asc(repositoryInstallations.projectId),
          asc(repositoryInstallations.id),
        ),
  )
  return yield* Effect.forEach(
    targets,
    (target) =>
      recordInstallationDeliveryForTarget(
        { ...input, repository: target.repository },
        target,
      ),
    { concurrency: 1 },
  )
})
