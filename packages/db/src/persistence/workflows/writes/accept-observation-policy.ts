import {
  RuntimeObservationSchema,
  RepositoryCollectionPolicySchema,
  type WorkflowEvent,
} from "@flowmarkdev/core"
import { and, eq } from "drizzle-orm"
import { Array, Effect, Schema } from "effect"
import { repositoryInstallations } from "../../../schema/index.js"
import { IngestionRejected } from "../../database.js"
import { DatabaseOperation } from "../../database-operation.js"
import type { DatabaseTransaction } from "../../run-transaction.js"
import { runQuery } from "../../run-query.js"

/** Acceptance-time policy only; previously accepted evidence keeps its historical meaning. */
export const acceptObservationPolicy = Effect.fn("acceptObservationPolicy")(
  function* (tx: DatabaseTransaction, projectId: string, event: WorkflowEvent) {
    if (event.type !== "step" || !event.observation?.probe) {
      return
    }
    const bindingId = event.observation.probe.bindingId
    const installations = yield* runQuery(DatabaseOperation.AppendEvent, () =>
      tx
        .select({
          policy: repositoryInstallations.policy,
          status: repositoryInstallations.status,
        })
        .from(repositoryInstallations)
        .where(
          and(
            eq(repositoryInstallations.projectId, projectId),
            eq(repositoryInstallations.bindingId, bindingId),
          ),
        )
        .for("share"),
    )
    // Standalone bindings and legacy unbound envelopes have no installation policy.
    yield* Effect.forEach(installations, (installation) =>
      Effect.gen(function* () {
        const reject = () =>
          new IngestionRejected({ reason: "ObservationPolicy" })
        if (installation.status === "revoked") {
          return yield* reject()
        }
        const policy = yield* Schema.decodeUnknownEffect(
          RepositoryCollectionPolicySchema,
        )(installation.policy).pipe(Effect.mapError(reject))
        const observation = yield* Schema.decodeUnknownEffect(
          RuntimeObservationSchema,
          { onExcessProperty: "error" },
        )(event.observation).pipe(Effect.mapError(reject))
        if (
          observation.kind === "observation" &&
          Array.some(
            observation.references,
            (reference) =>
              !Array.some(
                policy.allowedNamespaces,
                (allowed) =>
                  allowed.kind === reference.kind &&
                  allowed.namespace === reference.namespace,
              ),
          )
        ) {
          return yield* reject()
        }
        const bytes = yield* Effect.try({
          try: () => new TextEncoder().encode(JSON.stringify(event)).byteLength,
          catch: reject,
        })
        if (bytes > policy.maxEventBytes) {
          return yield* reject()
        }
      }),
    )
  },
)
