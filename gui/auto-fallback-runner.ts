import { isModelChoice, type ModelChoice } from "./fallback-policy"
import type { QuotaFailure } from "./auto-fallback-policy"

export async function runAutoFallbackRoute(
  failure: QuotaFailure,
  enabled: boolean,
  current: ModelChoice | undefined,
  target: ModelChoice | undefined,
  savedPrimary: unknown,
  route: (sessionId: string, target: ModelChoice) => Promise<boolean>,
  savePrimary: (sessionId: string, primary: ModelChoice) => void,
): Promise<boolean> {
  if (!enabled || !current || !target) return false
  if (!await route(failure.sessionId, target)) return false
  if (!isModelChoice(savedPrimary)) savePrimary(failure.sessionId, current)
  return true
}
