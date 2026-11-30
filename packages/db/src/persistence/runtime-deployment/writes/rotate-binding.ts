import { deploymentBindings } from "../../../schema/index.js"
import { Effect } from "effect"
import { Database } from "../../database.js"
import { DatabaseOperation } from "../../database-operation.js"
import { withOwnerProject } from "../../project-access/with-owner-project.js"
import { runQuery } from "../../run-query.js"

type Scope = {
  readonly projectId: string
  readonly repository: string
  readonly service: string
  readonly environment: string
}

export const rotateBinding = Effect.fn("DeploymentStore.rotateBinding")(
  function* (userId: string, scope: Scope, secretHash: string) {
    return yield* withOwnerProject(
      userId,
      scope.projectId,
      Effect.gen(function* () {
        const db = yield* Database
        const [binding] = yield* runQuery(
          DatabaseOperation.DeploymentBinding,
          () =>
            db
              .insert(deploymentBindings)
              .values({ ...scope, secretHash })
              .onConflictDoUpdate({
                target: [
                  deploymentBindings.projectId,
                  deploymentBindings.repository,
                  deploymentBindings.service,
                  deploymentBindings.environment,
                ],
                set: { secretHash },
              })
              .returning({ id: deploymentBindings.id }),
        )
        if (!binding) {
          return yield* Effect.die(
            "Deployment binding insert did not return an identity",
          )
        }
        return binding
      }),
    )
  },
)
