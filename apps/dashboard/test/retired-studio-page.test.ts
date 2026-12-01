import { describe, expect, it, vi } from "vitest"
import RetiredPage from "../app/(dashboard)/investigations/page"

vi.mock("next/navigation", () => ({
  redirect: (href: string) => {
    throw new Error(`redirect:${href}`)
  },
  notFound: () => {
    throw new Error("retired-not-found")
  },
}))

describe("retired investigation page", () => {
  it.each([
    { shared: "unknown" },
    { capture: "expired" },
    { saved: "revoked" },
    { shared: ["a", "b"], project: "foreign" },
  ])(
    "returns not found without rendering legacy objects %j",
    async (params) => {
      await expect(
        RetiredPage({ searchParams: Promise.resolve(params) }),
      ).rejects.toThrow("retired-not-found")
    },
  )
  it("keeps valid run and citation navigation even alongside retired selectors", async () => {
    const runId = "11111111-1111-4111-8111-111111111111"
    await expect(
      RetiredPage({ searchParams: Promise.resolve({ runId, capture: "old" }) }),
    ).rejects.toThrow(`redirect:/runs/${runId}`)
    await expect(
      RetiredPage({
        searchParams: Promise.resolve({ citation: "v1.sealed", shared: "old" }),
      }),
    ).rejects.toThrow("redirect:/runs/citation#v1.sealed")
  })
})
