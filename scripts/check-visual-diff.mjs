#!/usr/bin/env node
/**
 * Parses a Playwright JSON visual regression report, prints a clear summary,
 * flags any visual diffs as GitHub Actions annotations and step summaries, and
 * exits with a non-zero code whenever regressions are detected (#1266).
 */
import { appendFileSync, existsSync, readFileSync } from "node:fs";

const reportPath = process.argv[2];
if (!reportPath) {
  console.error("Usage: node scripts/check-visual-diff.mjs <visual-report.json>");
  process.exit(1);
}

if (!existsSync(reportPath)) {
  console.error(`Visual regression report not found: ${reportPath}`);
  process.exit(1);
}

const report = JSON.parse(readFileSync(reportPath, "utf-8"));

/** @type {Array<{ title: string; project: string; status: string; diffs: string[]; error: string }>} */
const entries = [];

/**
 * Walks nested Playwright report suites recursively to collect test outcomes.
 * @param {Array<Record<string, unknown>>} suites
 * @param {string[]} prefix
 */
function walkSuites(suites, prefix = []) {
  for (const suite of suites ?? []) {
    const nextPrefix = suite.title ? [...prefix, String(suite.title)] : prefix;
    for (const spec of suite.specs ?? []) {
      const specTitle = [...nextPrefix, String(spec.title ?? "")].join(" › ");
      for (const testEntry of spec.tests ?? []) {
        const project = String(testEntry.projectName ?? "default");
        const results = Array.isArray(testEntry.results) ? testEntry.results : [];
        const finalResult = results[results.length - 1] ?? {};
        const status = String(finalResult.status ?? testEntry.status ?? "unknown");
        const attachments = Array.isArray(finalResult.attachments)
          ? finalResult.attachments
          : [];
        const diffs = attachments
          .filter(
            (att) =>
              typeof att?.name === "string" &&
              (att.name.includes("diff") ||
                att.name.includes("actual") ||
                att.name.includes("expected")),
          )
          .map((att) => `${att.name}: ${att.path ?? "(inline)"}`);
        const errorMsg =
          typeof finalResult.error?.message === "string"
            ? finalResult.error.message.split("\n")[0]
            : "";

        entries.push({
          title: specTitle,
          project,
          status,
          diffs,
          error: errorMsg,
        });
      }
    }
    walkSuites(suite.suites ?? [], nextPrefix);
  }
}

walkSuites(report.suites ?? []);

const failed = entries.filter(
  (entry) => entry.status === "failed" || entry.status === "timedOut",
);
const passed = entries.filter((entry) => entry.status === "passed");
const skipped = entries.filter((entry) => entry.status === "skipped");

console.log(
  `Visual regression summary: ${passed.length} passed, ${failed.length} failed, ${skipped.length} skipped (${entries.length} total).`,
);

for (const entry of failed) {
  const details = entry.diffs.length > 0 ? ` (${entry.diffs.join(", ")})` : "";
  console.error(`FAIL [${entry.project}] ${entry.title}${details}`);
  if (entry.error) {
    console.error(`  ${entry.error}`);
  }
  if (process.env.GITHUB_ACTIONS === "true") {
    const annotation = `Visual diff detected in [${entry.project}] ${entry.title}${entry.error ? `: ${entry.error}` : ""}`;
    console.log(`::error::${annotation}`);
  }
}

const summaryPath = process.env.GITHUB_STEP_SUMMARY;
if (summaryPath) {
  const lines = [
    "## Visual Regression Summary",
    "",
    `- **Passed:** ${passed.length}`,
    `- **Failed (visual diffs flagged):** ${failed.length}`,
    `- **Skipped:** ${skipped.length}`,
    "",
  ];

  if (failed.length > 0) {
    lines.push(
      "| Project | Test | Diff Artifacts |",
      "| --- | --- | --- |",
      ...failed.map(
        (entry) =>
          `| \`${entry.project}\` | ${entry.title} | ${entry.diffs.length > 0 ? entry.diffs.join("<br>") : "See uploaded report"} |`,
      ),
      "",
    );
  }

  appendFileSync(summaryPath, `${lines.join("\n")}\n`, "utf-8");
}

if (failed.length > 0) {
  console.error(
    "\nFailing build: visual regressions detected. Inspect the uploaded Playwright visual report or run `npm run test:visual:update` if the changes are intentional.",
  );
  process.exit(1);
}
