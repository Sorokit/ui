import { Refresh01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Tooltip } from "@/components/ui/Tooltip";
import { useSorokit } from "@/context/useSorokit";
import { useFeeData } from "@/hooks/useFeeData";
import { useIsVisible } from "@/hooks/useIsVisible";
import { cn, toXLM } from "@/lib/utils";

export const MIN_NETWORK_BASE_FEE = 100;

/**
 * Base fee (stroops) above which the network is treated as surge pricing:
 * more than 3x the 100-stroop minimum means ledgers are full and
 * transactions are bidding against each other for inclusion.
 */
export const SURGE_FEE_THRESHOLD = MIN_NETWORK_BASE_FEE * 3;

/** Speed multipliers a user can apply on top of the recommended fee. */
export const FEE_MULTIPLIERS = [1.2, 1.5, 2] as const;
export type FeeMultiplier = (typeof FEE_MULTIPLIERS)[number];

/**
 * Recommended fee scaled by `multiplier`, rounded up to a whole stroop.
 * Computed in tenths to avoid float artifacts (500 * 1.2 is
 * 600.0000000000001 in floating point, which would round up to 601).
 */
export function applyFeeMultiplier(fee: string, multiplier: number): string {
  const stroops = parseInt(fee, 10);
  if (Number.isNaN(stroops)) return fee;
  const tenths = Math.round(multiplier * 10);
  return String(Math.ceil((stroops * tenths) / 10));
}

/** Default gas price polling interval (#1285): fees refresh every 10 seconds. */
export const DEFAULT_FEE_REFRESH_INTERVAL = 10_000;

/** How long the "Prices updated" notice stays visible after a price change. */
export const PRICES_UPDATED_NOTICE_MS = 3_000;

export interface FeeData {
  baseFee: string;
  recommended: string;
}

interface FeeEstimatorProps {
  className?: string;
  /**
   * Auto-refresh interval in ms. Defaults to 10 000 (#1285) so the estimate
   * never goes stale while the user is preparing a transaction. 0 = no refresh.
   */
  refreshInterval?: number;
  /** Compact single-line display variant. */
  compact?: boolean;
  /** Callback fired when fee data loads successfully. */
  onFeeLoad?: (fee: FeeData) => void;
  /** Custom fee override value in stroops. */
  customFee?: string;
  /** Callback fired when custom fee input changes. */
  onCustomFeeChange?: (customFee: string) => void;
  /**
   * Callback fired when the user toggles a speed multiplier. Receives the
   * multiplier (null when cleared) and the resulting fee in stroops.
   */
  onMultiplierChange?: (multiplier: FeeMultiplier | null, fee: string | null) => void;
}

