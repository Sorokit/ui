/**
 * AllocationInput — lets the user set target allocation percentages for each
 * asset in their portfolio.
 *
 * Features:
 * - Numeric input per asset clamped to 0–100 and rounded to 2 decimal places
 * - Live sum indicator with colour feedback (red when ≠ 100, green when exact)
 * - Every row is highlighted as invalid while the total is not exactly 100%
 * - Arrow Up / Arrow Down nudge a target by 0.1%
 * - "Distribute Evenly" button divides 100% evenly across all assets
 * - "Reset" button restores the current-allocation percentages
 * - Per-asset diff pill showing how much each target deviates from current
 */

import { useId, useState } from "react";

import { SLICE_COLORS } from "@/components/ui/PieChart";
import type { PortfolioAsset } from "@/lib/rebalancer";
import { cn } from "@/lib/utils";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface AllocationInputProps {
  assets: PortfolioAsset[];
  /** Controlled map of assetCode → target percentage (0–100) */
  targets: Record<string, number>;
  onChange: (updated: Record<string, number>) => void;
  disabled?: boolean;
  className?: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function sumTargets(targets: Record<string, number>): number {
  return Object.values(targets).reduce((s, v) => s + (isNaN(v) ? 0 : v), 0);
}

/** Arrow-key increment, in percentage points. */
const ARROW_STEP = 0.1;

/**
 * Targets are stored to the cent (0.01%), the same precision Distribute Evenly
 * works in (#1293). Extra typed decimals are rounded away on commit.
 */
export const MAX_ALLOCATION_DECIMALS = 2;

/** Clamps to 0–100 and rounds to MAX_ALLOCATION_DECIMALS places. */
function normalizeTarget(value: number): number {
  const factor = 10 ** MAX_ALLOCATION_DECIMALS;
  return Math.min(100, Math.max(0, Math.round(value * factor) / factor));
}

function decimalPlaces(raw: string): number {
  const match = /\.(\d*)/.exec(raw.trim());
  return match ? match[1].length : 0;
}

function diffLabel(diff: number): string {
  if (Math.abs(diff) < 0.01) return "";
  return diff > 0 ? `+${diff.toFixed(1)}%` : `${diff.toFixed(1)}%`;
}

// ─── Component ────────────────────────────────────────────────────────────────

export function AllocationInput({
  assets,
  targets,
  onChange,
  disabled = false,
  className,
}: AllocationInputProps) {
  const sum = sumTargets(targets);
  const remaining = parseFloat((100 - sum).toFixed(4));
  const isExact = Math.abs(remaining) < 0.01;
  const isOver = remaining < -0.01;
  // Highlight every row once the user has entered something and the total is
  // off, so it's clear the rows together — not one field — are invalid. An
  // untouched (all-zero) form isn't flagged.
  const isInvalid = !isExact && sum > 0;
  const totalErrorId = useId();
  // Issue #655: keep the raw text the user typed so clearing the field does not
  // immediately collapse to 0. The parsed value is only committed on blur.
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [pasteErrors, setPasteErrors] = useState<Record<string, string>>({});

  function clearPasteError(assetCode: string) {
    setPasteErrors((prev) => {
      if (!prev[assetCode]) return prev;
      const next = { ...prev };
      delete next[assetCode];
      return next;
    });
  }

  function handlePaste(assetCode: string, e: React.ClipboardEvent<HTMLInputElement>) {
    const raw = e.clipboardData.getData("text").trim();
    e.preventDefault();

    if (raw === "" || !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)) {
      setPasteErrors((prev) => ({
        ...prev,
        [assetCode]: "Enter a number between 0 and 100.",
      }));
      return;
    }

    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      setPasteErrors((prev) => ({
        ...prev,
        [assetCode]: "Enter a number between 0 and 100.",
      }));
      return;
    }

    clearPasteError(assetCode);
    setDraft((prev) => ({ ...prev, [assetCode]: raw }));
    onChange({ ...targets, [assetCode]: parsed });
  }
  const precisionErrorId = useId();
  const tooPrecise = Object.values(draft).some(
    (raw) => decimalPlaces(raw) > MAX_ALLOCATION_DECIMALS,
  );

  function handleChange(assetCode: string, raw: string) {
    clearPasteError(assetCode);
    setDraft((prev) => ({ ...prev, [assetCode]: raw }));
    if (raw.trim() === "") return;
    const parsed = parseFloat(raw);
    if (isNaN(parsed)) return;
    onChange({ ...targets, [assetCode]: normalizeTarget(parsed) });
  }

  function handleBlur(assetCode: string) {
    const raw = draft[assetCode];
    setDraft((prev) => {
      const next = { ...prev };
      delete next[assetCode];
      return next;
    });
    if (raw === undefined) return;
    const parsed = parseFloat(raw);
    const value = isNaN(parsed) ? 0 : normalizeTarget(parsed);
    onChange({ ...targets, [assetCode]: value });
  }

  function handleKeyDown(
    e: React.KeyboardEvent<HTMLInputElement>,
    assetCode: string,
  ) {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    // Step in tenths ourselves rather than relying on the native spinner, so
    // repeated presses don't accumulate float drift (0.1 + 0.2 ≠ 0.3).
    e.preventDefault();
    const raw = draft[assetCode];
    const parsed = raw !== undefined ? parseFloat(raw) : targets[assetCode] ?? 0;
    const current = isNaN(parsed) ? 0 : parsed;
    const delta = e.key === "ArrowUp" ? ARROW_STEP : -ARROW_STEP;
    const value = Math.min(100, Math.max(0, Math.round((current + delta) * 10) / 10));
    setDraft((prev) => {
      const next = { ...prev };
      delete next[assetCode];
      return next;
    });
    onChange({ ...targets, [assetCode]: value });
  }

  function handleEqualise() {
    setDraft({});
    if (assets.length === 0) return;
    const count = assets.length;
    // Issue #655: work in whole cents so the remainder can be distributed
    // without the float drift that produced 99.99% / 100.01% totals.
    const base = Math.floor((100 / count) * 100) / 100;
    const updated: Record<string, number> = {};
    assets.forEach((a) => {
      updated[a.assetCode] = base;
    });
    let remainderCents = Math.round((100 - base * count) * 100);
    // Hand the leftover cents to the largest current holdings first.
    const order = [...assets].sort((a, b) => b.currentPct - a.currentPct);
    let i = 0;
    while (remainderCents > 0 && order.length > 0) {
      const a = order[i % order.length];
      updated[a.assetCode] = Math.round((updated[a.assetCode] + 0.01) * 100) / 100;
      remainderCents -= 1;
      i += 1;
    }
    onChange(updated);
  }

  function handleReset() {
    setDraft({});
    const updated: Record<string, number> = {};
    assets.forEach((a) => {
      updated[a.assetCode] = parseFloat(a.currentPct.toFixed(2));
    });
    onChange(updated);
  }

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      {/* Header row */}
      <div className="flex items-center justify-between">
        <span className="text-[12px] font-medium text-ink-2">Target Allocation</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={handleEqualise}
            className="text-[11px] text-brand hover:underline disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Distribute Evenly
          </button>
          <span className="text-ink-4 text-[11px]">·</span>
          <button
            type="button"
            disabled={disabled}
            onClick={handleReset}
            className="text-[11px] text-ink-2 hover:underline disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Reset
          </button>
        </div>
      </div>

      {/* Per-asset rows */}
      <div className="flex flex-col gap-2">
        {assets.map((asset, i) => {
          // Treat missing/NaN targets as empty so the input never shows "NaN".
          const rawTarget = targets[asset.assetCode];
          const target = Number.isFinite(rawTarget) ? rawTarget : 0;
          const diff = target - asset.currentPct;
          const label = diffLabel(diff);
          const color = SLICE_COLORS[i % SLICE_COLORS.length];
          const pasteError = pasteErrors[asset.assetCode];
          const pasteErrorId = `allocation-paste-error-${asset.assetCode}`;
          const describedBy = pasteError
            ? pasteErrorId
            : isInvalid
              ? totalErrorId
              : undefined;

          return (
            <div key={asset.assetCode}>
              <div className="flex items-center gap-3">
              {/* Colour swatch */}
              <span
                aria-hidden="true"
                className="w-2.5 h-2.5 rounded-sm shrink-0"
                style={{ backgroundColor: color }}
              />

              {/* Asset code */}
              <span className="text-[13px] font-medium text-ink w-14 shrink-0 truncate">
                {asset.assetCode}
              </span>

              {/* Progress bar (shows current vs. target) */}
              <div
                className="flex-1 h-1.5 rounded-full bg-surface-2 overflow-hidden"
                aria-hidden="true"
              >
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.min(100, target)}%`,
                    backgroundColor: color,
                    opacity: 0.7,
                  }}
                />
              </div>

              {/* Diff pill */}
              {label && (
                <span
                  className={cn(
                    "text-[10px] font-semibold w-12 text-right tabular-nums shrink-0",
                    diff > 0 ? "text-green" : "text-orange",
                  )}
                  aria-label={`Difference: ${label}`}
                >
                  {label}
                </span>
              )}

              {/* Numeric input */}
              <div className="relative shrink-0">
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={ARROW_STEP}
                  value={draft[asset.assetCode] ?? (target === 0 ? "" : target)}
                  placeholder="0"
                  disabled={disabled}
                  aria-label={`Target allocation for ${asset.assetCode}`}
                  aria-invalid={pasteError ? true : isInvalid || undefined}
                  aria-describedby={describedBy}
                  aria-invalid={isInvalid || undefined}
                  aria-describedby={
                    [
                      isInvalid ? totalErrorId : null,
                      decimalPlaces(draft[asset.assetCode] ?? "") > MAX_ALLOCATION_DECIMALS
                        ? precisionErrorId
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" ") || undefined
                  }
                  onChange={(e) => handleChange(asset.assetCode, e.target.value)}
                  onBlur={() => handleBlur(asset.assetCode)}
                  onKeyDown={(e) => handleKeyDown(e, asset.assetCode)}
                  onPaste={(e) => handlePaste(asset.assetCode, e)}
                  className={cn(
                    "h-8 w-20 rounded-lg border bg-surface-2 pl-3 pr-6",
                    "text-[12px] text-ink tabular-nums",
                    "outline-none transition-colors",
                    isInvalid
                      ? "border-red focus:border-red focus:ring-1 focus:ring-error-dim"
                      : "border-line focus:border-line-2 focus:ring-1 focus:ring-brand-dim",
                    "disabled:opacity-40 disabled:cursor-not-allowed",
                    "[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none",
                  )}
                />
                <span
                  aria-hidden="true"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-ink-3 pointer-events-none"
                >
                  %
                </span>
              </div>

              {/* Per-row invalid-total indicator */}
              <span
                aria-hidden="true"
                data-testid={`allocation-row-error-${asset.assetCode}`}
                className={cn(
                  "w-3 text-center text-[11px] font-semibold text-red shrink-0",
                  !isInvalid && "invisible",
                )}
              >
                {isInvalid ? "!" : ""}
              </span>
              </div>
              {pasteError && (
                <p
                  id={pasteErrorId}
                  role="alert"
                  className="mt-1 ml-17 text-[11px] text-red"
                >
                  {pasteError}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {/* Sum indicator */}
      <div
        className={cn(
          "flex items-center justify-between rounded-lg px-3.5 py-2.5 border text-[12px] font-medium transition-colors",
          isExact
            ? "bg-success-dim border-success-dim-strong text-green"
            : isOver
              ? "bg-error-dim border-error-dim-strong text-red"
              : "bg-surface-2 border-line text-ink-2",
        )}
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        <span>Total</span>
        <span className="tabular-nums">
          {sum.toFixed(1)}%
          {!isExact && (
            <span className="ml-1.5 font-normal text-[11px]">
              {isOver
                ? `(${Math.abs(remaining).toFixed(1)}% over)`
                : `(${remaining.toFixed(1)}% remaining)`}
            </span>
          )}
        </span>
      </div>

      {tooPrecise && (
        <p id={precisionErrorId} className="text-[11px] text-orange">
          Targets support at most {MAX_ALLOCATION_DECIMALS} decimal places. Extra decimals are
          rounded.
        </p>
      )}

      {isOver ? (
        <p id={totalErrorId} role="alert" className="text-[11px] text-red">
          Total allocation exceeds 100%. Reduce one or more targets.
        </p>
      ) : (
        isInvalid && (
          <p id={totalErrorId} className="text-[11px] text-red">
            Total allocation must equal 100%. Increase one or more targets.
          </p>
        )
      )}
    </div>
  );
}
