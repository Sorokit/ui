#!/usr/bin/env node
// Evaluates Lighthouse CI JSON reports against the performance budgets in
// lighthouserc.json, emits a Markdown summary (including $GITHUB_STEP_SUMMARY
// when running in GitHub Actions), and exits non-zero on error-level
// regressions. See issue #1265.

import {
  appendFileSync,
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ASSERTIONS = {
  "categories:performance": ["error", { minScore: 0.7 }],
  "categories:accessibility": ["warn", { minScore: 0.8 }],
  "categories:best-practices": ["warn", { minScore: 0.8 }],
  "categories:seo": ["warn", { minScore: 0.8 }],
  "first-contentful-paint": ["warn", { maxNumericValue: 3000 }],
  "largest-contentful-paint": ["error", { maxNumericValue: 4000 }],
  "cumulative-layout-shift": ["error", { maxNumericValue: 0.1 }],
  "total-blocking-time": ["warn", { maxNumericValue: 600 }],
  "speed-index": ["warn", { maxNumericValue: 4500 }],
};

function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function loadAssertions(configPath) {
  if (!configPath || !existsSync(configPath)) {
    return DEFAULT_ASSERTIONS;
  }
  const raw = JSON.parse(readFileSync(configPath, "utf-8"));
  return raw?.ci?.assert?.assertions ?? DEFAULT_ASSERTIONS;
}

function loadReports(targetPath) {
  const absPath = resolve(targetPath);
  if (!existsSync(absPath)) {
    throw new Error(`Lighthouse report path not found: ${absPath}`);
  }

  const stat = statSync(absPath);
  if (stat.isFile()) {
    const parsed = JSON.parse(readFileSync(absPath, "utf-8"));
    if (Array.isArray(parsed)) {
      const representative = parsed.filter((entry) => entry.isRepresentativeRun);
      const selected = representative.length > 0 ? representative : parsed;
      return selected
        .map((entry) => entry.jsonPath)
        .filter((p) => typeof p === "string" && existsSync(p))
        .map((p) => JSON.parse(readFileSync(p, "utf-8")));
    }
    return [parsed];
  }

  const manifestPath = join(absPath, "manifest.json");
  if (existsSync(manifestPath)) {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf-8"));
    if (Array.isArray(manifest) && manifest.length > 0) {
      const representative = manifest.filter(
        (entry) => entry.isRepresentativeRun,
      );
      const selected = representative.length > 0 ? representative : manifest;
      const fromManifest = selected
        .map((entry) => entry.jsonPath)
        .filter((p) => typeof p === "string" && existsSync(p))
        .map((p) => JSON.parse(readFileSync(p, "utf-8")));
      if (fromManifest.length > 0) return fromManifest;
    }
  }

  const jsonFiles = readdirSync(absPath)
    .filter(
      (name) =>
        name.endsWith(".json") &&
        name !== "manifest.json" &&
        name !== "summary.json" &&
        name !== "assertion-results.json",
    )
    .sort();

  const reports = [];
  for (const name of jsonFiles) {
    const parsed = JSON.parse(readFileSync(join(absPath, name), "utf-8"));
    if (parsed && (parsed.categories || parsed.audits)) {
      reports.push(parsed);
    }
  }
  return reports;
}

function formatMetricValue(key, value) {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "n/a";
  }
  if (key.startsWith("categories:")) {
    return `${Math.round(value * 100)} / 100`;
  }
  if (key === "cumulative-layout-shift") {
    return value.toFixed(3);
  }
  return `${Math.round(value)} ms`;
}

function formatBudget(key, options) {
  if (typeof options.minScore === "number") {
    return `>= ${Math.round(options.minScore * 100)} / 100`;
  }
  if (typeof options.maxNumericValue === "number") {
    return key === "cumulative-layout-shift"
      ? `<= ${options.maxNumericValue}`
      : `<= ${options.maxNumericValue} ms`;
  }
  return "configured";
}

export function evaluateReports(reports, assertions) {
  if (!Array.isArray(reports) || reports.length === 0) {
    throw new Error("No Lighthouse JSON reports found to evaluate.");
  }

  const results = [];

  for (const [key, rule] of Object.entries(assertions)) {
    const [level, options] = Array.isArray(rule) ? rule : [rule, {}];
    const safeOptions = options && typeof options === "object" ? options : {};

    let actual = null;
    if (key.startsWith("categories:")) {
      const categoryId = key.slice("categories:".length);
      const scores = reports
        .map((r) => r?.categories?.[categoryId]?.score)
        .filter((v) => typeof v === "number");
      actual = median(scores);
    } else {
      const values = reports
        .map((r) => r?.audits?.[key]?.numericValue)
        .filter((v) => typeof v === "number");
      actual = median(values);
    }

    let passed = true;
    if (typeof safeOptions.minScore === "number") {
      passed = actual !== null && actual >= safeOptions.minScore;
    } else if (typeof safeOptions.maxNumericValue === "number") {
      passed = actual !== null && actual <= safeOptions.maxNumericValue;
    }

    const status = passed ? "PASS" : level === "error" ? "FAIL" : "WARN";
    results.push({
      metric: key,
      level,
      actual,
      formattedActual: formatMetricValue(key, actual),
      budget: formatBudget(key, safeOptions),
      passed,
      status,
    });
  }

  const failures = results.filter((r) => r.status === "FAIL");
  const warnings = results.filter((r) => r.status === "WARN");

  return {
    runCount: reports.length,
    results,
    failures,
    warnings,
    passed: failures.length === 0,
  };
}

export function formatMarkdownSummary(evaluation) {
  const lines = [
    "## Lighthouse Performance Regression Report",
    "",
    `Evaluated **${evaluation.runCount}** Lighthouse run(s): ` +
      `**${evaluation.failures.length}** error regression(s), ` +
      `**${evaluation.warnings.length}** warning(s).`,
    "",
    "| Metric | Score / Value | Budget | Status |",
    "| --- | --- | --- | --- |",
  ];

  for (const row of evaluation.results) {
    lines.push(
      `| \`${row.metric}\` | ${row.formattedActual} | ${row.budget} | ${row.status} |`,
    );
  }

  lines.push("");
  return lines.join("\n");
}

function main() {
  const reportTarget = process.argv[2] ?? ".lighthouseci";
  const configPath = process.argv[3] ?? "lighthouserc.json";

  const assertions = loadAssertions(configPath);
  const reports = loadReports(reportTarget);
  const evaluation = evaluateReports(reports, assertions);
  const markdown = formatMarkdownSummary(evaluation);

  console.log(markdown);

  const absTarget = resolve(reportTarget);
  if (existsSync(absTarget) && statSync(absTarget).isDirectory()) {
    writeFileSync(
      join(absTarget, "summary.json"),
      JSON.stringify(evaluation, null, 2) + "\n",
      "utf-8",
    );
  }

  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`, "utf-8");
  }

  if (!evaluation.passed) {
    const failedMetrics = evaluation.failures
      .map((f) => `${f.metric} (${f.formattedActual}, expected ${f.budget})`)
      .join(", ");
    console.error(
      `Lighthouse performance regression detected: ${failedMetrics}`,
    );
    process.exit(1);
  }
}

const isDirectExecution =
  Boolean(process.argv[1]) &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  main();
}
