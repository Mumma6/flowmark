import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { test } from "node:test"
import { eq, inArray } from "drizzle-orm"
import { Effect } from "effect"
import { seedLocalDevelopment } from "../../src/cli/seed-local-development.js"
import { createDatabase } from "../../src/client.js"
import {
  DEMO_BROWSER_ORIGINS,
  DEMO_PROJECT_ID,
  DEMO_WORKSPACE_ID,
  DIAGNOSTICS_BROWSER_KEY,
  DIAGNOSTICS_PROJECT_ID,
} from "../../src/fixtures/demo.js"
import { hashApiKey } from "../../src/persistence/index.js"
import { user } from "../../src/schema/auth.js"
import {
  projectApiKeys,
  projectBrowserKeys,
  projectMembers,
  projects,
} from "../../src/schema/index.js"

const url = process.env.TEST_DATABASE_URL

test(
  "local setup provisions browser diagnostics without creating or modifying Fieldwork",
  { skip: !url },
  async () => {
    assert.ok(url)
    const { db, close } = createDatabase(url)
    const userId = randomUUID()
    const localProjects = [DEMO_PROJECT_ID, DIAGNOSTICS_PROJECT_ID]
    const setup = () =>
      Effect.runPromise(seedLocalDevelopment(url, () => Effect.succeed(userId)))

    try {
      await db.insert(user).values({
        id: userId,
        name: "Local setup test",
        email: `${userId}@example.test`,
      })

      await setup()
      const initialProjects = await db
        .select({ id: projects.id })
        .from(projects)
        .where(inArray(projects.id, localProjects))
      assert.deepEqual(initialProjects, [{ id: DIAGNOSTICS_PROJECT_ID }])

      await db.insert(projects).values({
        id: DEMO_PROJECT_ID,
        workspaceId: DEMO_WORKSPACE_ID,
        name: "Existing Fieldwork project",
      })
      await setup()
      const [legacy] = await db
        .select({ name: projects.name })
        .from(projects)
        .where(eq(projects.id, DEMO_PROJECT_ID))
      assert.equal(legacy?.name, "Existing Fieldwork project")

      const members = await db
        .select({
          projectId: projectMembers.projectId,
          role: projectMembers.role,
        })
        .from(projectMembers)
        .where(eq(projectMembers.userId, userId))
      assert.deepEqual(members, [
        { projectId: DIAGNOSTICS_PROJECT_ID, role: "owner" },
      ])

      const browserKeys = await db
        .select({
          projectId: projectBrowserKeys.projectId,
          keyHash: projectBrowserKeys.keyHash,
          allowedOrigins: projectBrowserKeys.allowedOrigins,
        })
        .from(projectBrowserKeys)
        .where(inArray(projectBrowserKeys.projectId, localProjects))
      assert.deepEqual(browserKeys, [
        {
          projectId: DIAGNOSTICS_PROJECT_ID,
          keyHash: hashApiKey(DIAGNOSTICS_BROWSER_KEY),
          allowedOrigins: DEMO_BROWSER_ORIGINS,
        },
      ])
      const serverKeys = await db
        .select({ projectId: projectApiKeys.projectId })
        .from(projectApiKeys)
        .where(inArray(projectApiKeys.projectId, localProjects))
      assert.deepEqual(serverKeys, [])
    } finally {
      await close()
    }
  },
)
