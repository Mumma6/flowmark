import type { StatoConfig } from "stato-docs"

export default {
  site: {
    title: "Flowmark Docs",
    url: "https://docs.flowmark.dev",
    logo: "/flowmark-mark.svg",
    projectLink: { label: "Flowmark", url: "https://flowmark.dev" },
    footer: "Flowmark documentation · Apache License 2.0",
  },
  navigation: { directoryMetadata: "nav.json", unlisted: "error" },
  aliases: { "/": "/docs/introduction/", "/docs/": "/docs/introduction/" },
  references: "./references.ts",
  styles: ["./flowmark.css"],
  themePicker: true,
} satisfies StatoConfig
