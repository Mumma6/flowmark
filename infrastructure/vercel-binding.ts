import * as pulumi from "@pulumi/pulumi"
import * as vercel from "@pulumiverse/vercel"
import { Match, Result, Schema } from "effect"

export type BindingScope = "preview" | "staging" | "production" | "shared"

const deploymentScope = Match.type<BindingScope>().pipe(
  Match.when("preview", () => ({ targets: ["preview"] })),
  Match.when("staging", () => ({
    targets: ["preview"],
    gitBranch: "staging",
  })),
  Match.when("production", () => ({ targets: ["production"] })),
  Match.when("shared", () => ({ targets: ["production", "preview"] })),
  Match.exhaustive,
)

export const bindingName = (app: string, scope: BindingScope, key: string) =>
  `${app.toLowerCase()}-${scope === "shared" ? "production" : scope}-${key.toLowerCase().replaceAll("_", "-")}`

const decodeSecretVersion = Schema.decodeUnknownResult(
  Schema.Number.check(
    Schema.makeFilter(Number.isInteger, { expected: "an integer" }),
    Schema.isGreaterThan(0),
  ),
)

export const validateSecretVersion = (key: string, version: number) =>
  decodeSecretVersion(version).pipe(
    Result.getOrThrowWith(
      () => new pulumi.RunError(`${key} must be a positive integer`),
    ),
  )

type Binding = {
  readonly name: string
  readonly teamId: string
  readonly projectId: string
  readonly key: string
  readonly scope: BindingScope
  readonly value: pulumi.Input<string>
  readonly envId?: string
  readonly comment?: string
} & (
  | { readonly sensitive: false }
  | { readonly sensitive: true; readonly version?: number }
)

export const registerVercelBinding = (
  provider: vercel.Provider,
  binding: Binding,
) => {
  const { name, teamId, projectId, key, scope, value, envId, comment } = binding
  const visibility = Match.value(binding).pipe(
    Match.when({ sensitive: true }, ({ version }) => ({
      sensitive: true,
      visibility: "secret",
      valueWo: value,
      ...(version === undefined ? {} : { valueWoVersion: version }),
    })),
    Match.when({ sensitive: false }, () => ({
      sensitive: false,
      visibility: "config",
      value,
    })),
    Match.exhaustive,
  )
  // Sensitive imports retain the live value until a deliberate version bump.
  const importId =
    envId === undefined
      ? undefined
      : `${binding.sensitive ? "write-only:" : ""}${teamId}/${projectId}/${envId}`

  return new vercel.ProjectEnvironmentVariable(
    name,
    {
      teamId,
      projectId,
      key,
      comment,
      ...deploymentScope(scope),
      ...visibility,
    },
    {
      provider,
      import: importId,
      protect: true,
      additionalSecretOutputs: ["value", "valueWo"],
    },
  ).id
}
