import { redirect } from "next/navigation"
import {
  retiredStudioDestination,
  type RetiredStudioParams,
} from "../../../features/shell/retired-studio-route"

export default async function RetiredPage({
  searchParams,
}: {
  searchParams: Promise<RetiredStudioParams>
}) {
  redirect(retiredStudioDestination(await searchParams))
}
