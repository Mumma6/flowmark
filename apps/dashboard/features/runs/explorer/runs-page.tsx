"use client"

import { Alert, AlertDescription, AlertTitle } from "@flowmark/ui"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { useQuery } from "@tanstack/react-query"
import { useTRPC } from "../../platform/api-trpc"
import { useProject } from "../../projects/project-context"
import { DataState, PageHeading } from "../../shared/dashboard-components"
import { RunExplorer } from "./run-explorer"

function ProjectEvidence() {
  const trpc = useTRPC()
  const workflows = useQuery(trpc.workflow.discover.queryOptions({}))
  return (
    <RunExplorer
      workflowNames={workflows.data?.workflows.map(({ name }) => name)}
    />
  )
}

export function ProjectRuns() {
  const { current, pending, error, retry } = useProject()
  const hasRetiredSelection = useSearchParams().has("selection")
  return (
    <div className="grid min-w-0 gap-6">
      <PageHeading
        title="Evidence"
        description="Inspect recorded executions and open supporting evidence from a citation."
      />
      <DataState pending={pending} error={error} retry={retry} />
      {!pending &&
        !error &&
        (hasRetiredSelection ? (
          <Alert>
            <AlertTitle>Period selection unavailable</AlertTitle>
            <AlertDescription>
              Open a run or citation for the selected evidence.
              <Link href="/runs" className="ml-2 text-primary underline">
                Open Evidence
              </Link>
            </AlertDescription>
          </Alert>
        ) : current?.role === "business" ? (
          <p role="status" className="text-sm text-muted-foreground">
            This project requires diagnostic access to inspect execution
            evidence.
          </p>
        ) : current ? (
          <ProjectEvidence />
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            Select a project to inspect its evidence.
          </p>
        ))}
    </div>
  )
}
