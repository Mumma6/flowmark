import { readAuthSecret } from "@flowmark/auth"
import {
  RepositoryInstallationBootstrapInputSchema,
  RepositoryInstallationPlanReadSchema,
  RepositoryInstallationCreateSchema,
  RepositoryInstallationRevokeSchema,
  RepositoryInstallationVerifyReadbackSchema,
  RepositoryInstallations,
  RepositoryCoverageInput,
  RecordRepositoryCoverageInput,
  OpenCoverageHandoffInput,
  ConfigurationError,
} from "@flowmark/api"
import { Effect, Schema } from "effect"
import { t } from "./context"
import { readQuery, sessionQuery } from "./execution"
import { UuidSchema } from "./schemas"

const ProjectIdInput = Schema.toStandardSchemaV1(
  Schema.Struct({ projectId: UuidSchema }),
)

export const repositoryInstallationRouter = t.router({
  coverage: t.procedure
    .input(
      Schema.toStandardSchemaV1(RepositoryCoverageInput, {
        parseOptions: { onExcessProperty: "error" },
      }),
    )
    .query(({ ctx, input }) =>
      sessionQuery(ctx.request, (userId) =>
        Effect.flatMap(RepositoryInstallations, (installations) =>
          installations.coverage(userId, input),
        ),
      ),
    ),
  openCoverageHandoff: t.procedure
    .input(
      Schema.toStandardSchemaV1(OpenCoverageHandoffInput, {
        parseOptions: { onExcessProperty: "error" },
      }),
    )
    .query(({ ctx, input }) =>
      sessionQuery(ctx.request, (userId) =>
        readAuthSecret().pipe(
          Effect.mapError((error) => new ConfigurationError({ cause: error })),
          Effect.flatMap((secret) =>
            Effect.flatMap(RepositoryInstallations, (installations) =>
              installations.openCoverageHandoff(userId, secret, input),
            ),
          ),
        ),
      ),
    ),
  recordCoverage: t.procedure
    .input(
      Schema.toStandardSchemaV1(RecordRepositoryCoverageInput, {
        parseOptions: { onExcessProperty: "error" },
      }),
    )
    .mutation(({ ctx, input }) =>
      sessionQuery(ctx.request, (userId) =>
        Effect.flatMap(RepositoryInstallations, (installations) =>
          installations.recordCoverage(userId, input),
        ),
      ),
    ),
  list: t.procedure
    .input(ProjectIdInput)
    .query(({ ctx, input }) =>
      sessionQuery(ctx.request, (userId) =>
        Effect.flatMap(RepositoryInstallations, (installations) =>
          installations.list(userId, input.projectId),
        ),
      ),
    ),
  connect: t.procedure
    .input(Schema.toStandardSchemaV1(RepositoryInstallationCreateSchema))
    .mutation(({ ctx, input }) =>
      sessionQuery(ctx.request, (userId) =>
        Effect.flatMap(RepositoryInstallations, (installations) =>
          installations.connect(userId, input),
        ),
      ),
    ),
  revoke: t.procedure
    .input(Schema.toStandardSchemaV1(RepositoryInstallationRevokeSchema))
    .mutation(({ ctx, input }) =>
      sessionQuery(ctx.request, (userId) =>
        Effect.flatMap(RepositoryInstallations, (installations) =>
          installations.revoke(userId, input),
        ),
      ),
    ),
  verifyDisposableReadback: t.procedure
    .input(
      Schema.toStandardSchemaV1(RepositoryInstallationVerifyReadbackSchema),
    )
    .mutation(({ ctx, input }) =>
      readQuery(ctx.request, (reader) =>
        Effect.flatMap(RepositoryInstallations, (installations) =>
          installations.verifyDisposableReadback(reader, input),
        ),
      ),
    ),
  readBootstrapPlan: t.procedure
    .input(
      Schema.toStandardSchemaV1(RepositoryInstallationPlanReadSchema, {
        parseOptions: { onExcessProperty: "error" },
      }),
    )
    .query(({ ctx, input }) =>
      sessionQuery(ctx.request, (userId) =>
        Effect.flatMap(RepositoryInstallations, (installations) =>
          installations.readBootstrapPlan(userId, input),
        ),
      ),
    ),
  prepareBootstrapPr: t.procedure
    .input(
      Schema.toStandardSchemaV1(RepositoryInstallationBootstrapInputSchema),
    )
    .mutation(({ ctx, input }) =>
      sessionQuery(ctx.request, (userId) =>
        Effect.flatMap(RepositoryInstallations, (installations) =>
          installations.prepareBootstrapPr(userId, input),
        ),
      ),
    ),
})
