export type ModelChoice = {
  providerId: string
  modelId: string
  name: string
  providerName?: string
}

export type AutoFallbackReadiness =
  | "server-unavailable"
  | "session-busy"
  | "off"
  | "missing-current-model"
  | "no-available-fallback"
  | "ready"

export function sessionStateKey(serverId: string | null, sessionId: string): string {
  return JSON.stringify([serverId, sessionId])
}

export function autoFallbackReadiness(input: {
  enabled: boolean
  canWrite: boolean
  busy: boolean
  hasCurrentModel: boolean
  hasAvailableFallback: boolean
}): AutoFallbackReadiness {
  if (!input.canWrite) return "server-unavailable"
  if (input.busy) return "session-busy"
  if (!input.enabled) return "off"
  if (!input.hasCurrentModel) return "missing-current-model"
  if (!input.hasAvailableFallback) return "no-available-fallback"
  return "ready"
}

export function modelKey(model: Pick<ModelChoice, "providerId" | "modelId">): string {
  return JSON.stringify([model.providerId, model.modelId])
}

export function modelCatalogKey(models: readonly ModelChoice[]): string {
  return JSON.stringify(models.map(({ providerId, modelId, name, providerName }) => [
    providerId,
    modelId,
    name,
    providerName ?? null,
  ]))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function isModelChoice(value: unknown): value is ModelChoice {
  return isRecord(value) &&
    typeof value.providerId === "string" && value.providerId.length > 0 &&
    typeof value.modelId === "string" && value.modelId.length > 0 &&
    typeof value.name === "string" &&
    (value.providerName === undefined || typeof value.providerName === "string")
}

export function sanitizeModelChoices(value: unknown): ModelChoice[] {
  if (!Array.isArray(value)) return []
  const result: ModelChoice[] = []
  const seen = new Set<string>()
  for (const item of value) {
    if (!isModelChoice(item)) continue
    const key = modelKey(item)
    if (seen.has(key)) continue
    seen.add(key)
    result.push({
      providerId: item.providerId,
      modelId: item.modelId,
      name: item.name,
      ...(item.providerName === undefined ? {} : { providerName: item.providerName }),
    })
  }
  return result
}

export function orderedAvailable(
  configured: readonly ModelChoice[],
  available: readonly ModelChoice[],
): ModelChoice[] {
  const byKey = new Map(available.map((item) => [modelKey(item), item]))
  return configured.flatMap((item) => {
    const match = byKey.get(modelKey(item))
    return match ? [match] : []
  })
}

export function firstAvailableFallback(
  configured: readonly ModelChoice[],
  available: readonly ModelChoice[],
  current: Pick<ModelChoice, "providerId" | "modelId"> | null,
): ModelChoice | undefined {
  return orderedAvailable(configured, available).find(
    (item) => !current || modelKey(item) !== modelKey(current),
  )
}

export function reorderModelChoices(
  list: readonly ModelChoice[],
  draggedKey: string,
  targetKey: string,
  placement: "before" | "inside" | "after" = "before",
): ModelChoice[] {
  if (draggedKey === targetKey) return [...list]
  const fromIndex = list.findIndex((item) => modelKey(item) === draggedKey)
  const targetIndex = list.findIndex((item) => modelKey(item) === targetKey)
  if (fromIndex < 0 || targetIndex < 0) return [...list]
  const next = [...list]
  const [moved] = next.splice(fromIndex, 1)
  const adjustedTarget = next.findIndex((item) => modelKey(item) === targetKey)
  const insertAt = placement === "after" ? adjustedTarget + 1 : adjustedTarget
  next.splice(insertAt, 0, moved)
  return next
}
