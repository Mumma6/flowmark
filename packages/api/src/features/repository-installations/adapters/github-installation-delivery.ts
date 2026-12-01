import {
  RepositoryInstallationCreateSchema,
  RepositoryInstallationEventSchema,
} from "@flowmarkdev/core"
import { Array, Effect, Match, Schema } from "effect"
import { InvalidInput } from "../../../errors.js"

const ProviderId = Schema.Number.check(
  Schema.isInt(),
  Schema.isGreaterThan(0),
  Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
)
const Repository = Schema.Struct({
  id: ProviderId,
  full_name: RepositoryInstallationCreateSchema.fields.repository,
})
const Repositories = Schema.Array(Repository).check(Schema.isMaxLength(1000))
const Installation = Schema.Struct({ id: ProviderId })
const DeliveryId = RepositoryInstallationEventSchema.fields.deliveryId
const InstallationEvent = Schema.Struct({
  action: Schema.Literals(["created", "deleted", "suspend"]),
  installation: Installation,
  repositories: Schema.optional(Repositories),
})
const RepositoriesEvent = Schema.Struct({
  action: Schema.Literals(["added", "removed"]),
  installation: Installation,
  repository_selection: Schema.Literals(["all", "selected"]),
  repositories_added: Repositories,
  repositories_removed: Repositories,
})

/** Called only after authenticating the exact raw body. No payload grants authority. */
export const decodeGitHubInstallationDelivery = Effect.fn(
  "decodeGitHubInstallationDelivery",
)(function* (
  eventHeader: string | null,
  deliveryHeader: string | null,
  rawBytes: Uint8Array,
) {
  const rawBody = yield* Effect.try({
    try: () =>
      new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
        rawBytes,
      ),
    catch: () =>
      new InvalidInput({ cause: "GitHub delivery must be valid UTF-8." }),
  })
  const deliveryId = yield* Schema.decodeUnknownEffect(DeliveryId)(
    deliveryHeader,
  ).pipe(
    Effect.mapError(
      () => new InvalidInput({ cause: "Invalid GitHub delivery ID." }),
    ),
  )
  const body = yield* Effect.try({
    try: () => JSON.parse(rawBody) as unknown,
    catch: () => new InvalidInput({ cause: "Invalid GitHub delivery JSON." }),
  })
  const event = yield* Match.value(eventHeader).pipe(
    Match.when("installation", () =>
      Schema.decodeUnknownEffect(InstallationEvent)(body).pipe(
        Effect.flatMap((event) => {
          if (event.action === "created" && !event.repositories?.length) {
            return Effect.fail(
              new InvalidInput({
                cause: "Created installation requires repositories.",
              }),
            )
          }
          return Effect.succeed({
            externalInstallationId: String(event.installation.id),
            action: event.action,
            revoke: event.action !== "created",
            repositories:
              event.action === "created"
                ? Array.map(
                    event.repositories ?? [],
                    (repository) => repository.full_name,
                  )
                : null,
          })
        }),
      ),
    ),
    Match.when("installation_repositories", () =>
      Schema.decodeUnknownEffect(RepositoriesEvent)(body).pipe(
        Effect.flatMap((event) => {
          const repositories =
            event.action === "removed"
              ? event.repositories_removed
              : event.repositories_added
          const conflictingRepositories =
            event.action === "removed"
              ? event.repositories_added
              : event.repositories_removed
          if (repositories.length === 0 || conflictingRepositories.length > 0) {
            return Effect.fail(
              new InvalidInput({
                cause:
                  "Repository selection cannot be resolved from this delivery.",
              }),
            )
          }
          return Effect.succeed({
            externalInstallationId: String(event.installation.id),
            action:
              event.action === "removed" ? "repositories_removed" : "updated",
            revoke: event.action === "removed",
            repositories: Array.map(
              repositories,
              (repository) => repository.full_name,
            ),
          })
        }),
      ),
    ),
    Match.orElse(() =>
      Effect.fail(
        new InvalidInput({ cause: "Unsupported GitHub installation event." }),
      ),
    ),
    Effect.mapError(
      () =>
        new InvalidInput({
          cause: "Invalid or unsupported GitHub installation delivery.",
        }),
    ),
  )
  return { ...event, host: "github" as const, deliveryId, sentAt: null }
})
