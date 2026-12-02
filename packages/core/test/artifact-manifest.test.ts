import { Result } from "effect"
import { describe, expect, it } from "vitest"
import { createArtifactManifest } from "../src/artifact-manifest.js"
import {
  readExperienceClaim,
  reconcileExperienceItems,
} from "../src/experience-manifest.js"
import { lessonConstraints } from "../src/runtime-lesson.js"

const source = { kind: "source", path: "examples/booking.ts", symbol: "record" }
const probe = {
  probeId: "booking-delivery",
  behaviorId: "booking.reschedule",
  behaviorRevision: "1",
  location: source,
}
const input = {
  version: 1,
  repository: "Mumma6/flowmark",
  revision: "a".repeat(40),
  artifactDigest: `sha256:${"b".repeat(64)}`,
}

describe("artifact manifest", () => {
  it("carries only bounded, scoped lessons with a question and evidence link", () => {
    const lesson = {
      version: 1,
      id: "original-change",
      revision: 1,
      statement: lessonConstraints.laterConfirmation,
      repository: input.repository,
      behaviorId: probe.behaviorId,
      behaviorRevision: probe.behaviorRevision,
      probeId: probe.probeId,
      path: source.path,
      symbol: source.symbol,
      questionId: "booking.receipt-link",
      questionRevision: 1,
      test: "test/booking.test.ts",
      sourceRevision: input.revision,
      evidence: {
        kind: "verified-fixture",
        fixtureId: "booking.receipt-fixture",
      },
    }
    const base = { ...input, probes: [probe] }
    expect(
      createArtifactManifest({ ...base, lessons: [lesson] }).lessons,
    ).toEqual([lesson])
    expect(() =>
      createArtifactManifest({ ...base, lessons: [lesson, lesson] }),
    ).toThrow()
    expect(() =>
      createArtifactManifest({
        ...base,
        lessons: [lesson],
        retiredLessonIds: [lesson.id],
      }),
    ).toThrow()
    for (const invalid of [
      { evidence: undefined },
      { questionId: undefined },
      { repository: "example/other" },
      { statement: "Copy private customer payload here" },
      {
        evidence: { kind: "citation", handle: `hmac-sha256:${"c".repeat(64)}` },
      },
      { test: "../private.test.ts" },
    ]) {
      expect(() =>
        createArtifactManifest({
          ...base,
          lessons: [{ ...lesson, ...invalid }],
        }),
      ).toThrow()
    }
  })

  it("canonicalizes explicit retirements and question revisions and rejects duplicate declarations", () => {
    const base = { ...input, probes: [probe] }
    const retirements = ["old-confirmation", "old-booking"]
    const revisions = [
      { id: "booking.receipt", revision: 2 },
      { id: "booking.confirmation", revision: 3 },
    ]
    expect(
      createArtifactManifest({
        ...base,
        retiredLessonIds: retirements,
        questionRevisions: revisions,
      }),
    ).toMatchObject({
      retiredLessonIds: [...retirements].reverse(),
      questionRevisions: [...revisions].reverse(),
    })
    expect(() =>
      createArtifactManifest({
        ...base,
        retiredLessonIds: [retirements[0], retirements[0]],
      }),
    ).toThrow()
    expect(() =>
      createArtifactManifest({
        ...base,
        questionRevisions: [revisions[0], { ...revisions[0], revision: 3 }],
      }),
    ).toThrow()
  })

  it("keeps identity across a source move and records a declared semantic split", () => {
    const before = createArtifactManifest({ ...input, probes: [probe] })
    const moved = createArtifactManifest({
      ...input,
      probes: [
        { ...probe, location: { ...source, path: "examples/moved.ts" } },
      ],
    })
    expect(moved.probes[0]).toEqual({
      ...before.probes[0],
      location: { ...source, path: "examples/moved.ts" },
    })
    const split = createArtifactManifest({
      ...input,
      probes: [
        { ...probe, behaviorRevision: "2" },
        {
          ...probe,
          probeId: "booking-confirmation",
          behaviorId: "booking.confirmation",
          behaviorRevision: "1",
        },
      ],
    })
    expect(
      split.probes.map(({ behaviorId, behaviorRevision }) => [
        behaviorId,
        behaviorRevision,
      ]),
    ).toEqual([
      ["booking.confirmation", "1"],
      ["booking.reschedule", "2"],
    ])
  })

  it("keeps generated and ambiguous locations explicit and canonical", () => {
    const a = { path: "a.ts", symbol: "record" }
    const b = { path: "b.ts", symbol: "record" }
    const generated = {
      ...probe,
      probeId: "generated-probe",
      location: { kind: "generated", path: "generated/booking.js" },
    }
    const ambiguous = (candidates: readonly (typeof a)[]) => ({
      ...probe,
      location: { kind: "ambiguous", candidates },
    })
    const first = createArtifactManifest({
      ...input,
      probes: [generated, ambiguous([b, a])],
    })
    const second = createArtifactManifest({
      ...input,
      probes: [ambiguous([a, b]), generated],
    })
    expect(JSON.stringify(first)).toBe(JSON.stringify(second))
    expect(first.probes).toEqual([ambiguous([a, b]), generated])
  })

  it("rejects duplicate probes and unsafe source paths", () => {
    expect(() =>
      createArtifactManifest({ ...input, probes: [probe, probe] }),
    ).toThrow()
    expect(() =>
      createArtifactManifest({
        ...input,
        probes: [
          { ...probe, location: { ...source, path: "examples/../secrets.ts" } },
        ],
      }),
    ).toThrow()
  })

  it("keeps an old manifest verifiable and maps a legacy lesson to one experience item", () => {
    const lesson = {
      version: 1 as const,
      id: "original-change",
      revision: 1,
      statement: lessonConstraints.laterConfirmation,
      repository: input.repository,
      behaviorId: probe.behaviorId,
      behaviorRevision: probe.behaviorRevision,
      probeId: probe.probeId,
      path: source.path,
      symbol: source.symbol,
      questionId: "booking.receipt-link",
      questionRevision: 1,
      test: "test/booking.test.ts",
      sourceRevision: input.revision,
      evidence: {
        kind: "verified-fixture" as const,
        fixtureId: "booking.receipt-fixture",
      },
    }
    const base = { ...input, probes: [probe] }
    const previous = createArtifactManifest({ ...base, lessons: [lesson] })
    expect(previous).not.toHaveProperty("experiences")
    expect(JSON.stringify(previous)).toBe(
      JSON.stringify(createArtifactManifest(previous)),
    )
    const experience = {
      id: "original-change",
      logicalId: "original-change",
      revision: 1,
      contentDigest: `sha256:${"c".repeat(64)}`,
      provenance: "reviewed-source" as const,
    }
    const carried = createArtifactManifest({
      ...base,
      lessons: [lesson],
      experiences: [experience],
      retiredLessonIds: ["retired-note"],
    })
    expect(carried.experiences).toEqual([experience])
    expect(carried.retiredLessonIds).toEqual(["retired-note"])
    const items = reconcileExperienceItems(
      carried.lessons ?? [],
      carried.experiences ?? [],
    )
    expect(Result.isSuccess(items)).toBe(true)
    if (Result.isSuccess(items)) {
      expect(items.success).toEqual([
        { logicalId: "original-change", revision: 1, from: "legacy-lesson" },
      ])
    }
    expect(() =>
      createArtifactManifest({
        ...base,
        lessons: [lesson],
        experiences: [{ ...experience, revision: 2 }],
      }),
    ).toThrow()
    expect(() =>
      createArtifactManifest({
        ...base,
        experiences: [{ ...experience, excerpt: "private account text" }],
      }),
    ).toThrow()
    expect(() =>
      createArtifactManifest({
        ...base,
        experiences: [experience],
        retiredLessonIds: [experience.logicalId],
      }),
    ).toThrow()
  })

  it("keeps a reviewed source local and refuses a mismatched receipt", () => {
    const sourceExperience = {
      id: "import-concurrency",
      logicalId: "import-concurrency",
      revision: 1,
      contentDigest: `sha256:${"c".repeat(64)}`,
      provenance: "reviewed-source" as const,
      repository: input.repository,
    }
    expect(readExperienceClaim(sourceExperience)).toMatchObject({
      guidance: "local",
      provenance: "reviewed-source",
      reviewed: false,
    })
    expect(
      readExperienceClaim({
        acceptance: "local-unreviewed",
        id: "import-concurrency",
        revision: 1,
        repository: input.repository,
      }),
    ).toMatchObject({ guidance: "none", reason: "unmerged-draft" })
    const manifest = {
      repository: input.repository,
      artifactDigest: input.artifactDigest,
      revision: input.revision,
    }
    const receipt = {
      ...manifest,
      carriedContentDigest: sourceExperience.contentDigest,
    }
    expect(
      readExperienceClaim(sourceExperience, { manifest, receipt }),
    ).toMatchObject({
      guidance: "carried",
      provenance: "deployment-receipt",
      reviewed: false,
    })
    for (const mismatch of [
      { repository: "example/other" },
      { artifactDigest: `sha256:${"d".repeat(64)}` },
      { revision: "f".repeat(40) },
      { carriedContentDigest: `sha256:${"e".repeat(64)}` },
    ]) {
      expect(
        readExperienceClaim(sourceExperience, {
          manifest,
          receipt: { ...receipt, ...mismatch },
        }),
      ).toMatchObject({ guidance: "none", reason: "receipt-mismatch" })
    }
  })
})
