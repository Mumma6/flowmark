import {
  RepositoryColdStartStatusSchema,
  RepositoryInstallationStatusSchema,
} from "@flowmarkdev/core"
import { Context, Schema, type Effect } from "effect"
import type { PersistenceError } from "../../../errors.js"

export const DelegatedConnectionProjectSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  installationAccess: Schema.Literals(["diagnostic", "restricted"]),
  installations: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      repository: Schema.String,
      service: Schema.String,
      environment: Schema.String,
      status: RepositoryInstallationStatusSchema,
      coldStartStatus: RepositoryColdStartStatusSchema,
      pullRequestStatus: Schema.Literals(["opened", "pr-not-opened"]),
    }),
  ),
  moreInstallations: Schema.Boolean,
})

export interface GrantFamilySelection {
  readonly subjectUserId: string
  readonly clientId: string
  readonly authorizationCodeId: string
  readonly resource: string
}
export interface DelegatedConnectionSelection {
  readonly userId: string
  readonly clientId: string
  readonly authorizationCodeId: string
}
export interface DelegatedConnectionRecord extends DelegatedConnectionSelection {
  readonly clientName: string | null
  readonly projects: ReadonlyArray<typeof DelegatedConnectionProjectSchema.Type>
}
export type AdmissionDecision = {
  readonly allowed: boolean
  readonly retryAfter: number | null
}

/** Active delegated authority and its durable admission, independent of OAuth/SQL adapters. */
export class DelegatedAccessRepository extends Context.Service<
  DelegatedAccessRepository,
  {
    readonly grantFamily: (
      input: GrantFamilySelection,
    ) => Effect.Effect<string | undefined, PersistenceError>
    readonly connection: (
      input: DelegatedConnectionSelection,
    ) => Effect.Effect<
      Omit<DelegatedConnectionRecord, "userId"> | undefined,
      PersistenceError
    >
    readonly recordAuthenticated: (
      input: DelegatedConnectionSelection & { readonly at: Date },
    ) => Effect.Effect<void, PersistenceError>
    readonly consumeBudget: (
      scope: string,
      maximum: number,
    ) => Effect.Effect<AdmissionDecision, PersistenceError>
  }
>()("@flowmark/api/DelegatedAccessRepository") {}
