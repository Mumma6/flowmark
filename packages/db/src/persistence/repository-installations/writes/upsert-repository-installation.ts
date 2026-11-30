import { randomUUID } from "node:crypto"
import { and, eq } from "drizzle-orm"
import { rotateBinding } from "../../runtime-deployment/writes/rotate-binding.js"
import { revokeGrantFamilyInTransaction } from "../../project-access/writes/revoke-grant-family-in-transaction.js"
import type { FlowmarkDbTransaction } from "../../project-access/writes/revoke-grant-family-in-transaction.js"
import { Effect } from "effect"
import {
  repositoryInstallations,
  repositoryCoverageAssessments,
} from "../../../schema/index.js"
import { Database } from "../../database.js"
import { DatabaseOperation } from "../../database-operation.js"
import { withOwnerProject } from "../../project-access/with-owner-project.js"
import { runQuery } from "../../run-query.js"
import type {
  StoredRepositoryInstallation,
  UpsertRepositoryInstallationInput,
} from "../types.js"

export const upsertRepositoryInstallation = Effect.fn(
  "upsertRepositoryInstallation",
)(function* (userId: string, input: UpsertRepositoryInstallationInput) {
  return yield* withOwnerProject(
    userId,
    input.projectId,
    Effect.gen(function* () {
      const db = yield* Database
      const now = new Date()
      const delegated = input.delegatedGrantFamily
      const bindingId = input.deploymentSecretHash
        ? (yield* rotateBinding(userId, input, input.deploymentSecretHash)).id
        : input.bindingId
      if (!bindingId) {
        return yield* Effect.die("Installation requires a deployment binding")
      }
      const [previous] = yield* runQuery(
        DatabaseOperation.RepositoryInstallation,
        () =>
          db
            .select()
            .from(repositoryInstallations)
            .where(
              and(
                eq(repositoryInstallations.projectId, input.projectId),
                eq(repositoryInstallations.host, input.host),
                eq(repositoryInstallations.repository, input.repository),
                eq(repositoryInstallations.service, input.service),
                eq(repositoryInstallations.environment, input.environment),
              ),
            )
            .for("update"),
      )
      if (
        previous?.delegatedUserId &&
        previous.delegatedClientId &&
        previous.delegatedAuthorizationCodeId
      ) {
        const family = {
          now,
          userId: previous.delegatedUserId,
          clientId: previous.delegatedClientId,
          authorizationCodeId: previous.delegatedAuthorizationCodeId,
          markConsentIntentsRevoked: true,
        }
        yield* runQuery(DatabaseOperation.RepositoryInstallation, () =>
          revokeGrantFamilyInTransaction(
            db as unknown as FlowmarkDbTransaction,
            family,
          ),
        )
      }
      if (previous) {
        yield* runQuery(DatabaseOperation.RepositoryInstallation, () =>
          db
            .delete(repositoryCoverageAssessments)
            .where(
              and(
                eq(repositoryCoverageAssessments.projectId, input.projectId),
                eq(repositoryCoverageAssessments.installationId, previous.id),
              ),
            ),
        )
      }
      const generation = randomUUID()

      const [row] = yield* runQuery(
        DatabaseOperation.RepositoryInstallation,
        () =>
          db
            .insert(repositoryInstallations)
            .values({
              projectId: input.projectId,
              bindingId,
              generation,
              host: input.host,
              runtime: input.runtime,
              repository: input.repository,
              service: input.service,
              environment: input.environment,
              externalInstallationId: input.externalInstallationId,
              policy: input.policy,
              status: "pending-verification",
              coldStartStatus: "pending-deployment-receipt",
              delegatedAuthorizationCodeId:
                delegated?.authorizationCodeId ?? null,
              delegatedClientId: delegated?.clientId ?? null,
              delegatedUserId: delegated ? userId : null,
              revokedAt: null,
              updatedAt: now,
            })
            .onConflictDoUpdate({
              target: [
                repositoryInstallations.projectId,
                repositoryInstallations.host,
                repositoryInstallations.repository,
                repositoryInstallations.service,
                repositoryInstallations.environment,
              ],
              set: {
                bindingId,
                generation,
                runtime: input.runtime,
                externalInstallationId: input.externalInstallationId,
                policy: input.policy,
                coldStartStatus: "pending-deployment-receipt",
                prBranch: null,
                prNumber: null,
                prUrl: null,
                prHeadSha: null,
                verifiedRunId: null,
                verifiedAt: null,
                status: "pending-verification",
                delegatedAuthorizationCodeId:
                  delegated?.authorizationCodeId ?? null,
                delegatedClientId: delegated?.clientId ?? null,
                delegatedUserId: delegated ? userId : null,
                revokedAt: null,
                updatedAt: now,
              },
            })
            .returning(),
      )
      if (!row) {
        return yield* Effect.die(
          "Repository installation upsert did not return a record",
        )
      }
      return row satisfies StoredRepositoryInstallation
    }),
    true,
  )
})
