import { and, desc, eq, ne } from "drizzle-orm"
import { Effect } from "effect"
import {
  repositoryCoverageAssessments as assessments,
  repositoryInstallations as installations,
} from "../../../schema/index.js"
import { Database } from "../../database.js"
import { DatabaseOperation } from "../../database-operation.js"
import { runQuery } from "../../run-query.js"

const limit = 200

export const listCoverageAssessments = Effect.fn("listCoverageAssessments")(
  function* (projectId: string, question: string | undefined) {
    const db = yield* Database
    const rows = yield* runQuery(DatabaseOperation.RepositoryInstallation, () =>
      db
        .select({
          installationId: assessments.installationId,
          questionId: assessments.questionId,
          summary: assessments.summary,
          supportExpiresAt: assessments.supportExpiresAt,
          assessedAt: assessments.assessedAt,
        })
        .from(assessments)
        .innerJoin(
          installations,
          and(
            eq(installations.projectId, assessments.projectId),
            eq(installations.id, assessments.installationId),
          ),
        )
        .where(
          and(
            eq(assessments.projectId, projectId),
            ne(installations.status, "revoked"),
            question === undefined
              ? undefined
              : eq(assessments.questionId, question),
          ),
        )
        .orderBy(
          desc(assessments.assessedAt),
          assessments.installationId,
          assessments.questionId,
        )
        .limit(limit + 1),
    )
    return { rows: rows.slice(0, limit), truncated: rows.length > limit }
  },
)
