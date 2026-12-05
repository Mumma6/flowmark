import type { DeployedArtifactMapping } from "@flowmarkdev/core"
import { Array, Effect } from "effect"
import type { ProjectReader } from "../models/project-reader.js"
import { readRuntimeCitation } from "./runtime-citations.js"

/** Citation-derived declarations are disclosed only while their original support is readable. */
export const retainSupportedLessons = Effect.fn("retainSupportedLessons")(
  function* (
    reader: ProjectReader,
    projectId: string,
    secret: string,
    mappings: readonly DeployedArtifactMapping[],
  ) {
    return yield* Effect.forEach(mappings, (mapping) =>
      Effect.gen(function* () {
        const lessons = yield* Effect.filter(
          mapping.manifest.lessons ?? [],
          (lesson) =>
            lesson.evidence.kind === "verified-fixture"
              ? Effect.succeed(true)
              : readRuntimeCitation(secret, lesson.evidence.handle, (id) =>
                  id === projectId ? reader : undefined,
                ).pipe(
                  Effect.map(
                    (citation) =>
                      citation.status === "exact" &&
                      citation.repository === lesson.repository &&
                      citation.environment === mapping.environment &&
                      citation.probe.bindingId === mapping.bindingId,
                  ),
                ),
        )
        const removed = Array.filter(
          mapping.manifest.lessons ?? [],
          (lesson) => !lessons.includes(lesson),
        )
        return {
          ...mapping,
          manifest: {
            ...mapping.manifest,
            lessons,
            experiences: mapping.manifest.experiences?.filter(
              (item) => !removed.some((lesson) => lesson.id === item.logicalId),
            ),
          },
        }
      }),
    )
  },
)
