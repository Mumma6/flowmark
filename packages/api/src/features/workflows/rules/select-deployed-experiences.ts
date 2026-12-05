import type { DeployedArtifactMapping } from "@flowmarkdev/core"
import { Array } from "effect"

const experienceLimit = 32

export const selectDeployedExperiences = (
  mappings: readonly DeployedArtifactMapping[],
  deploymentIds: readonly string[] | undefined,
  receiptsTruncated: boolean,
) => {
  const carried = Array.flatMap(mappings, (mapping) =>
    Array.map(mapping.manifest.experiences ?? [], (experience) => ({
      experience: {
        id: experience.id,
        logicalId: experience.logicalId,
        revision: experience.revision,
        contentDigest: experience.contentDigest,
        provenance: experience.provenance,
      },
      artifact: {
        deploymentId: mapping.deploymentId,
        artifactDigest: mapping.manifest.artifactDigest,
        manifestDigest: mapping.manifestDigest,
        sourceRevision: mapping.manifest.revision,
        receivedAt: mapping.receivedAt,
      },
    })),
  )
  const groups = Object.values(
    Array.groupBy(
      carried,
      ({ experience }) => `${experience.logicalId}:${experience.revision}`,
    ),
  )
  const consistent = Array.filter(groups, ([primary, ...others]) =>
    others.every(
      ({ experience }) =>
        experience.id === primary.experience.id &&
        experience.contentDigest === primary.experience.contentDigest,
    ),
  )
  const availableIds = new Set(
    Array.map(mappings, ({ deploymentId }) => deploymentId),
  )

  return {
    experiences: Array.map(
      consistent.slice(0, experienceLimit),
      ([primary, ...others]) => ({
        ...primary.experience,
        artifacts: [
          primary.artifact,
          ...Array.map(others, ({ artifact }) => artifact),
        ],
      }),
    ),
    limitations: {
      receiptsTruncated,
      experiencesTruncated: consistent.length > experienceLimit,
      conflictingRevisions: groups.length !== consistent.length,
      unavailableDeploymentIds: Array.filter(
        deploymentIds ?? [],
        (id) => !availableIds.has(id),
      ),
      deploymentsWithoutExperience: Array.map(
        Array.filter(mappings, ({ manifest }) => !manifest.experiences?.length),
        ({ deploymentId }) => deploymentId,
      ),
    },
  }
}
