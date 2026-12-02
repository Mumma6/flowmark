import * as pulumi from "@pulumi/pulumi"
import type * as vercel from "@pulumiverse/vercel"
import { Array } from "effect"
import { bindingName, registerVercelBinding } from "./vercel-binding"

export const importProductionVercelBindings = (provider: vercel.Provider) => {
  const config = new pulumi.Config()
  if (!config.getBoolean("importProductionVercelBindings")) {
    return
  }
  const includeAuth = config.getBoolean("importProductionAuthBinding") ?? false
  const includeDatabase =
    config.getBoolean("importProductionDatabaseBinding") ?? false
  // Write-only import preserves Vercel's value; it cannot activate a prepared
  // replacement. Block apply until that separately approved step is complete.
  if (
    includeAuth &&
    config.getBoolean("productionAuthSecretPending") &&
    !pulumi.runtime.isDryRun()
  ) {
    throw new pulumi.RunError(
      "Activate the approved Production auth secret before importing its binding",
    )
  }
  const teamId = config.require("vercelTeamId", { pattern: /^team_/ })
  const bindings = [
    { app: "Api", key: "DATABASE_URL", secretConfig: "productionDatabaseUrl" },
    {
      app: "Api",
      key: "BETTER_AUTH_SECRET",
      secretConfig: "productionBetterAuthSecret",
    },
    { app: "Api", key: "BETTER_AUTH_URL" },
    { app: "Api", key: "FLOWMARK_DASHBOARD_ORIGIN" },
    { app: "Dashboard", key: "FLOWMARK_API_URL" },
    { app: "Dashboard", key: "NEXT_PUBLIC_FLOWMARK_DOCS_URL", shared: true },
    { app: "Web", key: "NEXT_PUBLIC_FLOWMARK_APP_URL", shared: true },
    { app: "Web", key: "NEXT_PUBLIC_FLOWMARK_DOCS_URL", shared: true },
  ] as const
  const enabled = Array.filter(
    bindings,
    ({ key }) =>
      (key !== "BETTER_AUTH_SECRET" || includeAuth) &&
      (key !== "DATABASE_URL" || includeDatabase),
  )
  Array.forEach(enabled, (binding) => {
    const scope = "shared" in binding ? "shared" : "production"
    const name = bindingName(binding.app, scope, binding.key)
    const target = {
      name,
      key: binding.key,
      scope,
      teamId,
      projectId: config.require(`vercel${binding.app}ProjectId`, {
        pattern: /^prj_/,
      }),
      envId: config.require(`${name}-id`, { minLength: 1 }),
    } as const
    registerVercelBinding(
      provider,
      "secretConfig" in binding
        ? {
            ...target,
            sensitive: true,
            value: config.requireSecret(binding.secretConfig),
          }
        : {
            ...target,
            sensitive: false,
            value: config.require(`${name}-value`, { minLength: 1 }),
          },
    )
  })
}
