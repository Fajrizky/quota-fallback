import { describe, expect, test } from "bun:test";
import {
  isModelChoice,
  modelCatalogKey,
  modelKey,
  orderedAvailable,
  sanitizeModelChoices,
  firstAvailableFallback,
  type ModelChoice,
} from "../gui/fallback-policy";

const a: ModelChoice = { providerId: "openai", modelId: "model-a", name: "A" };
const b: ModelChoice = { providerId: "openai", modelId: "model-b", name: "B" };
const c: ModelChoice = { providerId: "anthropic", modelId: "model-c", name: "C" };

describe("fallback policy", () => {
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
});
