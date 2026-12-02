"use client"

import { Badge, Card, CardContent, CardHeader, CardTitle } from "@flowmark/ui"
import type { AppRouter } from "@flowmark/server/trpc"
import type { inferRouterOutputs } from "@trpc/server"
import { useQuery } from "@tanstack/react-query"
import { useSyncExternalStore } from "react"
import { useTRPCClient } from "../../platform/api-trpc"
import { DataState } from "../../shared/dashboard-components"
import { authClient } from "../../auth/auth-client"
import { isAuthorizationFailure } from "../../auth/session-recovery"

export function CitationExampleSummary({
  selection,
  relationship,
}: {
  readonly selection: string
  readonly relationship?: {
    readonly basis: "pinned" | "fresh"
    readonly explanation: string
    readonly roles: readonly string[]
  } | null
}) {
  return (
    <div>
      <h3>
        {relationship ? "Pinned question case" : `${selection} execution`}
      </h3>
      {relationship?.basis === "fresh" ? (
        <p>This is a fresh selection, not the original pinned sample.</p>
      ) : null}
      {relationship ? (
        <>
          <p>{relationship.explanation}</p>
          <p>Probe roles: {relationship.roles.join(", ")}</p>
        </>
      ) : null}
    </div>
  )
}

type ExactCitation = Extract<
  inferRouterOutputs<AppRouter>["run"]["citation"],
  { status: "exact" }
>

export function RuntimeCitationContext({
  revisionClasses,
  lessons,
}: Pick<ExactCitation, "revisionClasses" | "lessons">) {
  return (
    <>
      {revisionClasses?.length ? (
        <div className="grid gap-2 text-sm">
          <ul
            className="flex flex-wrap gap-2"
            aria-label="Sample revision classes"
          >
            {revisionClasses.map((value) => (
              <li key={value}>
                <Badge variant="outline">{value}</Badge>
              </li>
            ))}
          </ul>
          {revisionClasses.includes("reported-current") && (
            <p className="text-muted-foreground">
              This was the latest accepted deployment receipt for the binding
              and environment at selection time. The serving interval remains
              unknown.
            </p>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          The sealed sample has no recorded revision class.
        </p>
      )}
      {lessons?.length ? (
        <section aria-label="Reviewed lessons" className="grid gap-3">
          <h2 className="text-lg font-semibold">Reviewed lessons</h2>
          <ul className="grid gap-3">
            {lessons.map((lesson) => (
              <li
                key={lesson.id}
                className="grid gap-2 rounded-md border p-3 text-sm"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="break-all font-medium">{lesson.id}</span>
                  <Badge variant="outline">{lesson.status}</Badge>
                </div>
                {lesson.status === "reviewed-constraint" && (
                  <>
                    <p>{lesson.statement}</p>
                    {lesson.challengedAssumption ? (
                      <p className="text-muted-foreground">
                        Challenged assumption: {lesson.challengedAssumption}
                      </p>
                    ) : null}
                    <p className="text-muted-foreground">
                      Regression test{" "}
                      <code className="break-all">{lesson.test}</code>
                    </p>
                  </>
                )}
                {lesson.status === "stale" && lesson.staleReason && (
                  <p className="text-muted-foreground">{lesson.staleReason}</p>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  )
}

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange)
  return () => window.removeEventListener("hashchange", onChange)
}

export function RuntimeCitation() {
  const handle = useSyncExternalStore(
    subscribe,
    () => window.location.hash.slice(1),
    () => "",
  )
  const client = useTRPCClient()
  const identity = authClient.useSession()
  const session = identity.data?.session.id
  const citation = useQuery({
    queryKey: ["runtime-citation", session, handle],
    queryFn: ({ signal }) => client.run.citation.mutate({ handle }, { signal }),
    enabled: handle.length > 0 && Boolean(session),
    gcTime: 0,
    retry: false,
    refetchInterval: 30_000,
  })
  const forbidden =
    isAuthorizationFailure(citation.error) ||
    (handle.length > 0 && !identity.isPending && !session)
  const result = forbidden || citation.error ? undefined : citation.data

  return (
    <section className="mx-auto grid w-full max-w-4xl gap-6 p-6">
      <h1 className="text-2xl font-semibold">Cited runtime evidence</h1>
      {!handle && <p>Open the complete citation link from the pull request.</p>}
      {forbidden ? (
        <p role="alert">
          Forbidden. This account cannot open the cited evidence.
        </p>
      ) : (
        <DataState
          pending={identity.isPending || citation.isLoading}
          error={citation.error}
        />
      )}
      {result?.status === "expired-or-invalid" && (
        <p>
          Expired. This citation is no longer valid. Ask the agent for a fresh
          citation. No production case is shown.
        </p>
      )}
      {result?.status === "evidence-unavailable" && (
        <p>
          Unavailable. Some cited evidence can no longer be opened. Ask the
          agent for a fresh citation.
        </p>
      )}
      {result?.status === "exact" && !citation.error && (
        <>
          <p>Refreshed under your current grant.</p>
          <div className="grid gap-1 text-sm text-muted-foreground">
            <p>
              {result.environment} · {result.probe.probeId}
            </p>
            <p className="break-all">Revision {result.revision}</p>
            <p className="break-all">Artifact {result.probe.artifactDigest}</p>
            <p>Selection captured at {result.asOf}.</p>
            <p>
              {result.matchedRuns} matched executions from {result.startedAfter}{" "}
              to {result.startedBefore}.
            </p>
            {result.sampleIncomplete && (
              <p>The original sample was incomplete.</p>
            )}
          </div>
          <RuntimeCitationContext
            revisionClasses={result.revisionClasses}
            lessons={result.lessons}
          />
          {result.limitations?.map((limitation) => (
            <p key={limitation} className="text-sm text-muted-foreground">
              {limitation}
            </p>
          ))}
          {result.examples.map((example) => (
            <Card key={example.runId}>
              <CardHeader>
                <CardTitle className="text-base font-medium">
                  <CitationExampleSummary
                    selection={example.selection}
                    relationship={example.relationship}
                  />
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 text-sm">
                <p>
                  {example.startedAt} · {example.status}
                  {example.outcome && ` · ${example.outcome}`}
                </p>
                <ol className="grid gap-3">
                  {example.events.map(
                    ({
                      id,
                      step,
                      type,
                      timestamp,
                      runtimeObservation: { observation },
                    }) => (
                      <li key={id} className="grid gap-1 border-l pl-3">
                        <p className="font-medium">{step ?? type}</p>
                        <time
                          className="text-muted-foreground"
                          dateTime={timestamp}
                        >
                          {timestamp}
                        </time>
                        {observation.kind === "loss" ? (
                          <p>{observation.count} observations reported lost</p>
                        ) : null}
                      </li>
                    ),
                  )}
                </ol>
              </CardContent>
            </Card>
          ))}
        </>
      )}
    </section>
  )
}
