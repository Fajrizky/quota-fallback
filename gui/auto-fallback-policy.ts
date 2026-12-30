export type ServerEvent = {
  type: string
  data: unknown
  serverId: string
}

export type QuotaFailure = {
  sessionId: string
  errorType: "provider.quota" | "provider.chatgpt-limit" | "provider.chatgpt-workspace-limit"
}

const QUOTA_ERROR_TYPES = new Set<QuotaFailure["errorType"]>([
  "provider.quota",
  "provider.chatgpt-limit",
  "provider.chatgpt-workspace-limit",
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function parseQuotaFailure(event: unknown): QuotaFailure | undefined {
  if (!isRecord(event) || event.type !== "session.execution.failed" || !isRecord(event.data)) {
    return undefined
  }
  const sessionId = event.data.sessionID
  const error = event.data.error
  if (typeof sessionId !== "string" || !isRecord(error) ||
      typeof error.type !== "string" || !QUOTA_ERROR_TYPES.has(error.type as QuotaFailure["errorType"])) {
    return undefined
  }
  return { sessionId, errorType: error.type as QuotaFailure["errorType"] }
}

export type ExecutionGateStore = {
  Get(): Record<string, boolean>
  Set(value: Record<string, boolean>): void
}

/** Synchronously updates the shared process-memory execution gate before callers can await. */
export function consumeAutoFallbackEvent(
  event: unknown,
  gate: ExecutionGateStore,
): QuotaFailure | undefined {
  if (!isRecord(event) || typeof event.serverId !== "string" ||
      !isRecord(event.data) || typeof event.data.sessionID !== "string") return undefined
  const sessionId = event.data.sessionID
  const key = JSON.stringify([event.serverId, sessionId])
  const current = gate.Get()
  const next = { ...(isRecord(current) ? current : {}) }
  if (event.type === "session.execution.started") {
    next[key] = true
    gate.Set(next)
    return undefined
  }
  if (event.type === "session.execution.succeeded" || event.type === "session.execution.interrupted") {
    delete next[key]
    gate.Set(next)
    return undefined
  }
  if (event.type !== "session.execution.failed") return undefined
  const wasArmed = next[key] === true
  delete next[key]
  gate.Set(next)
  return wasArmed ? parseQuotaFailure(event) : undefined
}
