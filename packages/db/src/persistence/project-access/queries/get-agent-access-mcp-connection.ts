import type {
  RepositoryColdStartStatus,
  RepositoryInstallationStatus,
} from "@flowmarkdev/core"
import { and, asc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm"
import { Array as EffectArray, Effect, Result } from "effect"
import {
  agentAccessGrantProjects,
  oauthClient,
  oauthRefreshToken,
  projectMembers,
  projects,
  repositoryInstallations,
} from "../../../schema/index.js"
import { Database } from "../../database.js"
import { DatabaseOperation } from "../../database-operation.js"
import { runQuery } from "../../run-query.js"

export interface AgentAccessMcpInstallation {
  readonly id: string
  readonly repository: string
  readonly service: string
  readonly environment: string
  readonly status: RepositoryInstallationStatus
  readonly coldStartStatus: RepositoryColdStartStatus
  readonly pullRequestStatus: "opened" | "pr-not-opened"
}

export interface AgentAccessMcpProjectGrant {
  readonly id: string
  readonly name: string
  readonly installationAccess: "diagnostic" | "restricted"
  readonly installations: ReadonlyArray<AgentAccessMcpInstallation>
  readonly moreInstallations: boolean
}

export interface AgentAccessMcpConnectionSnapshot {
  readonly authorizationCodeId: string
  readonly clientId: string
  readonly clientName: string | null
  readonly projects: ReadonlyArray<AgentAccessMcpProjectGrant>
}

/** Active grant family with project allowlist intersected with current membership. */
export const getAgentAccessMcpConnection = Effect.fn(
  "getAgentAccessMcpConnection",
)(function* (input: {
  readonly userId: string
  readonly authorizationCodeId: string
  readonly clientId: string
}) {
  const db = yield* Database
  const activeGrant = db
    .select({ clientName: oauthClient.name })
    .from(oauthRefreshToken)
    .innerJoin(
      oauthClient,
      eq(oauthClient.clientId, oauthRefreshToken.clientId),
    )
    .where(
      and(
        eq(oauthRefreshToken.userId, input.userId),
        eq(oauthRefreshToken.clientId, input.clientId),
        eq(oauthRefreshToken.authorizationCodeId, input.authorizationCodeId),
        isNull(oauthRefreshToken.revoked),
        or(
          isNull(oauthRefreshToken.expiresAt),
          gt(oauthRefreshToken.expiresAt, new Date()),
        ),
      ),
    )
    .limit(1)
    .as("active_grant")

  const memberProjects = db
    .select({ id: projects.id, name: projects.name, role: projectMembers.role })
    .from(projectMembers)
    .innerJoin(projects, eq(projects.id, projectMembers.projectId))
    .innerJoin(
      agentAccessGrantProjects,
      and(
        eq(agentAccessGrantProjects.projectId, projects.id),
        eq(
          agentAccessGrantProjects.authorizationCodeId,
          input.authorizationCodeId,
        ),
      ),
    )
    .where(eq(projectMembers.userId, input.userId))
    .as("member_projects")

  const installationLimit = 12
  const installations = db
    .select({
      id: repositoryInstallations.id,
      repository: repositoryInstallations.repository,
      service: repositoryInstallations.service,
      environment: repositoryInstallations.environment,
      status: repositoryInstallations.status,
      coldStartStatus: repositoryInstallations.coldStartStatus,
      pullRequestStatus: sql<
        AgentAccessMcpInstallation["pullRequestStatus"]
      >`CASE
        WHEN ${repositoryInstallations.prBranch} IS NOT NULL
          AND ${repositoryInstallations.prNumber} IS NOT NULL
          AND ${repositoryInstallations.prUrl} IS NOT NULL
          AND ${repositoryInstallations.prHeadSha} IS NOT NULL THEN 'opened'
        ELSE 'pr-not-opened'
      END`.as("pull_request_status"),
    })
    .from(repositoryInstallations)
    .where(
      and(
        eq(repositoryInstallations.projectId, memberProjects.id),
        inArray(memberProjects.role, ["owner", "viewer"]),
      ),
    )
    .orderBy(
      asc(repositoryInstallations.repository),
      asc(repositoryInstallations.service),
      asc(repositoryInstallations.environment),
    )
    .limit(installationLimit + 1)
    .as("installations")

  const rows = yield* runQuery(
    DatabaseOperation.GetAgentAccessConnectionDetail,
    () =>
      db
        .select({
          clientName: activeGrant.clientName,
          project: {
            id: memberProjects.id,
            name: memberProjects.name,
            role: memberProjects.role,
          },
          installation: {
            id: installations.id,
            repository: installations.repository,
            service: installations.service,
            environment: installations.environment,
            status: installations.status,
            coldStartStatus: installations.coldStartStatus,
            pullRequestStatus: installations.pullRequestStatus,
          },
        })
        .from(activeGrant)
        .leftJoin(memberProjects, sql`true`)
        .leftJoinLateral(installations, sql`true`)
        .orderBy(
          asc(memberProjects.id),
          asc(installations.repository),
          asc(installations.service),
          asc(installations.environment),
        ),
  )
  const firstRow = rows[0]
  if (!firstRow) {
    return undefined
  }
  const visible = EffectArray.filterMap(rows, ({ project, installation }) =>
    project === null
      ? Result.fail(undefined)
      : Result.succeed({ ...project, installation }),
  )
  const grouped = EffectArray.groupBy(visible, (row) => row.id)
  const projectGrants = EffectArray.map(
    Object.values(grouped),
    ([first, ...rest]) => {
      const all = EffectArray.filterMap([first, ...rest], (row) =>
        row.installation === null
          ? Result.fail(undefined)
          : Result.succeed(row.installation),
      )
      return {
        id: first.id,
        name: first.name,
        installationAccess:
          first.role === "business"
            ? ("restricted" as const)
            : ("diagnostic" as const),
        installations: EffectArray.take(all, installationLimit),
        moreInstallations: all.length > installationLimit,
      }
    },
  )
  return {
    authorizationCodeId: input.authorizationCodeId,
    clientId: input.clientId,
    clientName: firstRow.clientName,
    projects: projectGrants,
  } satisfies AgentAccessMcpConnectionSnapshot
})
