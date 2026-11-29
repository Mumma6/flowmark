"use client"

import { useState } from "react"
import { createFlowmark } from "@flowmarkdev/node/browser"
import { Button, Card, CardContent, CardHeader, CardTitle } from "@flowmark/ui"
import config from "../flowmark.config"

type DeliveryCheck =
  | { readonly status: "idle" | "pending" | "failed" }
  | { readonly status: "drained"; readonly runId: string }

export function SdkPlayground() {
  const [check, setCheck] = useState<DeliveryCheck>({ status: "idle" })

  async function verifyDelivery() {
    setCheck({ status: "pending" })
    try {
      const client = createFlowmark(config)
      const flow = client.workflow("sdk.browser.delivery")
      try {
        flow.step("Browser request")
        flow.done()
        await client.flush()
      } finally {
        await client.shutdown()
      }
      const { pending, failed, dropped } = client.deliveryHealth()
      setCheck(
        pending || failed || dropped
          ? { status: "failed" }
          : { status: "drained", runId: flow.runId },
      )
    } catch {
      setCheck({ status: "failed" })
    }
  }

  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>Browser SDK delivery</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4 text-sm">
        <p className="text-muted-foreground">
          Send one synthetic workflow from this browser to the local API using
          the isolated diagnostics project’s public key.
        </p>
        <Button
          type="button"
          className="justify-self-start"
          disabled={check.status === "pending"}
          onClick={() => void verifyDelivery()}
        >
          {check.status === "pending"
            ? "Checking delivery…"
            : "Check browser delivery"}
        </Button>
        {check.status === "drained" && (
          <p role="status" className="break-all">
            SDK delivery drained without reported loss. Run ID{" "}
            <code>{check.runId}</code>
          </p>
        )}
        {check.status === "failed" && (
          <p role="alert" className="text-destructive">
            Delivery did not complete. Check that the loopback API is running
            and the diagnostics key is provisioned.
          </p>
        )}
      </CardContent>
    </Card>
  )
}
