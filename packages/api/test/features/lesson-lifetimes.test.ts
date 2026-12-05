import {
  GetProjectWorkflowData,
  type GetProjectWorkflowDataService,
} from "../../src/features/workflows/use-cases/get-project-workflow-data.js"
import { Effect } from "effect"
import { describe, expect, it } from "vitest"
import { User } from "../../src/features/workflows/models/project-reader.js"
import { retainSupportedLessons } from "../../src/features/workflows/use-cases/retain-supported-lessons.js"
import type { DeployedArtifactMapping, RuntimeLesson } from "@flowmarkdev/core"

const lesson: RuntimeLesson = {
  version: 1,
  id: "confirmation",
  revision: 1,
  repository: "team/app",
  behaviorId: "confirm",
  behaviorRevision: "1",
  probeId: "confirm",
  path: "src/confirm.ts",
  symbol: "confirm",
  questionId: "confirmation",
  questionRevision: 1,
  sourceRevision: "a".repeat(40),
  test: "test/confirm.test.ts",
  statement:
    "Require a matching logical change before treating a later confirmation as settlement.",
  evidence: { kind: "citation", handle: "v1." + "a".repeat(45) },
}
const mapping: DeployedArtifactMapping = {
  bindingId: "binding",
  deploymentId: "release",
  service: "worker",
  environment: "test",
  receivedAt: "2026-12-01T00:00:00Z",
  manifestDigest: "sha256:" + "a".repeat(64),
  manifest: {
    version: 1,
    repository: "team/app",
    revision: "a".repeat(40),
    artifactDigest: "sha256:" + "b".repeat(64),
    probes: [],
    lessons: [lesson],
    experiences: [
      {
        id: "confirmation",
        logicalId: "confirmation",
        revision: 1,
        provenance: "reviewed-source",
        contentDigest: "sha256:" + "c".repeat(64),
      },
    ],
  },
}
describe("derived lesson lifetime", () => {
  it("removes both citation-derived lesson and matching projection before disclosure", async () => {
    const read = () =>
      Effect.runPromise(
        retainSupportedLessons(
          User({ userId: "owner", projectId: "project" }),
          "project",
          "secret",
          [mapping],
        ).pipe(
          Effect.provideService(
            GetProjectWorkflowData,
            {} as GetProjectWorkflowDataService,
          ),
        ),
      )
    const result = await read()
    expect(result[0]?.manifest.lessons).toEqual([])
    expect(result[0]?.manifest.experiences).toEqual([])
    expect(await read()).toEqual(result)
  })
  it("retains a separately declared repository fixture basis", async () => {
    const fixture = {
      ...mapping,
      manifest: {
        ...mapping.manifest,
        lessons: [
          {
            ...lesson,
            evidence: {
              kind: "verified-fixture" as const,
              fixtureId: "repository-test",
            },
          },
        ],
      },
    }
    const result = await Effect.runPromise(
      retainSupportedLessons(
        User({ userId: "owner", projectId: "project" }),
        "project",
        "secret",
        [fixture],
      ).pipe(
        Effect.provideService(
          GetProjectWorkflowData,
          {} as GetProjectWorkflowDataService,
        ),
      ),
    )
    expect(result[0]?.manifest.lessons).toHaveLength(1)
    expect(result[0]?.manifest.experiences).toHaveLength(1)
  })
})
