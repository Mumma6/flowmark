import { Array, Effect, Schema } from "effect"
import { InvalidInput } from "../../../errors.js"
import {
  DeploymentBindingInput,
  DeploymentReadInput,
} from "../../runtime-deployment/use-cases/deployments.js"
import type { ProjectReader } from "../models/project-reader.js"
import { selectDeployedExperiences } from "../rules/select-deployed-experiences.js"
import { GetProjectWorkflowData } from "./get-project-workflow-data.js"

const { repository, service, environment } = DeploymentBindingInput.fields
const { bindingId, deploymentId } = DeploymentReadInput.fields

export const DeployedExperienceReadInput = Schema.Struct({
  repository,
  service,
  environment,
  bindingId,
  deploymentIds: Schema.optional(
    Schema.Array(deploymentId).check(
      Schema.isMinLength(1),
      Schema.isMaxLength(12),
      Schema.makeFilter((ids) => Array.dedupe(ids).length === ids.length),
    ),
  ),
})

export const readDeployedExperiences = Effect.fn("readDeployedExperiences")(
  function* (reader: ProjectReader, raw: unknown) {
    const input = yield* Schema.decodeUnknownEffect(
      DeployedExperienceReadInput,
      {
        onExcessProperty: "error",
      },
    )(raw).pipe(
      Effect.mapError(
        () =>
          new InvalidInput({ cause: "Invalid deployed experience request." }),
      ),
    )
    const { repository, environment, service, bindingId, deploymentIds } = input
    const reads = yield* GetProjectWorkflowData
    const { mappings, truncated } = yield* reads.artifactMappings(reader, {
      repository,
      environment,
      activeBinding: { service, bindingId, deploymentIds },
    })
    const scoped = Array.filter(
      mappings,
      (mapping) =>
        mapping.bindingId === bindingId &&
        mapping.service === service &&
        mapping.environment === environment &&
        mapping.manifest.repository === repository &&
        (deploymentIds === undefined ||
          deploymentIds.includes(mapping.deploymentId)),
    )
    return {
      status:
        scoped.length === 0 ? ("unavailable" as const) : ("available" as const),
      scope: { repository, environment, service, bindingId },
      ...selectDeployedExperiences(
        Array.map(scoped, (mapping) => ({
          ...mapping,
          manifest: {
            ...mapping.manifest,
            experiences: mapping.manifest.experiences?.filter(
              (item) =>
                !mapping.manifest.lessons?.some(
                  (lesson) =>
                    lesson.id === item.logicalId &&
                    lesson.evidence.kind === "citation",
                ),
            ),
          },
        })),
        deploymentIds,
        truncated,
      ),
    }
  },
)
