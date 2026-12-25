import { useEffect, useState } from "react";

/** How often the price is refreshed while the display is on. */
export const PRICE_REFRESH_MS = 10_000;

const XLM_PRICE_URL =
  "https://api.coingecko.com/api/v3/simple/price?ids=stellar&vs_currencies=usd";

export async function fetchXlmUsdPrice(signal?: AbortSignal): Promise<number> {
  const res = await fetch(XLM_PRICE_URL, { signal });
  if (!res.ok) throw new Error(`Price request failed (${res.status})`);
  const body = (await res.json()) as { stellar?: { usd?: unknown } };
  const price = body.stellar?.usd;
  if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) {
    throw new Error("Unexpected price response");
  }
  return price;
}

/**
 * XLM price in USD, refreshed every `intervalMs` while `enabled`. Nothing is
 * requested while it is off.
 */
export function useXlmUsdPrice(
  enabled: boolean,
  intervalMs: number = PRICE_REFRESH_MS,
): { price: number | null; failed: boolean } {
  const [price, setPrice] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const load = async () => {
      try {
        const next = await fetchXlmUsdPrice(controller.signal);
        setPrice(next);
        setFailed(false);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    };
    void load();
    const id = setInterval(load, intervalMs);
    return () => {
      controller.abort();
      clearInterval(id);
    };
  }, [enabled, intervalMs]);

  return { price, failed };
}
