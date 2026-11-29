import Link from "next/link"
import { Badge, FlowmarkMark } from "@flowmark/ui"
import type { ReactNode } from "react"

export function HarnessShell({ children }: { readonly children: ReactNode }) {
  return (
    <div className="min-h-screen">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <h1 className="flex items-center gap-2.5 text-xl font-semibold tracking-tight">
            <FlowmarkMark className="shrink-0 text-primary" />
            SDK diagnostics
          </h1>
          <Link
            href="/evidence"
            className="text-sm underline underline-offset-4"
          >
            Supplied evidence host
          </Link>
        </div>
      </header>
      <main className="mx-auto grid min-w-0 max-w-4xl gap-6 px-5 py-8 sm:px-8">
        <Badge variant="outline" className="justify-self-start">
          Local development only
        </Badge>
        {children}
      </main>
    </div>
  )
}
