import { defineConfig } from "@playwright/test";

const port = Number(process.env.LAYOUT_PORT || 8941);
if (!Number.isInteger(port) || port < 8700 || port > 9999) {
  throw new Error("Choose a local port from 8700 through 9999 for the layout tests.");
}
const baseURL = `http://127.0.0.1:${port}`;

// Real layout at phone and desktop width, for a signed-in member. Every API read is
// synthetic, so this suite needs no API, credentials, or network beyond the dev server.
export default defineConfig({
  testDir: "./ui-tests",
  testMatch: ["layout-*.spec.ts"],
  outputDir: "test-results/layout",
  forbidOnly: true,
  workers: 2,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: "list",
  webServer: {
    command: `node node_modules/next/dist/bin/next dev --webpack --hostname 127.0.0.1 --port ${port}`,
    url: `${baseURL}/privacy`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      AUTH_MODE: "required",
      // Placeholders only: sign-in never runs, and the specs answer the session read.
      ZITADEL_ISSUER: "http://127.0.0.1:9",
      ZITADEL_CLIENT_ID: "layout-tests",
      ZITADEL_CLIENT_SECRET: "layout-tests",
      NEXTAUTH_SECRET: "layout-tests-only",
      NEXTAUTH_URL: baseURL,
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
    { name: "desktop", use: { browserName: "chromium", viewport: { width: 1440, height: 900 } } },
  ],
});
