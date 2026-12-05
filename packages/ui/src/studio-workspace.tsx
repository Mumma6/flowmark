import type { ReactNode } from "react"

/** Presentation only: applications own navigation, queries and authorization. */
export function StudioChrome({
  brand,
  project,
  search,
  account,
  navigation,
  utility,
}: {
  brand: ReactNode
  project: ReactNode
  search: ReactNode
  account: ReactNode
  navigation: ReactNode
  utility?: ReactNode
}) {
  return (
    <>
      <div className="mx-auto flex h-16 max-w-[1680px] items-center justify-between gap-3 px-4 sm:px-8">
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-5">
          {brand}
          <span aria-hidden="true" className="hidden text-border sm:block">
            /
          </span>
          <div className="min-w-0 max-w-[240px] flex-1">{project}</div>
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:gap-4">
          {search}
          {account}
        </div>
      </div>
      <div className="mx-auto flex max-w-[1680px] items-center justify-between gap-3 px-2 sm:px-6">
        {navigation}
        {utility}
      </div>
    </>
  )
}
