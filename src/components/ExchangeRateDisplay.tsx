import { useEffect, useState } from "react";

export interface ExchangeRateResponse {
  rate: number | null | undefined;
  updatedAt?: string;
}

export interface ExchangeRateDisplayProps {
  /** Base asset symbol (e.g. "XLM"). */
  baseAsset: string;
  /** Quote asset symbol (e.g. "USDC"). */
  quoteAsset: string;
  /** Async fetcher returning the current rate response. */
  fetchRate?: (
    baseAsset: string,
    quoteAsset: string,
    signal?: AbortSignal,
  ) => Promise<ExchangeRateResponse | null | undefined>;
  /** Optional static rate when not using `fetchRate`. */
  rate?: number | null;
  /** Request timeout in milliseconds before showing a timeout error. Defaults to 5000. */
  timeoutMs?: number;
  /** Fallback text displayed when a valid positive rate is unavailable. */
  fallbackText?: string;
  /** Number of decimal places for formatted rates. Defaults to 4. */
  precision?: number;
  /** Optional extra CSS classes. */
  className?: string;
}

interface RateState {
  loading: boolean;
  rate: number | null;
  error: string | null;
  isZero: boolean;
}

function isValidPositiveRate(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/**
 * Displays a formatted asset pair exchange rate with resilient handling for
 * zero rates, null/empty API responses, request timeouts, and fallback UI.
 */
export function ExchangeRateDisplay({
  baseAsset,
  quoteAsset,
  fetchRate,
  rate: staticRate,
  timeoutMs = 5000,
  fallbackText = "Rate unavailable",
  precision = 4,
  className = "",
}: ExchangeRateDisplayProps) {
  const [state, setState] = useState<RateState>(() => {
    if (fetchRate) {
      return { loading: true, rate: null, error: null, isZero: false };
    }
    if (staticRate === 0) {
      return { loading: false, rate: null, error: null, isZero: true };
    }
    return {
      loading: false,
      rate: isValidPositiveRate(staticRate) ? staticRate : null,
      error: null,
      isZero: false,
    };
  });

  useEffect(() => {
    if (!fetchRate) {
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    const loadRate = async () => {
      setState({ loading: true, rate: null, error: null, isZero: false });

      let timerId: ReturnType<typeof setTimeout> | undefined;
      const timeoutPromise = new Promise<never>((_, reject) => {
        timerId = setTimeout(() => {
          controller.abort();
          reject(new Error("Exchange rate request timed out"));
        }, timeoutMs);
      });

      try {
        const response = await Promise.race([
          fetchRate(baseAsset, quoteAsset, controller.signal),
          timeoutPromise,
        ]);

        if (cancelled) return;

        if (!response || response.rate === null || response.rate === undefined) {
          setState({ loading: false, rate: null, error: null, isZero: false });
          return;
        }

        if (response.rate === 0) {
          setState({ loading: false, rate: null, error: null, isZero: true });
          return;
        }

        if (!isValidPositiveRate(response.rate)) {
          setState({ loading: false, rate: null, error: null, isZero: false });
          return;
        }

        setState({
          loading: false,
          rate: response.rate,
          error: null,
          isZero: false,
        });
      } catch (err) {
        if (cancelled) return;
        const message =
          err instanceof Error && err.message
            ? err.message
            : "Failed to fetch exchange rate";
        setState({ loading: false, rate: null, error: message, isZero: false });
      } finally {
        if (timerId !== undefined) {
          clearTimeout(timerId);
        }
      }
    };

    void loadRate();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [baseAsset, quoteAsset, fetchRate, timeoutMs]);

  const effectiveState: RateState = fetchRate
    ? state
    : {
        loading: false,
        rate: isValidPositiveRate(staticRate) ? staticRate : null,
        error: null,
        isZero: staticRate === 0,
      };

  return (
    <div
      className={`inline-flex flex-col gap-1 rounded-md border border-line bg-surface px-3 py-2 text-xs text-ink ${className}`.trim()}
      data-testid="exchange-rate-display"
    >
      {effectiveState.loading ? (
        <span className="text-ink-3" data-testid="exchange-rate-loading">
          Loading {baseAsset}/{quoteAsset} rate...
        </span>
      ) : effectiveState.rate !== null ? (
        <span className="font-mono font-medium" data-testid="exchange-rate-value">
          1 {baseAsset} = {effectiveState.rate.toFixed(precision)} {quoteAsset}
        </span>
      ) : (
        <>
          <span
            role="status"
            className="text-ink-3"
            data-testid="exchange-rate-fallback"
          >
            {fallbackText}
          </span>
          {effectiveState.isZero && (
            <span className="text-[11px] text-ink-3" data-testid="exchange-rate-zero-notice">
              {baseAsset}/{quoteAsset} rate returned zero
            </span>
          )}
          {effectiveState.error && (
            <span
              role="alert"
              className="text-[11px] text-red"
              data-testid="exchange-rate-error"
            >
              {effectiveState.error}
            </span>
          )}
        </>
      )}
    </div>
  );
}
