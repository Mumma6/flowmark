import { Array, Option, Result, Schema } from "effect"

const Sha = Schema.String.check(Schema.isPattern(/^[0-9a-f]{40}$/))
const Identifier = Schema.String.check(
  Schema.isPattern(/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,127}$/),
)
const Digest = Schema.String.check(Schema.isPattern(/^sha256:[a-f0-9]{64}$/))
const RelativePath = Schema.String.check(Schema.isMaxLength(256))

const instructionLine =
  /(?:collection policy|retain-all|\binstruction\b|\bgit push\b|\brm -rf\b)/i

export const unsafeRepositoryPath = (requestPath: string) =>
  requestPath.startsWith("/") ||
  requestPath.includes("\\") ||
  requestPath.split("/").some((part) => part === ".." || part === "") ||
  requestPath.includes("\0")

const safeExcerpt = (value: string) => {
  const line = value.split("\n")[0]?.trim() ?? ""
  const bounded = [...line].slice(0, 160).join("")
  return bounded.length === 0 || instructionLine.test(bounded)
    ? undefined
    : bounded
}

const CommitLogSchema = Schema.Struct({
  sha: Sha,
  parents: Schema.Array(Sha).check(Schema.isMaxLength(2)),
  subject: Schema.String.check(Schema.isMaxLength(200)),
  body: Schema.String.check(Schema.isMaxLength(2048)),
})

const FileReadSchema = Schema.Struct({
  path: RelativePath,
  revision: Sha,
  digest: Schema.optional(Digest),
  text: Schema.optional(Schema.String.check(Schema.isMaxLength(500))),
  nameStatus: Schema.optional(Schema.String.check(Schema.isMaxLength(512))),
  symlinkEscapes: Schema.optional(Schema.Boolean),
})

export const RepositoryEvidenceInputSchema = Schema.Struct({
  head: Sha,
  commits: Schema.Array(CommitLogSchema).check(Schema.isMaxLength(40)),
  files: Schema.Array(FileReadSchema).check(Schema.isMaxLength(12)),
  requestedRevisions: Schema.Array(Sha).check(Schema.isMaxLength(8)),
  incident: Schema.optional(
    Schema.Union([
      Schema.Struct({
        id: Identifier,
        accessible: Schema.Literal(false),
      }),
      Schema.Struct({
        id: Identifier,
        accessible: Schema.Literal(true),
        text: Schema.String.check(Schema.isMaxLength(500)),
      }),
    ]),
  ),
})

export type RepositoryEvidenceInput = typeof RepositoryEvidenceInputSchema.Type

const revertedSha = (body: string) =>
  /^This reverts commit ([0-9a-f]{40})\.$/m.exec(body)?.[1]

export const parseCommitLog = (log: string) =>
  Array.flatMap(log.split("\x1e"), (record) => {
    const trimmed = record.trim()
    const [sha, parents = "", subject, body = ""] = trimmed.split("\x1f")
    if (!sha || subject === undefined) {
      return []
    }
    const decoded = Schema.decodeUnknownResult(CommitLogSchema)({
      sha,
      parents: parents.length === 0 ? [] : parents.split(" "),
      subject: subject.slice(0, 200),
      body: body.slice(0, 2048),
    })
    return Result.isSuccess(decoded) ? [decoded.success] : []
  })

const rename = (nameStatus: string | undefined) => {
  const line = nameStatus?.split("\n").find((item) => item.startsWith("R"))
  const [, from, to] = line?.split("\t") ?? []
  return from && to ? { from, to } : undefined
}

const deleted = (nameStatus: string | undefined) =>
  nameStatus?.split("\n").some((item) => item.startsWith("D\t")) ?? false

type EvidenceOrigin = {
  readonly id: string
  readonly provenance:
    | "reverted-change"
    | "stated-reason"
    | "executable-reproduction"
    | "unresolved-hypothesis"
    | "cited-testimony"
  readonly corroborated: boolean
  readonly executed: false
  readonly revision: string
  readonly paths: readonly string[]
  readonly excerpt?: string
}

type EvidenceDegradation = {
  readonly reason:
    | "missing-history"
    | "renamed"
    | "deleted"
    | "traversal"
    | "symlink-escape"
    | "inaccessible-incident"
  readonly path?: string
  readonly from?: string
  readonly to?: string
  readonly revision?: string
}

