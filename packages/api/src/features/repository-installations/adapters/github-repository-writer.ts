import { decodeGitHubInstallationDelivery } from "./github-installation-delivery.js"
import { Effect, Layer } from "effect"
import { RepositoryInstallationRejected } from "../errors.js"
import { RepositoryHostAdapter } from "../ports/repository-host-adapter.js"
import { verifyGitHubWebhookSignature } from "./local-github-adapter.js"

/** GitHub credentials alone cannot establish a Flowmark owner's repository authority. */
export function repositoryHostAdapterLayer(
  env: Readonly<Record<string, string | undefined>>,
) {
  const webhookSecret = env.FLOWMARK_GITHUB_WEBHOOK_SECRET?.trim()
  return Layer.succeed(
    RepositoryHostAdapter,
    RepositoryHostAdapter.of({
      decodeWebhookDelivery: decodeGitHubInstallationDelivery,
      verifyWebhookSignature: (signatureHeader, rawBody) => {
        if (!webhookSecret) {
          return Effect.fail(
            new RepositoryInstallationRejected({
              reason: "host-unconfigured",
              detail:
                "GitHub installation webhook secret is not configured in this environment.",
            }),
          )
        }
        return verifyGitHubWebhookSignature(
          webhookSecret,
          signatureHeader,
          rawBody,
        )
          ? Effect.void
          : Effect.fail(
              new RepositoryInstallationRejected({
                reason: "invalid-signature",
                detail: "Webhook delivery signature verification failed.",
              }),
            )
      },
      upsertBootstrapPullRequest: () =>
        Effect.fail(
          new RepositoryInstallationRejected({
            reason: "host-unconfigured",
            detail:
              "Automatic GitHub bootstrap writes are disabled until the Flowmark owner's repository authority can be verified. Apply the returned bootstrap files through your repository review workflow.",
          }),
        ),
    }),
  )
}
