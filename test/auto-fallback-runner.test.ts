import { describe, expect, test } from "bun:test"
import { consumeAutoFallbackEvent } from "../gui/auto-fallback-policy"
import { firstAvailableFallback, type ModelChoice } from "../gui/fallback-policy"
import { runAutoFallbackRoute } from "../gui/auto-fallback-runner"

const primary: ModelChoice = { providerId: "p", modelId: "one", name: "one" }
const next: ModelChoice = { providerId: "p", modelId: "two", name: "two" }
const failure = { serverId: "server-1", type: "session.execution.failed", data: { sessionID: "s", error: { type: "provider.quota" } } }
const start = { serverId: "server-1", type: "session.execution.started", data: { sessionID: "s" } }

describe("auto-fallback orchestration", () => {
  test("shared flag consumes duplicate deliveries from simulated windows exactly once", async () => {
    let flags: Record<string, boolean> = {}
    const store = { Get: () => flags, Set: (next: Record<string, boolean>) => { flags = next } }
    consumeAutoFallbackEvent(start, store)
    consumeAutoFallbackEvent(start, store)
    let routes = 0
    for (const windowStore of [store, store]) {
      const accepted = consumeAutoFallbackEvent(failure, windowStore)
      if (accepted) await runAutoFallbackRoute(accepted, true, primary, next, null, async () => { routes++; return true }, () => {})
    }
    expect(routes).toBe(1)
  })

  test("opt-out and absent candidate do not route; ordered selection excludes current", async () => {
    const configured = [primary, next]
    const selected = firstAvailableFallback(configured, configured, primary)
    expect(selected).toEqual(next)
    let routes = 0
    const route = async () => { routes++; return true }
    expect(await runAutoFallbackRoute({ sessionId: "s", errorType: "provider.quota" }, false, primary, next, null, route, () => {})).toBe(false)
    expect(await runAutoFallbackRoute({ sessionId: "s", errorType: "provider.quota" }, true, primary, undefined, null, route, () => {})).toBe(false)
    expect(routes).toBe(0)
  })

  test("saves primary only after successful route and only when absent", async () => {
    let saved: unknown = null
    const save = (_: string, model: ModelChoice) => { saved = model }
    const args = [{ sessionId: "s", errorType: "provider.quota" } as const, true, primary, next]
    expect(await runAutoFallbackRoute(...args, null, async () => false, save)).toBe(false)
    expect(saved).toBeNull()
    expect(await runAutoFallbackRoute(...args, null, async () => true, save)).toBe(true)
    expect(saved).toEqual(primary)
    saved = next
    await runAutoFallbackRoute(...args, saved, async () => true, save)
    expect(saved).toEqual(next)
  })

  test("rate-limit and malformed failures never reach routing after shared consume", () => {
    let flags: Record<string, boolean> = { [JSON.stringify(["server-1", "s"])]: true }
    const key = JSON.stringify(["server-1", "s"])
    const store = { Get: () => flags, Set: (next: Record<string, boolean>) => { flags = next } }
    expect(consumeAutoFallbackEvent({ ...failure, data: { sessionID: "s", error: { type: "provider.rate-limit" } } }, store)).toBeUndefined()
    expect(flags[key]).toBeUndefined()
    flags[key] = true
    expect(consumeAutoFallbackEvent({ serverId: "server-1", type: "session.execution.failed", data: { sessionID: "s", error: {} } }, store)).toBeUndefined()
    expect(flags[key]).toBeUndefined()
  })
})
