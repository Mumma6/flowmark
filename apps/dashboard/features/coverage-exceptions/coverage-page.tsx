"use client"

import type { AppRouter } from "@flowmark/server/trpc"
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
} from "@flowmark/ui"
import { useQuery } from "@tanstack/react-query"
import type { inferRouterOutputs } from "@trpc/server"
import Link from "next/link"
import { useEffect, useState } from "react"
import { authClient } from "../auth/auth-client"
import { isAuthorizationFailure } from "../auth/session-recovery"
import { useTRPCClient } from "../platform/api-trpc"
import { useProject } from "../projects/project-context"
import { DataState } from "../shared/dashboard-components"
import {
  coverageHandoffHandle,
  storedPullRequest,
} from "./coverage-destination"

type Coverage =
  inferRouterOutputs<AppRouter>["repositoryInstallation"]["coverage"]

export function CoverageRows({
  coverage,
  filtered,
}: {
  readonly coverage: Coverage
  readonly filtered: boolean
}) {
  if (coverage.installations.length === 0) {
    return (
      <Alert>
        <AlertTitle>Unavailable</AlertTitle>
        <AlertDescription>
          No repository installations are available for this project.
        </AlertDescription>
      </Alert>
    )
  }
  return (
    <div className="grid gap-4">
      {coverage.installations.map((installation) => {
        const pr = storedPullRequest(installation)
        return (
          <Card key={installation.id}>
            <CardHeader>
              <CardTitle className="break-words">
                {installation.repository}
              </CardTitle>
              <p className="text-sm text-muted-foreground">
                {installation.service} · {installation.environment}
              </p>
            </CardHeader>
            <CardContent className="grid gap-4 text-sm">
              {installation.status === "revoked" ? (
                <Badge variant="outline" className="justify-self-start">
                  revoked
                </Badge>
              ) : (
                <>
                  <div className="grid gap-2">
                    <Badge variant="outline" className="justify-self-start">
                      {installation.coldStartStatus}
                    </Badge>
                    <p>{installation.coldStart.pending}</p>
                    {pr ? (
                      <a
                        href={pr}
                        className="min-h-11 content-center justify-self-start underline underline-offset-4"
                      >
                        Stored installation pull request
                      </a>
                    ) : (
                      <p className="text-muted-foreground">
                        pr-not-opened · Setup files were not opened in a pull
                        request.
                      </p>
                    )}
                  </div>
                  {installation.assessments.length > 0 ? (
                    <ul className="grid gap-3 border-t pt-4">
                      {installation.assessments.map((assessment) => (
                        <li key={assessment.questionId} className="grid gap-1">
                          <p className="text-muted-foreground">
                            Saved assessment
                          </p>
                          <p className="break-all font-medium">
                            {assessment.questionId} · revision{" "}
                            {assessment.questionRevision}
                          </p>
                          <p className="flex flex-wrap items-center gap-2">
                            <Badge variant="secondary">
                              {assessment.status}
                            </Badge>
                            {assessment.limitation !== "none" && (
                              <span>{assessment.limitation}</span>
                            )}
                          </p>
                          <time
                            className="text-muted-foreground"
                            dateTime={assessment.assessedAt}
                          >
                            {assessment.assessedAt}
                          </time>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-muted-foreground">
                      {filtered
                        ? "No saved assessment for this question."
                        : "No saved assessments yet."}
                    </p>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        )
      })}
      {coverage.truncated && (
        <p className="text-sm text-muted-foreground">
          Filter by question to narrow the stored assessments.
        </p>
      )}
    </div>
  )
}

export type CoverageHandoff =
  inferRouterOutputs<AppRouter>["repositoryInstallation"]["openCoverageHandoff"]

export function CoverageHandoffPanel({
  handoff,
}: {
  readonly handoff: CoverageHandoff
}) {
  if (handoff.status === "unavailable") {
    return (
      <Alert>
        <AlertTitle>Handoff unavailable</AlertTitle>
        <AlertDescription>
          This coverage handoff cannot be opened. A guessed verdict, a foreign
          question or a denied viewer returns no protected result.
        </AlertDescription>
      </Alert>
    )
  }
  if (handoff.status === "expired") {
    return (
      <Alert>
        <AlertTitle>Selection expired</AlertTitle>
        <AlertDescription>
          The selection expired. The question {handoff.recoverable.questionId}{" "}
          at revision {handoff.recoverable.questionRevision} can be assessed
          again for {handoff.recoverable.window.start} to{" "}
          {handoff.recoverable.window.end} by supplying the independent
          population. The previous result is not shown.
        </AlertDescription>
      </Alert>
    )
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>Computed selection</CardTitle>
        <p className="text-sm text-muted-foreground">
          This selection is computed and not saved. Supply the independent
          population again to record it. This page does not reproduce the
          previous rate.
        </p>
      </CardHeader>
      <CardContent className="grid gap-2 text-sm">
        <p className="break-all">
          {handoff.scope.questionId} · revision {handoff.scope.questionRevision}
        </p>
        <p>
          {handoff.scope.environment} · {handoff.scope.window.start} to{" "}
          {handoff.scope.window.end}
        </p>
        <time dateTime={new Date(handoff.asOf).toISOString()}>
          As of {new Date(handoff.asOf).toISOString()}
        </time>
        {handoff.saved ? (
          <p>
            Saved assessment · {handoff.saved.status}
            {handoff.saved.limitation !== "none"
              ? ` · ${handoff.saved.limitation}`
              : ""}
          </p>
        ) : (
          <p className="text-muted-foreground">
            No saved assessment for this question.
          </p>
        )}
      </CardContent>
    </Card>
  )
}

export function CoveragePage({ question }: { readonly question?: string }) {
  const client = useTRPCClient()
  const identity = authClient.useSession()
  const project = useProject()
  const projectId = project.current?.id
  const access = identity.data?.session.id
  const [handle, setHandle] = useState<string | undefined>()
  useEffect(() => {
    const read = () => setHandle(coverageHandoffHandle(window.location.hash))
    read()
    window.addEventListener("hashchange", read)
    return () => window.removeEventListener("hashchange", read)
  }, [])
  const coverage = useQuery({
    queryKey: ["repository-coverage", access, projectId, question],
    queryFn: ({ signal }) =>
      client.repositoryInstallation.coverage.query(
        { projectId: projectId ?? "", question },
        { signal },
      ),
    enabled: Boolean(projectId && access),
    retry: false,
    gcTime: 0,
    refetchInterval: 30_000,
  })
  const handoff = useQuery({
    queryKey: ["coverage-handoff", access, projectId, question, handle],
    queryFn: ({ signal }) =>
      client.repositoryInstallation.openCoverageHandoff.query(
        {
          projectId: projectId ?? "",
          handle: handle ?? "",
          questionId: question,
        },
        { signal },
      ),
    enabled: Boolean(projectId && access && handle),
    retry: false,
    gcTime: 0,
  })
  const pending = project.pending || identity.isPending || coverage.isLoading
  const error = project.error ?? coverage.error
  const forbidden = isAuthorizationFailure(error) || (!pending && !access)
  return (
    <section className="mx-auto grid max-w-2xl gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">
        Coverage and exceptions
      </h1>
      <p className="text-sm text-muted-foreground">
        Discovery and fixture readiness stay unknown here. A saved assessment or
        a stored installation pull request does not establish either check.
      </p>
      {forbidden ? (
        <Alert>
          <AlertTitle>Forbidden</AlertTitle>
          <AlertDescription>
            This account cannot read the selected project's coverage.
          </AlertDescription>
        </Alert>
      ) : (
        <>
          <DataState
            pending={pending}
            error={error}
            retry={
              project.error ? project.retry : () => void coverage.refetch()
            }
          />
          {!pending && !error && !projectId && (
            <p className="text-sm text-muted-foreground">
              Select a project to inspect its stored coverage.
            </p>
          )}
          {!pending && !error && projectId && coverage.data && (
            <>
              <form method="get" action="/coverage" className="grid gap-2">
                <label
                  htmlFor="coverage-question"
                  className="text-sm font-medium"
                >
                  Question ID
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    id="coverage-question"
                    name="question"
                    defaultValue={question ?? ""}
                    maxLength={128}
                    className="min-w-48 flex-1"
                  />
                  <Button type="submit" variant="outline">
                    Filter
                  </Button>
                  {question && (
                    <Link
                      href="/coverage"
                      className="text-sm underline underline-offset-4"
                    >
                      Clear filter
                    </Link>
                  )}
                </div>
              </form>
              {handle && handoff.data && (
                <CoverageHandoffPanel handoff={handoff.data} />
              )}
              {handle && handoff.isError && (
                <CoverageHandoffPanel handoff={{ status: "unavailable" }} />
              )}
              <CoverageRows
                coverage={coverage.data}
                filtered={question !== undefined}
              />
            </>
          )}
        </>
      )}
    </section>
  )
}
