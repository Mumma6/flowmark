import type { DeployedArtifactMapping } from "@flowmarkdev/core"
import { Array, Schema } from "effect"
import { describe, expect, it } from "vitest"
import { selectDeployedExperiences } from "../../src/features/workflows/rules/select-deployed-experiences.js"
import { DeployedExperienceReadInput } from "../../src/features/workflows/use-cases/read-deployed-experiences.js"

const bindingId = "aaaa1111-1111-4111-8111-111111111111"
const scope = {
  repository: "example/payments",
  service: "worker",
  environment: "prod",
  bindingId,
}
const digest = (digit: string) => `sha256:${digit.repeat(64)}`
const experience = {
  id: "local-ordering",
  logicalId: "ordering",
  revision: 1,
  contentDigest: digest("b"),
  provenance: "reviewed-source" as const,
}
const mapping = (
  deploymentId: string,
  revision: string,
  experiences: DeployedArtifactMapping["manifest"]["experiences"],
): DeployedArtifactMapping => ({
  ...scope,
  deploymentId,
  manifestDigest: digest(revision),
  receivedAt: "2026-12-01T10:00:00.000Z",
  manifest: {
    version: 1,
    repository: scope.repository,
    revision: revision.repeat(40),
    artifactDigest: digest(revision),
    probes: [],
    experiences,
  },
})

describe("deployed experience selection", () => {
  it("keeps one item per logical revision and preserves split and rollback artifacts", () => {
    const result = selectDeployedExperiences(
      [
        mapping("rollback", "a", [experience]),
        mapping("split", "b", [experience]),
        mapping("successor", "c", [{ ...experience, revision: 2 }]),
        mapping("original", "a", [experience]),
        mapping("old-manifest", "d", undefined),
      ],
      ["rollback", "split", "successor", "original", "old-manifest", "missing"],
      false,
    )
    expect(result.experiences).toHaveLength(2)
    expect(result.experiences[0]).toMatchObject({
      ...experience,
      artifacts: [
        {
          deploymentId: "rollback",
          artifactDigest: digest("a"),
          sourceRevision: "a".repeat(40),
        },
        {
          deploymentId: "split",
          artifactDigest: digest("b"),
          sourceRevision: "b".repeat(40),
        },
        {
          deploymentId: "original",
          artifactDigest: digest("a"),
          sourceRevision: "a".repeat(40),
        },
      ],
    })
    expect(result.experiences[1]).toMatchObject({
      revision: 2,
      artifacts: [{ deploymentId: "successor" }],
    })
    expect(result.limitations).toEqual({
      receiptsTruncated: false,
      experiencesTruncated: false,
      conflictingRevisions: false,
      unavailableDeploymentIds: ["missing"],
      deploymentsWithoutExperience: ["old-manifest"],
    })
  })

  it("withholds conflicting revisions and makes both limits visible", () => {
    const result = selectDeployedExperiences(
      [
        mapping("first", "a", [
          experience,
          ...Array.makeBy(31, (index) => ({
            ...experience,
            logicalId: `item-${index}`,
          })),
        ]),
        mapping("second", "b", [
          { ...experience, contentDigest: digest("c") },
          { ...experience, logicalId: "extra" },
          { ...experience, logicalId: "last" },
        ]),
      ],
      undefined,
      true,
    )
    expect(result.experiences).toHaveLength(32)
    expect(result.experiences).not.toContainEqual(
      expect.objectContaining({ logicalId: experience.logicalId }),
    )
    expect(result.limitations).toMatchObject({
      receiptsTruncated: true,
      experiencesTruncated: true,
      conflictingRevisions: true,
    })
  })

  it("requires exact scope and a bounded set of distinct receipt ids", () => {
    const decode = Schema.decodeUnknownOption(DeployedExperienceReadInput)
    expect(decode(scope)._tag).toBe("Some")
    expect(decode({ ...scope, service: undefined })._tag).toBe("None")
    expect(decode({ ...scope, deploymentIds: [] })._tag).toBe("None")
    expect(decode({ ...scope, deploymentIds: ["same", "same"] })._tag).toBe(
      "None",
    )
    expect(
      decode({
        ...scope,
        deploymentIds: Array.makeBy(13, (index) => `receipt-${index}`),
      })._tag,
    ).toBe("None")
  })
})
