import { defineConfig } from "@playwright/test";

const port = Number(process.env.GRAPH_PHONE_PORT || 8931);
if (!Number.isInteger(port) || port < 8700 || port > 9999) {
  throw new Error("Choose a local port from 8700 through 9999 for the graph phone test.");
}
const baseURL = `http://127.0.0.1:${port}`;

// The graph runs on synthetic reads from the in-memory demo editor, so this suite
// needs no API, credentials, or network beyond the local dev server.
export default defineConfig({
  testDir: "./ui-tests",
  testMatch: ["graph-phone.spec.ts", "editor-panels-phone.spec.ts"],
  outputDir: "test-results/graph-phone",
  forbidOnly: true,
  workers: 2,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  webServer: {
    command: `node node_modules/next/dist/bin/next dev --webpack --hostname 127.0.0.1 --port ${port}`,
    url: `${baseURL}/projects/compare-demo/compare`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      AUTH_MODE: "disabled",
      NEXT_PUBLIC_API_URL: baseURL,
      NEXT_TELEMETRY_DISABLED: "1",
      CODEX_CI: "",
      CODEX_SANDBOX: "",
      CODEX_THREAD_ID: "",
    },
  },
  use: {
    baseURL,
    colorScheme: "light",
    locale: "en-US",
    timezoneId: "America/Los_Angeles",
    reducedMotion: "reduce",
  },
  projects: [
    { name: "phone", use: { browserName: "chromium", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } },
    { name: "desktop", use: { browserName: "chromium", viewport: { width: 1280, height: 800 } } },
  ],
});
