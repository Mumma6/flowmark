import { coverageQuestion } from "../../../features/coverage-exceptions/coverage-destination"
import { CoveragePage } from "../../../features/coverage-exceptions/coverage-page"

export default async function Page({
  searchParams,
}: {
  readonly searchParams: Promise<{
    readonly [key: string]: string | string[] | undefined
  }>
}) {
  return <CoveragePage question={coverageQuestion(await searchParams)} />
}
