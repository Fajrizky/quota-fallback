import { describe, expect, test } from "bun:test";
import {
  isModelChoice,
  modelCatalogKey,
  modelKey,
  orderedAvailable,
  reorderModelChoices,
  sanitizeModelChoices,
  firstAvailableFallback,
  autoFallbackReadiness,
  sessionStateKey,
  type ModelChoice,
} from "../gui/fallback-policy";

const a: ModelChoice = { providerId: "openai", modelId: "model-a", name: "A" };
const b: ModelChoice = { providerId: "openai", modelId: "model-b", name: "B" };
const c: ModelChoice = { providerId: "anthropic", modelId: "model-c", name: "C" };

describe("fallback policy", () => {
  test("isolates ephemeral session state by server and session", () => {
    expect(sessionStateKey("server-a", "same")).not.toBe(sessionStateKey("server-b", "same"))
    expect(sessionStateKey("server-a", "same")).not.toBe(sessionStateKey("server-a", "other"))
  })

  test("reports auto-fallback readiness with the specified precedence", () => {
    const base = {
      enabled: true,
      canWrite: true,
      busy: false,
      hasCurrentModel: true,
      hasAvailableFallback: true,
    }
    const cases = [
      [{ ...base, canWrite: false, busy: true, enabled: false }, "server-unavailable"],
      [{ ...base, busy: true, enabled: false }, "session-busy"],
      [{ ...base, enabled: false, hasCurrentModel: false }, "off"],
      [{ ...base, hasCurrentModel: false, hasAvailableFallback: false }, "missing-current-model"],
      [{ ...base, hasAvailableFallback: false }, "no-available-fallback"],
      [base, "ready"],
    ] as const
    for (const [input, expected] of cases) expect(autoFallbackReadiness(input)).toBe(expected)
  })

  test("preserves configured ordering among available candidates", () => {
    expect(orderedAvailable([c, b, a], [a, b, c])).toEqual([c, b, a]);
  });

  test("filters unavailable configured models without losing their stored entry", () => {
    const configured = sanitizeModelChoices([c, b]);
    expect(configured).toEqual([c, b]);
    expect(orderedAvailable(configured, [b])).toEqual([b]);
  });

  test("selects the first available candidate different from the current model", () => {
    expect(firstAvailableFallback([a, b, c], [a, b, c], a)).toEqual(b);
  });

  test("sanitizes malformed and duplicate persisted entries", () => {
    expect(sanitizeModelChoices([null, {}, { providerId: "", modelId: "x", name: "X" }, a, { ...a }]))
      .toEqual([a]);
  });

  test("validates model choices before use", () => {
    expect(isModelChoice(a)).toBe(true);
    expect(isModelChoice(null)).toBe(false);
    expect(isModelChoice({ providerId: "openai", modelId: "x", name: 1 })).toBe(false);
  });

  test("returns no available candidates for an empty inventory", () => {
    expect(orderedAvailable([a], [])).toEqual([]);
    expect(orderedAvailable([], [a])).toEqual([]);
  });

  test("creates stable, collision-safe provider/model keys", () => {
    expect(modelKey(a)).toBe(modelKey({ ...a }));
    expect(modelKey({ providerId: "a/b", modelId: "c" }))
      .not.toBe(modelKey({ providerId: "a", modelId: "b/c" }));
  });

  test("changes the catalog key when identity or displayed metadata changes at the same size", () => {
    expect(modelCatalogKey([a, b])).not.toBe(modelCatalogKey([a, c]));
    expect(modelCatalogKey([a, b])).not.toBe(modelCatalogKey([a, { ...b, name: "renamed" }]));
  });

  test("reorders fallback choices for drag-and-drop placement", () => {
    expect(reorderModelChoices([a, b, c], modelKey(c), modelKey(a), "before")).toEqual([c, a, b]);
    expect(reorderModelChoices([a, b, c], modelKey(a), modelKey(b), "after")).toEqual([b, a, c]);
    expect(reorderModelChoices([a, b, c], modelKey(a), modelKey(a), "before")).toEqual([a, b, c]);
    expect(reorderModelChoices([a, b], "missing", modelKey(a), "before")).toEqual([a, b]);
  });
});
