# Visual Regression Testing (#1266)

Sorokit UI uses Playwright's built-in visual screenshot comparison (`expect(...).toHaveScreenshot()`) to capture visual diffs and flag unintended UI regressions across components, screens, viewports, and themes.

## Architecture

| File | Purpose |
| --- | --- |
| `playwright.visual.config.ts` | Dedicated visual test configuration (fixed desktop/mobile viewports, disabled CSS animations, hidden caret, UTC timezone, HTML + JSON diff reports). |
| `e2e/visual/components.visual.spec.ts` | Visual regression specs covering `ConnectScreen`, `WalletScreen`, `AccountScreen`, `TransactionsScreen` (including `ActivityTimeline`), `SorobanScreen`, `NetworkScreen`, and dark/light themes. |
| `scripts/check-visual-diff.mjs` | Parses `test-results/visual-report.json`, flags visual regressions in stdout/GitHub Actions annotations/Step Summary, and exits non-zero when diffs exceed the configured threshold. |
| `.github/workflows/visual-regression.yml` | Runs visual regression checks in CI on pushes and pull requests, flags visual diffs, and uploads diff images + the interactive Playwright HTML report. |

## Running Locally

Run visual regression checks against committed baselines:

```bash
npm run test:visual
```

Generate or update baseline snapshots after intentional UI changes:

```bash
npm run test:visual:update
```

Inspect the diff report when a visual change is flagged:

```bash
npx playwright show-report playwright-report/visual
```

## CI Integration

Every push and pull request targeting `main` or `develop` runs `.github/workflows/visual-regression.yml`:

1. Starts the Vite dev server and renders each screen/component in Chromium at desktop (`1280x800`) and mobile (`390x844`) viewports.
2. Compares captured screenshots against committed baselines under `e2e/visual/__snapshots__/`.
3. Fails the workflow and annotates the PR via `scripts/check-visual-diff.mjs` whenever pixel differences exceed `maxDiffPixelRatio` (`0.01`).
4. Uploads the interactive HTML report and expected/actual/diff PNGs as the `visual-regression-report` artifact.
5. Supports manual baseline regeneration via `workflow_dispatch` (`update_snapshots: true`), uploading the Linux-rendered baselines as `visual-regression-baselines`.
