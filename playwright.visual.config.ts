import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright visual regression configuration (#1266).
 *
 * Uses Playwright's built-in screenshot comparison (`toHaveScreenshot`) with
 * deterministic rendering settings (fixed viewport, reduced motion, disabled
 * CSS animations, UTC timezone) so UI regressions produce actionable pixel
 * diffs locally and in CI without adding external visual-SaaS dependencies.
 */
export default defineConfig({
  testDir: "./e2e/visual",
  snapshotPathTemplate: "{testDir}/__snapshots__/{projectName}/{arg}{ext}",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: process.env.CI
    ? [
        ["github"],
        ["html", { open: "never", outputFolder: "playwright-report/visual" }],
        ["json", { outputFile: "test-results/visual-report.json" }],
      ]
    : [
        ["list"],
        ["html", { open: "never", outputFolder: "playwright-report/visual" }],
        ["json", { outputFile: "test-results/visual-report.json" }],
      ],
  expect: {
    toHaveScreenshot: {
      animations: "disabled",
      caret: "hide",
      maxDiffPixelRatio: 0.01,
    },
  },
  use: {
    baseURL: "http://127.0.0.1:5173",
    colorScheme: "dark",
    deviceScaleFactor: 1,
    locale: "en-US",
    reducedMotion: "reduce",
    timezoneId: "UTC",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "desktop-chrome",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: "mobile-chrome",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 390, height: 844 },
      },
    },
  ],
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port 5173 --strictPort",
    url: "http://127.0.0.1:5173",
    reuseExistingServer: !process.env.CI,
  },
});
