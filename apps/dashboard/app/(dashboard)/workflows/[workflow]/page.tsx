import { redirect } from "next/navigation"
import {
  retiredStudioDestination,
  type RetiredStudioParams,
} from "../../../../features/shell/retired-studio-route"

export default async function RetiredWorkflowPage({
  params,
  searchParams,
}: {
  params: Promise<{ workflow: string }>
  searchParams: Promise<RetiredStudioParams>
}) {
  const { workflow } = await params
  redirect(retiredStudioDestination(await searchParams, workflow))
}