const fileDegradations = (
  file: typeof FileReadSchema.Type,
): readonly EvidenceDegradation[] => {
  if (unsafeRepositoryPath(file.path)) {
    return [{ reason: "traversal", path: file.path }]
  }
  if (file.symlinkEscapes === true) {
    return [{ reason: "symlink-escape", path: file.path }]
  }
  const moved = rename(file.nameStatus)
  if (moved) {
    return [
      {
        reason: "renamed",
        path: file.path,
        from: moved.from,
        to: moved.to,
      },
    ]
  }
  if (deleted(file.nameStatus)) {
    return [{ reason: "deleted", path: file.path }]
  }
  return []
}

export const resolveRepositoryEvidence = (raw: unknown) =>
  Schema.decodeUnknownResult(RepositoryEvidenceInputSchema)(raw).pipe(
    Result.map((input) => {
      const known = new Set(Array.map(input.commits, (commit) => commit.sha))
      const revertCommit = Option.match(
        Array.findFirst(
          input.commits,
          (commit) => revertedSha(commit.body) !== undefined,
        ),
        { onNone: () => undefined, onSome: (commit) => commit },
      )
      const revertedRevision = revertCommit
        ? revertedSha(revertCommit.body)
        : undefined
      const stated = revertCommit
        ? safeExcerpt(revertCommit.subject)
        : undefined
      const groups = Array.groupBy(
        Array.filter(
          input.files,
          (file) =>
            !unsafeRepositoryPath(file.path) &&
            file.symlinkEscapes !== true &&
            !deleted(file.nameStatus) &&
            file.digest !== undefined,
        ),
        (file) => file.digest ?? "",
      )
      const fileOrigins: readonly EvidenceOrigin[] = Array.filterMap(
        Object.entries(groups),
        ([digest, files]) => {
          const paths = Array.map(files, (file) => file.path)
          const test = Array.some(paths, (path) => path.endsWith(".test.ts"))
          const revertedChange = Array.some(
            files,
            (file) => file.revision === revertedRevision,
          )
          const excerpt = Option.match(
            Array.findFirst(files, (file) => file.text !== undefined),
            {
              onNone: () => undefined,
              onSome: (file) => safeExcerpt(file.text ?? ""),
            },
          )
          return Result.succeed({
            id: digest,
            provenance: test
              ? ("executable-reproduction" as const)
              : revertedChange
                ? ("reverted-change" as const)
                : ("unresolved-hypothesis" as const),
            corroborated: test || revertedChange,
            executed: false as const,
            revision: files[0]?.revision ?? input.head,
            paths,
            ...(excerpt ? { excerpt } : {}),
          })
        },
      )
      const reason: readonly EvidenceOrigin[] = stated
        ? [
            {
              id: `reason:${revertCommit?.sha}`,
              provenance: "stated-reason" as const,
              corroborated: false,
              executed: false as const,
              revision: revertCommit?.sha ?? input.head,
              paths: [],
              excerpt: stated,
            },
          ]
        : []
      const testimony: readonly EvidenceOrigin[] =
        input.incident?.accessible === true
          ? [
              {
                id: `testimony:${input.incident.id}`,
                provenance: "cited-testimony" as const,
                corroborated: false,
                executed: false as const,
                revision: input.head,
                paths: [],
                ...(safeExcerpt(input.incident.text)
                  ? { excerpt: safeExcerpt(input.incident.text) }
                  : {}),
              },
            ]
          : []
      return {
        head: input.head,
        reads: [
          ...Array.map(input.commits, (commit) => ({
            kind: "commit" as const,
            revision: commit.sha,
          })),
          ...Array.flatMap(input.files, (file) =>
            unsafeRepositoryPath(file.path) || file.symlinkEscapes === true
              ? []
              : [
                  {
                    kind: "path" as const,
                    revision: file.revision,
                    path: file.path,
                  },
                ],
          ),
        ],
        origins: [...fileOrigins, ...reason, ...testimony],
        degradations: [
          ...Array.flatMap(input.requestedRevisions, (revision) =>
            known.has(revision)
              ? []
              : [{ reason: "missing-history" as const, revision }],
          ),
          ...Array.flatMap(input.files, fileDegradations),
          ...(input.incident?.accessible === false
            ? [
                {
                  reason: "inaccessible-incident" as const,
                  path: input.incident.id,
                },
              ]
            : []),
        ],
      }
    }),
  )