export function FeeEstimator({
  className,
  refreshInterval = DEFAULT_FEE_REFRESH_INTERVAL,
  compact,
  onFeeLoad,
  customFee: customFeeProp,
  onCustomFeeChange,
  onMultiplierChange,
}: FeeEstimatorProps) {
  const { registerWatcher } = useSorokit();
  const [containerRef, isVisible] = useIsVisible<HTMLDivElement>();
  const [internalCustomFee, setInternalCustomFee] = useState(
    customFeeProp ?? "",
  );
  const [prevCustomFeeProp, setPrevCustomFeeProp] = useState(customFeeProp);
  const [customFeeError, setCustomFeeError] = useState<string | null>(null);

  if (customFeeProp !== prevCustomFeeProp) {
    setPrevCustomFeeProp(customFeeProp);
    if (customFeeProp !== undefined) {
      setInternalCustomFee(customFeeProp);
    }
  }

  const customFee =
    customFeeProp !== undefined ? customFeeProp : internalCustomFee;

  const handleCustomFeeChange = (val: string) => {
    setInternalCustomFee(val);
    if (!val.trim()) {
      setCustomFeeError(null);
      onCustomFeeChange?.("");
      return;
    }
    const parsed = parseInt(val, 10);
    if (Number.isNaN(parsed) || parsed < MIN_NETWORK_BASE_FEE) {
      setCustomFeeError(`Fee must be at least ${MIN_NETWORK_BASE_FEE} stroops`);
      onCustomFeeChange?.("");
    } else {
      setCustomFeeError(null);
      onCustomFeeChange?.(val);
    }
  };

  // Issue #442: `onFeeLoad` is normally an inline arrow, so it had a new
  // identity on every parent render. As a `load` dependency that rebuilt
  // `load`, re-ran the effect and fired another request per render (and the
  // callback itself usually sets parent state, so it fed itself). Kept in a ref
  // instead: the latest callback is always used, but `load` only depends on
  // `client`, so mount performs exactly one request.
  const onFeeLoadRef = useRef(onFeeLoad);
  useEffect(() => {
    onFeeLoadRef.current = onFeeLoad;
  }, [onFeeLoad]);

  const intervalIdRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Issue #442: generation counter - an estimate that resolves after a newer
  const {
    fee,
    loading,
    error,
    load: hookLoad,
  } = useFeeData(refreshInterval, isVisible);

  useEffect(() => {
    if (fee) {
      onFeeLoadRef.current?.(fee);
    }
  }, [fee]);

  // Issue #1285: tell the user when a poll brings in different gas prices, so
  // they know the estimate they are looking at is the latest one. The first
  // load is not an "update", and neither is a poll returning identical fees.
  // Every load yields a new `fee` object even when the values are identical,
  // so the hide timer lives in a ref: tying it to the effect cleanup would
  // cancel it on the next same-price poll and leave the notice stuck.
  const lastFeeRef = useRef<FeeData | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pricesUpdated, setPricesUpdated] = useState(false);
  useEffect(() => {
    if (!fee) return;
    const prev = lastFeeRef.current;
    lastFeeRef.current = fee;
    if (
      prev &&
      (prev.baseFee !== fee.baseFee || prev.recommended !== fee.recommended)
    ) {
      setPricesUpdated(true);
      if (noticeTimerRef.current !== null) clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = setTimeout(() => {
        noticeTimerRef.current = null;
        setPricesUpdated(false);
      }, PRICES_UPDATED_NOTICE_MS);
    }
  }, [fee]);
  useEffect(
    () => () => {
      if (noticeTimerRef.current !== null) clearTimeout(noticeTimerRef.current);
    },
    [],
  );

  const load = useCallback(async () => {
    const loaded = await hookLoad();
    // `fee` keeps its identity when prices are unchanged, so the effect above
    // won't run; still report a refresh the user asked for.
    if (loaded && loaded === fee) onFeeLoadRef.current?.(loaded);
  }, [hookLoad, fee]);

  // Register a cancel callback so `resetTransactionWatchers` can stop polling
  // on network switch (#715) and unmount (#861).
  useEffect(() => {
    const cancel = () => {
      if (intervalIdRef.current !== null) {
        clearInterval(intervalIdRef.current);
        intervalIdRef.current = null;
      }
    };
    const deregister = registerWatcher?.(cancel) ?? (() => {});
    return () => {
      deregister();
      cancel();
    };
  }, [registerWatcher]);

  const [multiplier, setMultiplier] = useState<FeeMultiplier | null>(null);
  const multipliedFee =
    fee && multiplier !== null ? applyFeeMultiplier(fee.recommended, multiplier) : null;

  const handleMultiplierToggle = (value: FeeMultiplier) => {
    const next = multiplier === value ? null : value;
    setMultiplier(next);
    onMultiplierChange?.(
      next,
      fee && next !== null ? applyFeeMultiplier(fee.recommended, next) : null,
    );
  };

  const baseFeeStroops = fee ? parseInt(fee.baseFee, 10) : NaN;
  const isSurge = !Number.isNaN(baseFeeStroops) && baseFeeStroops > SURGE_FEE_THRESHOLD;

  const compactContent = fee
    ? `Base: ${fee.baseFee} stroops · Recommended: ${fee.recommended} stroops`
    : null;

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label="Network fee estimate"
      className={cn(
        compact
          ? "inline-flex items-center gap-2"
          : "rounded-xl border border-line bg-surface overflow-hidden",
        className,
      )}
    >
      {compact ? (
        <div aria-live="polite" aria-atomic="true">
          {loading && !fee ? (
            <span className="text-[11px] text-ink-3">Loading…</span>
          ) : error ? (
            <span className="inline-flex items-center gap-2 text-[11px] text-red">
              <span role="alert">{error}</span>
              <button
                type="button"
                onClick={() => void load()}
                className="underline text-ink-2 hover:text-ink cursor-pointer"
              >
                Retry
              </button>
            </span>
          ) : fee ? (
            <span className="inline-flex items-center gap-2 text-[11px] text-ink">
              {compactContent}
              {pricesUpdated && <PricesUpdatedNotice />}
              {isSurge && (
                <span role="alert">
                  <Badge variant="warning">Surge pricing</Badge>
                </span>
              )}
            </span>
          ) : null}
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between px-5 py-4 border-b border-line">
            <div>
              <h3 className="text-[13px] font-semibold text-ink">
                Network Fee
              </h3>
              <p className="text-[11px] text-ink-3 mt-0.5">
                Current Stellar base fee estimate
              </p>
            </div>
            <Tooltip content="Refresh">
              <button
                onClick={() => void load()}
                disabled={loading}
                className="p-1.5 rounded-lg hover:bg-surface-2 text-ink-3 hover:text-ink-2 transition-colors disabled:opacity-40"
                aria-label="Refresh fee estimate"
              >
                <HugeiconsIcon
                  icon={Refresh01Icon}
                  size={14}
                  color="currentColor"
                  strokeWidth={1.5}
                  className={loading ? "animate-spin" : ""}
                />
              </button>
            </Tooltip>
          </div>

          <div className="px-5 py-4" aria-live="polite" aria-atomic="true">
            {loading && !fee ? (
              <div className="flex gap-4">
                <div className="h-8 w-24 rounded-lg bg-surface-2 animate-pulse" />
                <div className="h-8 w-24 rounded-lg bg-surface-2 animate-pulse" />
              </div>
            ) : error ? (
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <p className="text-[12px] text-red" role="alert">
                  {error}
                </p>
                <button
                  type="button"
                  onClick={() => void load()}
                  disabled={loading}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg bg-surface-2 hover:bg-surface-3 text-ink transition-colors border border-line"
                >
                  Retry
                </button>
              </div>
            ) : fee ? (
              <>
                {isSurge && <SurgeWarning baseFee={baseFeeStroops} />}
                {pricesUpdated && (
                  <div className="mb-3">
                    <PricesUpdatedNotice />
                  </div>
                )}
                <div className="flex items-center gap-4">
                  <FeeCell
                    label="Base Fee"
                    value={fee.baseFee}
                    unit="stroops"
                  />
                  <div className="w-px h-8 bg-line" />
                  <FeeCell
                    label="Recommended"
                    value={fee.recommended}
                    unit="stroops"
                    highlight
                    highFee={
                      parseInt(fee.recommended, 10) >
                      parseInt(fee.baseFee, 10) * 2
                    }
                  />
                </div>
                <div className="mt-4 pt-4 border-t border-line">
                  <div className="flex items-center justify-between gap-3">
                    <span
                      id="fee-multiplier-label"
                      className="text-[11px] font-medium text-ink-2"
                    >
                      Speed Multiplier
                    </span>
                    <div
                      role="group"
                      aria-labelledby="fee-multiplier-label"
                      className="flex items-center gap-1.5"
                    >
                      {FEE_MULTIPLIERS.map((m) => (
                        <button
                          key={m}
                          type="button"
                          aria-pressed={multiplier === m}
                          onClick={() => handleMultiplierToggle(m)}
                          className={cn(
                            "px-2.5 py-1 text-[11px] font-medium rounded-lg border transition-colors",
                            multiplier === m
                              ? "border-brand bg-brand-dim text-brand"
                              : "border-line bg-surface-2 text-ink-2 hover:text-ink",
                          )}
                        >
                          {m.toFixed(1)}x
                        </button>
                      ))}
                    </div>
                  </div>
                  {multipliedFee !== null && (
                    <p
                      data-testid="multiplied-fee"
                      className="text-[11px] text-ink-3 mt-1.5"
                    >
                      Priority fee: <span className="text-ink font-semibold">{multipliedFee}</span>{" "}
                      stroops (≈ {toXLM(multipliedFee)} XLM) for faster inclusion
                    </p>
                  )}
                </div>
                <div className="mt-4 pt-4 border-t border-line">
                  <label
                    htmlFor="custom-fee-input"
                    className="block text-[11px] font-medium text-ink-2 mb-1.5"
                  >
                    Custom Fee Override (stroops/op)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="custom-fee-input"
                      type="number"
                      min={MIN_NETWORK_BASE_FEE}
                      placeholder={`Min ${MIN_NETWORK_BASE_FEE}`}
                      value={customFee}
                      onChange={(e) => handleCustomFeeChange(e.target.value)}
                      className="px-3 py-1.5 text-[12px] bg-surface-2 border border-line rounded-lg text-ink focus:outline-none focus:border-brand w-36"
                      aria-label="Custom fee in stroops"
                      aria-invalid={!!customFeeError}
                      aria-describedby={
                        customFeeError ? "custom-fee-error" : undefined
                      }
                    />
                    {customFee && !customFeeError && (
                      <span className="text-[11px] text-ink-3">
                        (≈ {toXLM(customFee)} XLM)
                      </span>
                    )}
                  </div>
                  {customFeeError && (
                    <p
                      id="custom-fee-error"
                      role="alert"
                      className="text-[11px] text-red mt-1"
                    >
                      {customFeeError}
                    </p>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}

function PricesUpdatedNotice() {
  return (
    <span role="status" data-testid="prices-updated">
      <Badge variant="primary">Prices updated</Badge>
    </span>
  );
}

function SurgeWarning({ baseFee }: { baseFee: number }) {
  const ratio = (baseFee / MIN_NETWORK_BASE_FEE).toFixed(1);
  return (
    <div
      role="alert"
      data-testid="surge-warning"
      className="mb-4 rounded-lg border border-warning-dim bg-warning-dim px-3 py-2"
    >
      <div className="flex items-center gap-2">
        <Badge variant="warning">Surge pricing</Badge>
        <span className="text-[12px] font-semibold text-ink">
          Network fees are elevated ({ratio}x the minimum)
        </span>
      </div>
      <p className="text-[11px] text-ink-2 mt-1">
        The base fee is {baseFee} stroops. Ledgers are at capacity, so
        transactions are competing on fee for inclusion. Pay at least the
        recommended fee, or wait for congestion to ease.
      </p>
    </div>
  );
}

export function FeeCell({
  label,
  value,
  unit,
  highlight,
  highFee,
}: {
  label: string;
  value: string;
  unit: string;
  highlight?: boolean;
  highFee?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-4">
          {label}
        </span>
        {highFee && <Badge variant="warning">High fee</Badge>}
      </div>
      <div className="flex items-baseline gap-1.5">
        <span
          className={cn(
            "text-[18px] font-semibold leading-none",
            highlight ? "text-brand" : "text-ink",
          )}
        >
          {Number.isNaN(parseInt(value, 10)) ? "—" : value}
        </span>
        <span className="text-[10px] text-ink-3">{unit}</span>
      </div>
      <span className="text-[10px] text-ink-3">
        {Number.isNaN(parseInt(value, 10))
          ? "(≈ — XLM)"
          : `(≈ ${toXLM(value)} XLM)`}
      </span>
    </div>
  );
}
