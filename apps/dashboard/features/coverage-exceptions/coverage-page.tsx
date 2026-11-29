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
import { authClient } from "../auth/auth-client"
import { isAuthorizationFailure } from "../auth/session-recovery"
import { useTRPCClient } from "../platform/api-trpc"
import { useProject } from "../projects/project-context"
import { DataState } from "../shared/dashboard-components"
import { storedPullRequest } from "./coverage-destination"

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
                        Open the stored pull request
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
                        ? "No stored assessment for this question."
                        : "No stored assessments yet."}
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

export function CoveragePage({ question }: { readonly question?: string }) {
  const client = useTRPCClient()
  const identity = authClient.useSession()
  const project = useProject()
  const projectId = project.current?.id
  const access = identity.data?.session.id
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
  const pending = project.pending || identity.isPending || coverage.isLoading
  const error = project.error ?? coverage.error
  const forbidden = isAuthorizationFailure(error) || (!pending && !access)
  return (
    <section className="mx-auto grid max-w-2xl gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">
        Coverage and exceptions
      </h1>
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
