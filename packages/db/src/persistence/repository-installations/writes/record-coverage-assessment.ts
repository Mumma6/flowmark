import { and, eq, lte, ne } from "drizzle-orm"
import { Effect } from "effect"
import {
  repositoryCoverageAssessments as assessments,
  repositoryInstallations as installations,
} from "../../../schema/index.js"
import { withActiveProject } from "../../data-lifecycle/with-active-project.js"
import { Database } from "../../database.js"
import { DatabaseOperation } from "../../database-operation.js"
import { ProjectReadSubject } from "../../project-access/read-subject.js"
import { runQuery } from "../../run-query.js"

export const recordCoverageAssessment = Effect.fn("recordCoverageAssessment")(
  function* (
    input: typeof assessments.$inferInsert,
    bindingId: string,
    generation: string,
  ) {
    return yield* withActiveProject(
      input.projectId,
      Effect.gen(function* () {
        const db = yield* Database
        const [installation] = yield* runQuery(
          DatabaseOperation.RepositoryInstallation,
          () =>
            db
              .select({ id: installations.id })
              .from(installations)
              .where(
                and(
                  eq(installations.projectId, input.projectId),
                  eq(installations.id, input.installationId),
                  eq(installations.bindingId, bindingId),
                  eq(installations.generation, generation),
                  ne(installations.status, "revoked"),
                ),
              )
              .for("update"),
        )
        if (!installation) {
          return "installation-unavailable" as const
        }
        const [saved] = yield* runQuery(
          DatabaseOperation.RepositoryInstallation,
          () =>
            db
              .insert(assessments)
              .values(input)
              .onConflictDoUpdate({
                target: [
                  assessments.projectId,
                  assessments.installationId,
                  assessments.questionId,
                ],
                set: {
                  summary: input.summary,
                  assessedAt: input.assessedAt,
                  supportExpiresAt: input.supportExpiresAt,
                },
                setWhere: lte(assessments.assessedAt, input.assessedAt),
              })
              .returning({ questionId: assessments.questionId }),
        )
        return saved ? ("recorded" as const) : ("superseded" as const)
      }),
      "current",
    ).pipe(Effect.provideService(ProjectReadSubject, undefined))
  },
)
