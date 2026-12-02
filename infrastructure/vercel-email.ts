import * as pulumi from "@pulumi/pulumi"
import * as vercel from "@pulumiverse/vercel"
import { Array } from "effect"
import {
  bindingName,
  registerVercelBinding,
  validateSecretVersion,
} from "./vercel-binding"

// Gates stay disabled until sender/domain, environment and exact plan are
// approved. Merely storing a dummy key never enables hosted email.
export const manageEmailBindings = (
  stack: "nonprod" | "production",
  productionApiKey?: pulumi.Input<string>,
) => {
  const config = new pulumi.Config()
  const stages =
    stack === "production"
      ? (["production"] as const)
      : (["preview", "staging"] as const)
  const enabled = Array.filter(
    stages,
    (stage) => config.getBoolean(`${stage}EmailBindingsEnabled`) === true,
  )
  if (enabled.length === 0) {
    return []
  }
  if (stack === "production" && productionApiKey === undefined) {
    throw new pulumi.RunError(
      "Production mail requires its managed, domain-scoped sending key",
    )
  }
  const teamId = config.require("vercelTeamId", { pattern: /^team_/ })
  const projectId = config.require("vercelApiProjectId", { pattern: /^prj_/ })
  const providerOptions: pulumi.CustomResourceOptions = {
    additionalSecretOutputs: ["apiToken"],
  }
  const provider = new vercel.Provider(
    `vercel-${stack}-email`,
    {
      team: teamId,
      apiToken: new pulumi.Config("vercel").getSecret("apiToken"),
    },
    providerOptions,
  )

  return Array.flatMap(enabled, (stage) => {
    const versionKey = `${stage}ResendApiKeyVersion`
    const version = validateSecretVersion(
      versionKey,
      config.requireNumber(versionKey),
    )
    const values = [
      {
        key: "RESEND_API_KEY",
        value:
          stage === "production"
            ? productionApiKey!
            : config.requireSecret(`${stage}ResendApiKey`, {
                pattern: /^re_[A-Za-z0-9_-]+$/,
              }),
        sensitive: true,
        version,
      },
      {
        key: "FLOWMARK_EMAIL_ENVIRONMENT",
        value: stage,
        sensitive: false,
      },
      {
        key: "FLOWMARK_EMAIL_FROM",
        value: config.require(`${stage}EmailFrom`, {
          pattern: /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/,
        }),
        sensitive: false,
      },
      {
        key: "FLOWMARK_EMAIL_REPLY_TO",
        value: config.require(`${stage}EmailReplyTo`, {
          pattern: /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/,
        }),
        sensitive: false,
      },
    ] as const
    return Array.map(values, (binding) =>
      registerVercelBinding(provider, {
        ...binding,
        name: bindingName("api", stage, binding.key),
        scope: stage,
        teamId,
        projectId,
      }),
    )
  })
}
