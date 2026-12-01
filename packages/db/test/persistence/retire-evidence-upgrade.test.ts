import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { sql } from "drizzle-orm"
import { Effect } from "effect"
import { createDatabase } from "../../src/client.js"

const url = process.env.TEST_DATABASE_URL
test(
  "retirement migration removes obsolete evidence and business access without promoting roles or skipping cleanup",
  { skip: !url },
  async () => {
    const connection = createDatabase(url!)
    const statements = readFileSync(
      new URL(
        "../../migrations/0045_retire_legacy_evidence.sql",
        import.meta.url,
      ),
      "utf8",
    )
      .split("--> statement-breakpoint")
      .filter((s) => s.trim() && !/\bFUNCTION\b/.test(s))
    try {
      await connection.db.transaction(async (tx) => {
        // Transaction-local shadows cover table/role/phase conversion only.
        // Function changes run in the managed full migration and existing lifecycle integration suite.
        // No shared test data or public function is changed here.
        const setup = [
          "CREATE TEMP TABLE evidence_captures (id int) ON COMMIT DROP",
          "CREATE TEMP TABLE project_evidence_publications (id int) ON COMMIT DROP",
          "CREATE TEMP TABLE saved_investigations (id int) ON COMMIT DROP",
          "CREATE TEMP TABLE shared_investigations (id int) ON COMMIT DROP",
          "CREATE TEMP TABLE project_members (user_id text, project_id text, role text CONSTRAINT project_members_role_check CHECK(role IN ('owner','viewer','business'))) ON COMMIT DROP",
          "CREATE TEMP TABLE project_invitations (role text CONSTRAINT project_invitation_role_check CHECK(role IN ('viewer','business'))) ON COMMIT DROP",
          "CREATE TEMP TABLE agent_access_grant_projects (authorization_code_id text, project_id text) ON COMMIT DROP",
          "CREATE TEMP TABLE oauth_refresh_token (authorization_code_id text, user_id text) ON COMMIT DROP",
          "CREATE TEMP TABLE data_lifecycle_operations (state text, phase int, scope jsonb) ON COMMIT DROP",
          "CREATE TEMP TABLE account_lifecycle_operations (state text, phase int) ON COMMIT DROP",
          "INSERT INTO project_members VALUES ('o','p','owner'),('v','p','viewer'),('b','p','business')",
          "INSERT INTO project_invitations VALUES ('viewer'),('business')",
          "INSERT INTO oauth_refresh_token VALUES ('business-family','b'),('viewer-family','v')",
          "INSERT INTO agent_access_grant_projects VALUES ('business-family','p'),('viewer-family','p')",
          "INSERT INTO data_lifecycle_operations VALUES ('purging',6,'{\"kind\":\"project\"}'),('purging',7,'{\"kind\":\"project\"}'),('purging',7,'{\"kind\":\"runs\"}')",
          "INSERT INTO account_lifecycle_operations VALUES ('purging',12),('purging',13),('previewed',13)",
        ]
        await Effect.runPromise(
          Effect.forEach(
            [...setup, ...statements],
            (text) => Effect.tryPromise(() => tx.execute(sql.raw(text))),
            { concurrency: 1 },
          ),
        )
        const tables = await tx.execute<{ name: string | null }>(
          sql`SELECT to_regclass('pg_temp.evidence_captures')::text AS name UNION ALL SELECT to_regclass('pg_temp.project_evidence_publications')::text UNION ALL SELECT to_regclass('pg_temp.saved_investigations')::text UNION ALL SELECT to_regclass('pg_temp.shared_investigations')::text`,
        )
        assert.deepEqual(
          tables.map((r) => r.name),
          [null, null, null, null],
        )
        const members = await tx.execute(
          sql`SELECT user_id,role FROM project_members ORDER BY user_id`,
        )
        assert.deepEqual(
          [...members],
          [
            { user_id: "o", role: "owner" },
            { user_id: "v", role: "viewer" },
          ],
        )
        assert.deepEqual(
          [
            ...(await tx.execute(
              sql`SELECT authorization_code_id FROM agent_access_grant_projects`,
            )),
          ],
          [{ authorization_code_id: "viewer-family" }],
        )
        assert.deepEqual(
          [...(await tx.execute(sql`SELECT role FROM project_invitations`))],
          [{ role: "viewer" }],
        )
        assert.deepEqual(
          (
            await tx.execute<{ phase: number }>(
              sql`SELECT phase FROM data_lifecycle_operations ORDER BY phase`,
            )
          ).map((r) => r.phase),
          [6, 6, 7],
        )
        assert.deepEqual(
          (
            await tx.execute<{ phase: number }>(
              sql`SELECT phase FROM account_lifecycle_operations ORDER BY phase`,
            )
          ).map((r) => r.phase),
          [12, 12, 13],
        )
      })
    } finally {
      await connection.close()
    }
  },
)
