import { describe, expect, test } from "bun:test"
import { consumeAutoFallbackEvent, parseQuotaFailure, type ServerEvent } from "../gui/auto-fallback-policy"

const failure = (errorType: unknown, sessionID: unknown = "session-1"): ServerEvent => ({
  serverId: "server-1",
  type: "session.execution.failed",
  data: { sessionID, error: { type: errorType, message: "must not be inspected" } },
})
const started = (sessionID: string): ServerEvent => ({
  serverId: "server-1",
  type: "session.execution.started",
  data: { sessionID },
})

describe("auto-fallback policy", () => {
  test("accepts exactly the normalized quota error allowlist", () => {
    for (const type of ["provider.quota", "provider.chatgpt-limit", "provider.chatgpt-workspace-limit"]) {
      expect(parseQuotaFailure(failure(type))).toEqual({ sessionId: "session-1", errorType: type })
    }
  })

  test("ignores other types, status codes, messages, and malformed event shapes", () => {
    const rejected: unknown[] = [
      failure("provider.rate-limit"),
      failure("other", "s"),
      { type: "session.execution.failed", data: { sessionID: "s", status: 429 } },
      { type: "session.execution.failed", data: { sessionID: "s", error: { message: "quota 429" } } },
      { type: "session.execution.failed", data: { sessionID: 3, error: { type: "provider.quota" } } },
      { type: "session.updated", data: { sessionID: "s", error: { type: "provider.quota" } } },
      null,
      { type: "session.execution.failed", data: null },
    ]
    for (const event of rejected) expect(parseQuotaFailure(event)).toBeUndefined()
  })

  test("allows only one failure after each start; every failure consumes the gate", () => {
    let values: Record<string, boolean> = {}
    const store = { Get: () => values, Set: (next: Record<string, boolean>) => { values = next } }
    const key = JSON.stringify(["server-1", "a"])
    consumeAutoFallbackEvent(started("a"), store)
    expect(consumeAutoFallbackEvent(failure("provider.rate-limit", "a"), store)).toBeUndefined()
    expect(values[key]).toBeUndefined()
    expect(consumeAutoFallbackEvent(failure("provider.quota", "a"), store)).toBeUndefined()
    consumeAutoFallbackEvent(started("a"), store)
    expect(consumeAutoFallbackEvent(failure("provider.quota", "a"), store)).toEqual({
      sessionId: "a",
      errorType: "provider.quota",
    })
    expect(consumeAutoFallbackEvent(failure("provider.quota", "a"), store)).toBeUndefined()
  })

  test("tracks sessions independently and accepts repeated starts as a fresh execution", () => {
    let values: Record<string, boolean> = {}
    const store = { Get: () => values, Set: (next: Record<string, boolean>) => { values = next } }
    consumeAutoFallbackEvent(started("a"), store)
    consumeAutoFallbackEvent(started("b"), store)
    consumeAutoFallbackEvent(started("a"), store)
    expect(consumeAutoFallbackEvent(failure("provider.quota", "a"), store)?.sessionId).toBe("a")
    expect(consumeAutoFallbackEvent(failure("provider.chatgpt-limit", "b"), store)?.sessionId).toBe("b")
  })

  test("same session IDs on distinct servers have independent gates", () => {
    let values: Record<string, boolean> = {}
    const store = { Get: () => values, Set: (next: Record<string, boolean>) => { values = next } }
    consumeAutoFallbackEvent(started("same"), store)
    const otherServer = { ...failure("provider.quota", "same"), serverId: "server-2" }
    expect(consumeAutoFallbackEvent(otherServer, store)).toBeUndefined()
    expect(consumeAutoFallbackEvent(failure("provider.quota", "same"), store)?.sessionId).toBe("same")
    expect(values).toEqual({})
  })

  test("successful or interrupted execution clears its armed key", () => {
    for (const type of ["session.execution.succeeded", "session.execution.interrupted"]) {
      let values: Record<string, boolean> = {}
      const store = { Get: () => values, Set: (next: Record<string, boolean>) => { values = next } }
      consumeAutoFallbackEvent(started("a"), store)
      expect(consumeAutoFallbackEvent({
        serverId: "server-1",
        type,
        data: { sessionID: "a" },
      }, store)).toBeUndefined()
      expect(values).toEqual({})
      expect(consumeAutoFallbackEvent(failure("provider.quota", "a"), store)).toBeUndefined()
    }
  })
})
