import { and, eq } from "drizzle-orm"
import { Effect } from "effect"
import { repositoryInstallations } from "../../../schema/index.js"
import { Database } from "../../database.js"
import { DatabaseOperation } from "../../database-operation.js"
import { withActiveProject } from "../../data-lifecycle/with-active-project.js"
import { runQuery } from "../../run-query.js"
import type { StoredRepositoryInstallation } from "../types.js"

export const listRepositoryInstallationsForBinding = Effect.fn(
  "listRepositoryInstallationsForBinding",
)(function* (projectId: string, bindingId: string) {
  return yield* withActiveProject(
    projectId,
    Effect.gen(function* () {
      const db = yield* Database
      const rows = yield* runQuery(
        DatabaseOperation.RepositoryInstallation,
        () =>
          db
            .select()
            .from(repositoryInstallations)
            .where(
              and(
                eq(repositoryInstallations.projectId, projectId),
                eq(repositoryInstallations.bindingId, bindingId),
              ),
            ),
      )
      return rows satisfies ReadonlyArray<StoredRepositoryInstallation>
    }),
  )
})
