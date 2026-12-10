import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createIndexWebSocket } from "@/lib/api/indexStatus";
import { createLintWebSocket } from "@/lib/api/lint";
import { createQualityWebSocket } from "@/lib/api/quality";
import { getWebSocketUrl } from "@/lib/api/websocketUrl";

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_WS_URL", "");
  vi.stubEnv("NEXT_PUBLIC_API_URL", "");
  vi.stubEnv("NODE_ENV", "production");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("getWebSocketUrl", () => {
  it("preserves an explicit WebSocket URL over the API URL", () => {
    vi.stubEnv("NEXT_PUBLIC_WS_URL", "wss://socket.example.com/base");
    vi.stubEnv("NEXT_PUBLIC_API_URL", "https://api.example.com");
    expect(getWebSocketUrl()).toBe("wss://socket.example.com/base");
  });

  it("allows an explicit WebSocket URL without an API URL", () => {
    vi.stubEnv("NEXT_PUBLIC_WS_URL", "wss://socket.example.com");
    expect(getWebSocketUrl()).toBe("wss://socket.example.com");
  });

  it("defaults to localhost in development", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(getWebSocketUrl()).toBe("ws://localhost:8000");
  });

  it("derives wss from the page origin when the page is served over TLS and nothing is configured", () => {
    vi.stubGlobal("window", { location: { protocol: "https:", host: "ontokit.example.org" } });
    expect(getWebSocketUrl()).toBe("wss://ontokit.example.org");
  });

  it("falls back to the localhost default without throwing when nothing is configured", () => {
    expect(getWebSocketUrl()).toBe("ws://localhost:8000");
    vi.stubEnv("NODE_ENV", "test");
    expect(getWebSocketUrl()).toBe("ws://localhost:8000");
  });
});

describe.each([
  ["index", createIndexWebSocket, "ontology/index-ws"],
  ["lint", createLintWebSocket, "lint/ws"],
  ["quality", createQualityWebSocket, "quality/ws"],
] as const)("%s WebSocket URL", (_name, createWebSocket, endpoint) => {
  it.each([
    ["HTTPS base", "https://api.example.com:8443/base", "", "wss://api.example.com:8443/base"],
    ["HTTP base", "http://localhost:8000", "", "ws://localhost:8000"],
    ["HTTPS base with a trailing slash", "https://api.example.com:8443/base/", "", "wss://api.example.com:8443/base"],
    ["HTTP base with a trailing slash", "http://localhost:8000/", "", "ws://localhost:8000"],
    [
      "explicit base with a trailing slash",
      "https://api.example.com",
      "wss://socket.example.com/base/",
      "wss://socket.example.com/base",
    ],
  ])("joins the %s and encodes the token", (_case, apiUrl, wsUrl, expectedUrl) => {
    vi.stubEnv("NEXT_PUBLIC_API_URL", apiUrl);
    vi.stubEnv("NEXT_PUBLIC_WS_URL", wsUrl);
    const socketConstructor = vi.fn(function () { return {}; });
    vi.stubGlobal("WebSocket", socketConstructor);

    createWebSocket("p1", vi.fn(), undefined, undefined, "test token+&");

    expect(socketConstructor).toHaveBeenCalledWith(
      `${expectedUrl}/api/v1/projects/p1/${endpoint}?token=test%20token%2B%26`
    );
  });
});
