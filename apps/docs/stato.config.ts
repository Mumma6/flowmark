import type { StatoConfig } from "stato-docs"
import root from "./content/docs/meta.json"
import concepts from "./content/docs/concepts/meta.json"
import reference from "./content/docs/reference/meta.json"

// Stato has one level of navigation groups. Keep each folder and section visible.
const groups: { title: string; pages: string[] }[] = []
function addFolder(folder: typeof root, path: string, parent?: string) {
  let section = folder.title
  for (const entry of folder.pages) {
    if (entry.startsWith("---")) {
      section = entry.slice(3, -3)
    } else if (entry === "concepts" || entry === "reference") {
      addFolder(
        entry === "concepts" ? concepts : reference,
        path + entry + "/",
        section,
      )
    } else {
      const title = [parent, section].filter(Boolean).join(" / ")
      if (groups.at(-1)?.title !== title) {
        groups.push({ title, pages: [] })
      }
      groups.at(-1)!.pages.push(entry === "index" ? path : path + entry + "/")
    }
  }
}
addFolder(root, "/docs/")

export default {
  site: {
    title: "Flowmark Docs",
    url: "https://docs.flowmark.dev",
    logo: "/flowmark-mark.svg",
    projectLink: { label: "Flowmark", url: "https://flowmark.dev" },
    footer: "Flowmark documentation · Apache License 2.0",
  },
  navigation: groups,
  aliases: { "/": "/docs/introduction/", "/docs/": "/docs/introduction/" },
  references: "./references.ts",
  styles: ["./flowmark.css"],
  themePicker: true,
} satisfies StatoConfig
