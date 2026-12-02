import type { RepositoryCollectionPolicy } from "@flowmarkdev/core"
import type { StoredRepositoryInstallation } from "@flowmark/db/persistence"
import { Array, Match } from "effect"

export type ReceiptScope = {
  readonly bindingId: string
  readonly repository: string
  readonly service: string
  readonly environment: string
}

export type PolicyDecision =
  | { readonly kind: "effective"; readonly policy: RepositoryCollectionPolicy }
  | { readonly kind: "unavailable" | "revoked" | "ambiguous" | "foreign" }

const sameScope = (
  installation: StoredRepositoryInstallation,
  scope: ReceiptScope,
) =>
  installation.repository === scope.repository &&
  installation.service === scope.service &&
  installation.environment === scope.environment

export const policyFromRows = (
  rows: ReadonlyArray<StoredRepositoryInstallation>,
  scope: ReceiptScope,
): PolicyDecision => {
  const scoped = Array.filter(rows, (row) => sameScope(row, scope))
  const active = Array.filter(scoped, (row) => row.status !== "revoked")
  if (active.length > 1) {
    return { kind: "ambiguous" }
  }
  const selected = active[0]
  if (selected) {
    return { kind: "effective", policy: selected.policy }
  }
  return Array.some(scoped, (row) => row.status === "revoked")
    ? { kind: "revoked" }
    : { kind: "unavailable" }
}

export const policyFromInstallation = (
  installation: StoredRepositoryInstallation | null,
  scope: ReceiptScope,
): PolicyDecision => {
  if (!installation) {
    return { kind: "unavailable" }
  }
  if (
    installation.bindingId !== scope.bindingId ||
    !sameScope(installation, scope)
  ) {
    return { kind: "foreign" }
  }
  return installation.status === "revoked"
    ? { kind: "revoked" }
    : { kind: "effective", policy: installation.policy }
}

export const policyExplanation = (
  decision: Exclude<PolicyDecision, { kind: "effective" }>,
) =>
  Match.value(decision.kind).pipe(
    Match.when(
      "unavailable",
      () => "Installation policy is unavailable. No capture is proposed.",
    ),
    Match.when(
      "revoked",
      () => "The installation is revoked. No capture is proposed.",
    ),
    Match.when(
      "ambiguous",
      () =>
        "Installation policy is ambiguous for this receipt. No capture is proposed.",
    ),
    Match.when(
      "foreign",
      () =>
        "The receipt binding does not match the installation. No capture is proposed.",
    ),
    Match.exhaustive,
  )
