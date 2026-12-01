import { notFound, redirect } from "next/navigation"
import {
  retiredStudioDestination,
  hasRetiredEvidenceSelection,
  type RetiredStudioParams,
} from "../../../features/shell/retired-studio-route"

export default async function RetiredPage({
  searchParams,
}: {
  searchParams: Promise<RetiredStudioParams>
}) {
  const params = await searchParams
  if (hasRetiredEvidenceSelection(params)) {
    notFound()
  }
  redirect(retiredStudioDestination(params))
}
