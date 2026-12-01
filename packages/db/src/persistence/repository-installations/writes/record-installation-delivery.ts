import { and, eq } from "drizzle-orm"
import { Array, Effect, Option } from "effect"
import { repositoryInstallations } from "../../../schema/index.js"
import { Database } from "../../database.js"
import { DatabaseOperation } from "../../database-operation.js"
import { runQuery } from "../../run-query.js"
import type {
  RecordInstallationDeliveryInput,
  RecordInstallationDeliveryOutcome,
} from "../types.js"
import { recordInstallationDeliveryForTarget } from "./record-installation-delivery-for-target.js"

export const recordInstallationDelivery = Effect.fn(
  "recordInstallationDelivery",
)(function* (input: RecordInstallationDeliveryInput) {
  const db = yield* Database
  const candidates = yield* runQuery(
    DatabaseOperation.RepositoryInstallation,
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
          ),
        ),
  )
  if (candidates.length === 0) {
    return { status: "not-found" } satisfies RecordInstallationDeliveryOutcome
  }
  const exact = Array.findFirst(
    candidates,
    (candidate) => candidate.repository === input.repository,
  )
  if (Option.isNone(exact)) {
    return {
      status: "foreign-repository",
      expectedRepository: candidates[0]!.repository,
    } satisfies RecordInstallationDeliveryOutcome
  }
  const target = exact.value

  return yield* recordInstallationDeliveryForTarget(input, target)
})
