import * as pulumi from "@pulumi/pulumi"
import type * as vercel from "@pulumiverse/vercel"
import { Array } from "effect"
import {
  bindingName,
  registerVercelBinding,
  validateSecretVersion,
} from "./vercel-binding"

export const manageProductionAuthProxyBindings = (
  provider: vercel.Provider,
) => {
  const config = new pulumi.Config()
  if (!config.getBoolean("manageProductionAuthProxyBindings")) {
    return []
  }

  const versionKey = "productionAuthProxySecretVersion"
  const version = validateSecretVersion(
    versionKey,
    config.requireNumber(versionKey),
  )
  const value = config.requireSecret("productionAuthProxySecret", {
    minLength: 32,
  })
  const teamId = config.require("vercelTeamId", { pattern: /^team_/ })
  const key = "FLOWMARK_AUTH_PROXY_SECRET"

  // Both ends of the signed hop consume the same Production input and version.
  return Array.map(["Api", "Dashboard"], (app) =>
    registerVercelBinding(provider, {
      name: bindingName(app, "production", key),
      projectId: config.require(`vercel${app}ProjectId`, { pattern: /^prj_/ }),
      teamId,
      key,
      scope: "production",
      sensitive: true,
      value,
      version,
    }),
  )
}
