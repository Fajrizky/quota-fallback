import { describe, expect, test } from "bun:test";
import { routeSessionModel, type RoutingServer } from "../gui/session-routing";

describe("session model routing", () => {
  test("posts an encoded session path and exact model reference", async () => {
    const requests: unknown[][] = [];
    const server: RoutingServer = {
      async RequestAsync(...args) {
        requests.push(args);
        return { ok: true, status: 204 };
      },
    };

    expect(await routeSessionModel(server, "session/1", "anthropic", "model-a")).toEqual({ ok: true });
    expect(requests).toEqual([
      ["POST", "/api/session/session%2F1/model", { model: { providerID: "anthropic", id: "model-a" } }],
    ]);
  });

  test("passes the explicit target server while preserving the encoded path and body", async () => {
    const requests: unknown[][] = [];
    const server: RoutingServer = {
      async RequestAsync(...args) {
        requests.push(args);
        return { ok: true, status: 204 };
      },
    };

    expect(await routeSessionModel(server, "session/1", "anthropic", "model-a", "server-b")).toEqual({ ok: true });
    expect(requests).toEqual([
      ["POST", "/api/session/session%2F1/model", { model: { providerID: "anthropic", id: "model-a" } }, { server: "server-b" }],
    ]);
  });

  test("returns a sanitized HTTP failure without response details", async () => {
    const server: RoutingServer = {
      async RequestAsync() {
        return { ok: false, status: 429, body: "provider response must stay private" };
      },
    };

    const result = await routeSessionModel(server, "session-1", "openai", "model-a")
    expect(result).toEqual({
      ok: false,
      message: "Unable to switch model (HTTP 429).",
    });
    expect(JSON.stringify(result)).not.toContain("provider response must stay private")
  });

  test("hides transport exception details", async () => {
    const server: RoutingServer = {
      async RequestAsync() {
        throw new Error("private response body");
      },
    };

    const result = await routeSessionModel(server, "session-1", "openai", "model-a");
    expect(result).toEqual({
      ok: false,
      message: "Unable to switch model. Check the server connection and try again.",
    });
    expect(JSON.stringify(result)).not.toContain("private response body");
  });

  test("rejects empty session or model identifiers before sending a request", async () => {
    let called = false;
    const server: RoutingServer = {
      async RequestAsync() {
        called = true;
        return { ok: true, status: 204 };
      },
    };

    expect(await routeSessionModel(server, "", "openai", "model-a")).toEqual({
      ok: false,
      message: "Invalid session or model selection.",
    });
    expect(await routeSessionModel(server, "   ", "openai", "model-a")).toEqual({
      ok: false,
      message: "Invalid session or model selection.",
    });
    expect(await routeSessionModel(server, "session-1", "", "model-a")).toEqual({
      ok: false,
      message: "Invalid session or model selection.",
    });
    expect(await routeSessionModel(server, "session-1", "openai", "")).toEqual({
      ok: false,
      message: "Invalid session or model selection.",
    });
    expect(called).toBe(false);
  });
});
