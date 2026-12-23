import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const CONFIG_PATH = join(REPO_ROOT, "lighthouserc.json");
const WORKFLOW_PATH = join(REPO_ROOT, ".github/workflows/lighthouse.yml");
const CHECK_SCRIPT_PATH = join(
  REPO_ROOT,
  "scripts/check-lighthouse-report.mjs",
);

interface MockLhrOverrides {
  performance?: number;
  accessibility?: number;
  bestPractices?: number;
  seo?: number;
  fcp?: number;
  lcp?: number;
  cls?: number;
  tbt?: number;
  speedIndex?: number;
}

function makeMockLhr(overrides: MockLhrOverrides = {}) {
  return {
    categories: {
      performance: { score: overrides.performance ?? 0.92 },
      accessibility: { score: overrides.accessibility ?? 0.95 },
      "best-practices": { score: overrides.bestPractices ?? 0.96 },
      seo: { score: overrides.seo ?? 0.9 },
    },
    audits: {
      "first-contentful-paint": { numericValue: overrides.fcp ?? 1100 },
      "largest-contentful-paint": { numericValue: overrides.lcp ?? 1800 },
      "cumulative-layout-shift": { numericValue: overrides.cls ?? 0.02 },
      "total-blocking-time": { numericValue: overrides.tbt ?? 120 },
      "speed-index": { numericValue: overrides.speedIndex ?? 1600 },
    },
  };
}

describe("Lighthouse performance regression testing (#1265)", () => {
  it("configures lighthouserc.json with score tracking, Web Vitals assertions, and report output", () => {
    const config = JSON.parse(readFileSync(CONFIG_PATH, "utf-8")) as {
      ci: {
        collect: { url: string[]; numberOfRuns: number };
        assert: { assertions: Record<string, unknown> };
        upload: { target: string; outputDir: string };
      };
    };

    expect(config.ci.collect.url.length).toBeGreaterThan(0);
    expect(config.ci.collect.numberOfRuns).toBeGreaterThanOrEqual(1);

    const assertions = config.ci.assert.assertions;
    expect(assertions).toHaveProperty("categories:performance");
    expect(assertions).toHaveProperty("categories:accessibility");
    expect(assertions).toHaveProperty("categories:best-practices");
    expect(assertions).toHaveProperty("categories:seo");
    expect(assertions).toHaveProperty("first-contentful-paint");
    expect(assertions).toHaveProperty("largest-contentful-paint");
    expect(assertions).toHaveProperty("cumulative-layout-shift");
    expect(assertions).toHaveProperty("total-blocking-time");

    expect(config.ci.upload.target).toBe("filesystem");
    expect(config.ci.upload.outputDir).toBe(".lighthouseci");
  });

  it("defines a GitHub Actions workflow that runs Lighthouse CI, flags regressions, and uploads reports", () => {
    const workflow = readFileSync(WORKFLOW_PATH, "utf-8");

    expect(workflow).toContain("@lhci/cli");
    expect(workflow).toContain("lighthouserc.json");
    expect(workflow).toContain("scripts/check-lighthouse-report.mjs");
    expect(workflow).toContain("actions/upload-artifact");
    expect(workflow).toContain("lighthouse-reports");
  });

  it("passes healthy Lighthouse reports and generates a summary report", () => {
    const tempDir = mkdtempSync(join(tmpdir(), "sorokit-lhci-pass-"));
    try {
      const reportPath = join(tempDir, "lhr-1.json");
      writeFileSync(reportPath, JSON.stringify(makeMockLhr()), "utf-8");

      const stdout = execFileSync(
        process.execPath,
        [CHECK_SCRIPT_PATH, tempDir, CONFIG_PATH],
        { encoding: "utf-8" },
      );

      expect(stdout).toContain("Lighthouse Performance Regression Report");
      expect(stdout).toContain("`categories:performance`");
      expect(stdout).toContain("92 / 100");
      expect(stdout).toContain("PASS");

      const summary = JSON.parse(
        readFileSync(join(tempDir, "summary.json"), "utf-8"),
      ) as { passed: boolean; failures: unknown[]; runCount: number };
      expect(summary.passed).toBe(true);
      expect(summary.failures).toHaveLength(0);
      expect(summary.runCount).toBe(1);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("flags performance score, LCP, and CLS regressions with a non-zero exit code", () => {
    const tempDir = mkdtempSync(join(tmpdir(), "sorokit-lhci-fail-"));
    try {
      const reportPath = join(tempDir, "lhr-1.json");
      writeFileSync(
        reportPath,
        JSON.stringify(
          makeMockLhr({
            performance: 0.42,
            lcp: 5400,
            cls: 0.35,
          }),
        ),
        "utf-8",
      );

      let exitStatus: number | undefined;
      let combinedOutput = "";
      try {
        execFileSync(
          process.execPath,
          [CHECK_SCRIPT_PATH, tempDir, CONFIG_PATH],
          { encoding: "utf-8", stdio: "pipe" },
        );
      } catch (err) {
        const execErr = err as {
          status?: number;
          stdout?: string;
          stderr?: string;
        };
        exitStatus = execErr.status;
        combinedOutput = `${execErr.stdout ?? ""}\n${execErr.stderr ?? ""}`;
      }

      expect(exitStatus).toBe(1);
      expect(combinedOutput).toContain("Lighthouse performance regression detected");
      expect(combinedOutput).toContain("categories:performance");
      expect(combinedOutput).toContain("largest-contentful-paint");
      expect(combinedOutput).toContain("cumulative-layout-shift");
      expect(combinedOutput).toContain("FAIL");
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
