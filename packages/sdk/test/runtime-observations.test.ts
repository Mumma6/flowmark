import { createHmac } from "node:crypto"
import { describe, expect, it, vi } from "vitest"
import { Effect } from "effect"
import {
  createFlowmarkWithTransport,
  createRuntimeObservationEmitter,
  FlowmarkDeliveryError,
  FlowmarkObservationError,
} from "../src/index.js"
import { MemoryTransport } from "../src/delivery/adapters/memory-transport.js"

const probe = {
  bindingId: "00000000-0000-4000-8000-000000000003",
  deploymentId: "release-1",
  artifactDigest: `sha256:${"ab".repeat(32)}`,
  probeId: "checkout.place",
}
const policy = {
  key: "k".repeat(32),
  namespaces: [{ kind: "change", namespace: "checkout" }] as const,
  probe,
}

describe("semantic runtime emitter", () => {
  it.each([
    { ...policy, key: "short" },
    { ...policy, key: "" },
    { ...policy, probe: { ...probe, deploymentId: "" } },
    { ...policy, namespaces: [] },
  ])(
    "diagnoses invalid enabled configuration without emitting false evidence",
    async (settings) => {
      const transport = new MemoryTransport()
      const diagnostic = vi.fn(() => {
        throw new Error("diagnostic callback failed")
      })
      const client = createFlowmarkWithTransport({
        transport,
        onInstrumentationError: diagnostic,
      })
      const emitter = createRuntimeObservationEmitter(settings)
      await expect(
        client.workflow("checkout", async (flow) => {
          emitter.observe(flow, { change: { checkout: "private-value" } })
          return "application-result"
        }),
      ).resolves.toBe("application-result")
      await expect(client.shutdown()).rejects.toBeInstanceOf(
        FlowmarkDeliveryError,
      )
      expect(diagnostic).toHaveBeenCalledWith(
        expect.any(FlowmarkObservationError),
        expect.objectContaining({ type: "step" }),
      )
      expect(transport.events.filter((e) => e.type === "step")).toEqual([])
      expect(JSON.stringify(diagnostic.mock.calls)).not.toContain(
        "private-value",
      )
      expect(client.deliveryHealth().lastFailure?.type).toBe(
        "FlowmarkObservationError",
      )
    },
  )

  it("keeps explicit disabled state silent and preserves the original thrown error", async () => {
    const client = createFlowmarkWithTransport({
      transport: new MemoryTransport(),
    })
    const emitter = createRuntimeObservationEmitter({
      ...policy,
      key: "",
      enabled: false,
    })
    const failure = new Error("application-failure")
    await expect(
      client.workflow("checkout", async (flow) => {
        emitter.observe(flow)
        emitter.reportLoss(flow, 1)
        throw failure
      }),
    ).rejects.toBe(failure)
    await client.shutdown()
    expect(client.deliveryHealth().failed).toBe(0)
  })

  it("preserves application errors when invalid emitter diagnostics fail", async () => {
    const client = createFlowmarkWithTransport({
      transport: new MemoryTransport(),
      onInstrumentationError: () => {
        throw new Error("callback")
      },
    })
    const failure = new Error("original")
    const emitter = createRuntimeObservationEmitter({ ...policy, key: "" })
    await expect(
      client.workflow("checkout", async (flow) => {
        emitter.observe(flow)
        throw failure
      }),
    ).rejects.toBe(failure)
    await expect(client.shutdown()).rejects.toBeInstanceOf(
      FlowmarkDeliveryError,
    )
  })

  it("delivers a scoped digest and positive acknowledgement without raw values", async () => {
    const transport = new MemoryTransport()
    const client = createFlowmarkWithTransport({ transport })
    const emitter = createRuntimeObservationEmitter(policy)
    await client.workflow("checkout", async (flow) => {
      emitter.observe(flow, { change: { checkout: "private-value" } })
      emitter.reportLoss(flow, 1)
    })
    await expect(client.flush()).resolves.toBeUndefined()
    const events = transport.events.filter((e) => e.type === "step")
    expect(events[0]).toMatchObject({
      observation: {
        probe,
        references: [
          {
            kind: "change",
            namespace: "checkout",
            digest: `hmac-sha256:${createHmac("sha256", policy.key)
              .update(JSON.stringify(["change", "checkout", "private-value"]))
              .digest("hex")}`,
          },
        ],
      },
    })
    expect(JSON.stringify(events)).not.toContain("private-value")
    expect(client.deliveryHealth()).toMatchObject({ pending: 0, failed: 0 })
    await client.shutdown()
  })

  it("reports transport rejection through explicit drain", async () => {
    const client = createFlowmarkWithTransport({
      transport: { emit: () => Effect.fail(new Error("rejected")) },
      onInstrumentationError: () => undefined,
    })
    const emitter = createRuntimeObservationEmitter(policy)
    await expect(
      client.workflow("checkout", async (flow) => {
        emitter.observe(flow)
        return 42
      }),
    ).resolves.toBe(42)
    await expect(client.flush()).rejects.toBeInstanceOf(FlowmarkDeliveryError)
    expect(client.deliveryHealth().failed).toBeGreaterThan(0)
    await client.shutdown()
  })
  it("preserves sparse unbound references and diagnoses invalid loss reports", async () => {
    const transport = new MemoryTransport()
    const client = createFlowmarkWithTransport({
      transport,
      onInstrumentationError: () => undefined,
    })
    const emitter = createRuntimeObservationEmitter({
      key: policy.key,
      namespaces: [
        ...policy.namespaces,
        { kind: "entity", namespace: "order" },
      ],
    })
    await client.workflow("checkout", async (flow) => {
      emitter.observe(flow, { change: { checkout: "private-value" } })
      emitter.reportLoss(flow, 0)
    })
    await expect(client.flush()).rejects.toBeInstanceOf(FlowmarkDeliveryError)
    const events = transport.events.filter((event) => event.type === "step")
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      observation: {
        kind: "observation",
        references: [expect.objectContaining({ namespace: "checkout" })],
      },
    })
    expect(events[0]).not.toHaveProperty("observation.probe")
    await client.shutdown()
  })
  it("retains intentional unlinked counterexamples while refusing invalid supplied values", async () => {
    const transport = new MemoryTransport()
    const client = createFlowmarkWithTransport({
      transport,
      onInstrumentationError: () => undefined,
    })
    const emitter = createRuntimeObservationEmitter(policy)
    await client.workflow("checkout", async (flow) => {
      emitter.observe(flow, {})
      emitter.observe(flow, { change: { checkout: "" } })
    })
    await expect(client.flush()).rejects.toBeInstanceOf(FlowmarkDeliveryError)
    const events = transport.events.filter((event) => event.type === "step")
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      observation: { kind: "observation", references: [], probe },
    })
    await client.shutdown()
  })
})
