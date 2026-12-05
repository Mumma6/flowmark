import * as pulumi from "@pulumi/pulumi"
import * as vercel from "@pulumiverse/vercel"
import { Array, Option } from "effect"
import {
  bindingName,
  registerVercelBinding,
  validateSecretVersion,
} from "./vercel-binding"

export const importNonprodVercelBindings = () => {
  const config = new pulumi.Config()
  if (!config.getBoolean("importVercelBindings")) {
    return []
  }

  const teamId = config.require("vercelTeamId", { pattern: /^team_/ })
  const projects = {
    api: config.require("vercelApiProjectId", { pattern: /^prj_/ }),
    dashboard: config.require("vercelDashboardProjectId", { pattern: /^prj_/ }),
    web: config.require("vercelWebProjectId", { pattern: /^prj_/ }),
  }
  const providerOptions: pulumi.CustomResourceOptions = {
    protect: true,
    additionalSecretOutputs: ["apiToken"],
  }
  const provider = new vercel.Provider(
    "vercel-nonprod",
    {
      team: teamId,
      apiToken: new pulumi.Config("vercel").getSecret("apiToken"),
    },
    providerOptions,
  )

  const target = (
    app: keyof typeof projects,
    scope: "preview" | "staging",
    key: string,
  ) => {
    const name = bindingName(app, scope, key)
    return {
      name,
      key,
      scope,
      teamId,
      projectId: projects[app],
      envId: config.require(`${name}-id`, { minLength: 1 }),
    }
  }

  const apiBindings = Array.flatMap(["preview", "staging"] as const, (stage) =>
    Array.map(
      [
        { key: "DATABASE_URL", secretConfig: `${stage}DatabaseUrl` },
        { key: "BETTER_AUTH_SECRET", secretConfig: `${stage}BetterAuthSecret` },
        { key: "BETTER_AUTH_URL" },
        { key: "FLOWMARK_DASHBOARD_ORIGIN" },
        { key: "FLOWMARK_DATABASE_BRANCH" },
      ],
      ({ key, secretConfig }) => {
        const binding = target("api", stage, key)
        return secretConfig === undefined
          ? {
              ...binding,
              sensitive: false as const,
              value: config.require(`${binding.name}-value`, { minLength: 1 }),
            }
          : {
              ...binding,
              sensitive: true as const,
              value: config.requireSecret(secretConfig),
            }
      },
    ),
  )

  const versionKey = "stagingAuthProxySecretVersion"
  const proxyBindings = Option.liftPredicate(
    config.getBoolean("importStagingAuthProxyBindings"),
    (enabled) => enabled === true,
  ).pipe(
    Option.map(() => {
      const key = "FLOWMARK_AUTH_PROXY_SECRET"
      const version = Option.fromUndefinedOr(config.getNumber(versionKey)).pipe(
        Option.map((value) => validateSecretVersion(versionKey, value)),
        Option.getOrUndefined,
      )
      const value = config.requireSecret("stagingAuthProxySecret")
      return Array.map(["api", "dashboard"] as const, (app) => ({
        ...target(app, "staging", key),
        sensitive: true as const,
        value,
        version,
        comment:
          "TASK-003: Staging-only rate-limit source assertions for reviewed merge cf0b563; matching API/dashboard value, separate from user auth signing.",
      }))
    }),
    Option.getOrElse(() => []),
  )

  const bindings = [
    ...apiBindings,
    ...proxyBindings,
    {
      ...target("dashboard", "preview", "FLOWMARK_VERCEL_PROTECTION_BYPASS"),
      sensitive: true as const,
      value: config.requireSecret("previewProtectionBypass"),
    },
    ...Array.map(
      [
        { app: "dashboard", key: "FLOWMARK_API_URL" },
        { app: "web", key: "NEXT_PUBLIC_FLOWMARK_APP_URL" },
      ] as const,
      ({ app, key }) => {
        const binding = target(app, "staging", key)
        return {
          ...binding,
          sensitive: false as const,
          value: config.require(`${binding.name}-value`, { minLength: 1 }),
        }
      },
    ),
  ]
  return Array.map(bindings, (binding) =>
    registerVercelBinding(provider, binding),
  )
}
