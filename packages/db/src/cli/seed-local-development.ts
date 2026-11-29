import { Effect } from "effect"
import { projects, projectBrowserKeys, workspaces } from "../schema/index.js"
import { withCommandDatabase } from "./connection.js"
import {
  DEMO_WORKSPACE_ID,
  DEMO_BROWSER_ORIGINS,
  DIAGNOSTICS_PROJECT_ID,
  DIAGNOSTICS_BROWSER_KEY,
} from "../fixtures/demo.js"
import { addProjectMember } from "../persistence/project-access/writes/add-project-member.js"
import {
  Database,
  type DatabaseError,
  DatabaseOperation,
  hashApiKey,
} from "../persistence/index.js"
import { runQuery } from "../persistence/run-query.js"

export const seedLocalDevelopment = Effect.fn("seedLocalDevelopment")(
  function* (
    url: string,
    provisionLocalUser: (url: string) => Effect.Effect<string, DatabaseError>,
  ) {
    const userId = yield* provisionLocalUser(url)
    yield* withCommandDatabase(url, (db) =>
      Effect.gen(function* () {
        yield* runQuery(DatabaseOperation.Seed, () =>
          db.transaction(async (tx) => {
            await tx
              .insert(workspaces)
              .values({
                id: DEMO_WORKSPACE_ID,
                name: "Flowmark Local Development",
              })
              .onConflictDoNothing()
            await tx
              .insert(projects)
              .values({
                id: DIAGNOSTICS_PROJECT_ID,
                workspaceId: DEMO_WORKSPACE_ID,
                name: "SDK diagnostics (local only)",
              })
              .onConflictDoNothing()
            await tx
              .insert(projectBrowserKeys)
              .values({
                projectId: DIAGNOSTICS_PROJECT_ID,
                keyHash: hashApiKey(DIAGNOSTICS_BROWSER_KEY),
                name: "Diagnostics browser key",
                keyPrefix: DIAGNOSTICS_BROWSER_KEY.slice(0, 16),
                allowedOrigins: DEMO_BROWSER_ORIGINS,
              })
              .onConflictDoNothing()
          }),
        )
        yield* addProjectMember(userId, DIAGNOSTICS_PROJECT_ID).pipe(
          Effect.provideService(Database, db),
        )
      }),
    )
  },
)
