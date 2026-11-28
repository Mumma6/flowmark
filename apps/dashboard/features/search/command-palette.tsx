"use client"

import {
  Button,
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  DialogTrigger,
} from "@flowmark/ui"
import { CircleAlert, History, Link2, Search, Settings } from "lucide-react"
import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import {
  commandPages,
  filterCommandPages,
  type CommandPage,
} from "./command-search"

const pageIcons = {
  connect: Link2,
  runs: History,
  coverage: CircleAlert,
  settings: Settings,
} satisfies Record<CommandPage["id"], typeof Settings>

export function CommandPalette() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const pages = filterCommandPages(commandPages(), query)
  const onOpenChange = (next: boolean) => {
    setOpen(next)
    if (!next) {
      setQuery("")
    }
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key.toLowerCase() !== "k" ||
        event.repeat ||
        event.altKey ||
        (!event.metaKey && !event.ctrlKey)
      ) {
        return
      }
      event.preventDefault()
      setOpen((current) => !current)
      setQuery("")
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])

  return (
    <CommandDialog
      trigger={
        <DialogTrigger
          render={
            <Button
              type="button"
              variant="outline"
              className="size-9 shrink-0 border-transparent bg-transparent px-0 text-muted-foreground shadow-none sm:h-9 sm:w-48 sm:border-border sm:bg-card/60 sm:px-3"
              aria-label="Find a Studio page"
              aria-keyshortcuts="Meta+K Control+K"
              aria-expanded={open}
              aria-haspopup="dialog"
            />
          }
        >
          <Search aria-hidden="true" />
          <span className="hidden min-w-0 flex-1 truncate text-left sm:inline">
            Find a page…
          </span>
        </DialogTrigger>
      }
      open={open}
      onOpenChange={onOpenChange}
      title="Find a Studio page"
      description="Navigate to Connections, Evidence, Coverage or Settings."
      className="top-[8vh] max-h-[84dvh] sm:top-[12vh] sm:max-w-xl"
    >
      <Command
        shouldFilter={false}
        loop
        vimBindings={false}
        label="Studio navigation"
      >
        <CommandInput
          autoFocus
          value={query}
          onValueChange={setQuery}
          placeholder="Search destinations…"
          aria-label="Search destinations"
        />
        <CommandList className="p-2">
          <CommandEmpty>No matching destination.</CommandEmpty>
          <CommandGroup heading="Navigate">
            {pages.map((page) => {
              const Icon = pageIcons[page.id]
              return (
                <CommandItem
                  key={page.id}
                  value={page.id}
                  onSelect={() => {
                    onOpenChange(false)
                    router.push(page.href)
                  }}
                >
                  <Icon aria-hidden="true" />
                  <span>{page.label}</span>
                </CommandItem>
              )
            })}
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
