import { fetchRequestHandler } from "@trpc/server/adapters/fetch"
import { describe, expect, it } from "vitest"
import { appRouter } from "../src/adapters/trpc/router"
import { Schema, Option } from "effect"
import { InviteProjectSchema } from "@flowmark/api"

describe("retired evidence contracts", () => {
  it.each([
    "investigations.get",
    "sharedInvestigations.get",
    "evidenceCaptures.get",
    "businessEvidence.read",
  ])("does not expose %s for any supplied project or ID", async (path) => {
    const response = await fetchRequestHandler({
      endpoint: "/api/trpc",
      router: appRouter,
      req: new Request(
        `http://localhost/api/trpc/${path}?input=${encodeURIComponent(JSON.stringify({ projectId: "foreign", id: "private-object" }))}`,
      ),
      createContext: () => ({ request: new Request("http://localhost") }),
    })
    expect(response.status).toBe(404)
    const body = await response.text()
    expect(body).not.toContain("private-object")
    expect(body).not.toContain("foreign")
  })
  it("rejects the retired business role before dispatch", () => {
    const decoded = Schema.decodeUnknownOption(InviteProjectSchema)({
      projectId: "00000000-0000-4000-8000-000000000001",
      currentSessionId: "session",
      email: "test@example.test",
      password: "password",
      role: "business",
    })
    expect(Option.isNone(decoded)).toBe(true)
  })
})
