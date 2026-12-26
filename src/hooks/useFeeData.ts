import { useCallback, useEffect, useMemo, useState } from "react";

import type { FeeData } from "@/components/FeeEstimator"; // Or wherever it's defined
import { useSorokit } from "@/context/useSorokit";
import type { SorokitClient } from "@/lib/client";

let globalFeeData: FeeData | null = null;
let globalLoading = false;
let globalError: string | null = null;
const subscribers = new Set<() => void>();
// Network the cached fee data belongs to, and a generation counter bumped on
// every network switch so a request still in flight for the old network can
// never write its (stale) result into the new network's cache.
let globalNetworkKey: string | null = null;
let globalGeneration = 0;

/**
 * How long an estimate counts as fresh. Stellar closes a ledger roughly every
 * 5s, so refetching sooner (another estimator mounting, one scrolling in and
 * out of view) cannot return newer fees. Interval ticks and manual `load()`
 * calls ignore this and always hit the network.
 */
export const FEE_FRESH_MS = 5_000;
let globalFetchedAt = 0;
let globalFetchedClient: SorokitClient | null = null;

function isFresh(client: SorokitClient): boolean {
  return (
    globalFeeData !== null &&
    globalFetchedClient === client &&
    Date.now() - globalFetchedAt < FEE_FRESH_MS
  );
}

function notify() {
  subscribers.forEach((cb) => cb());
}

let activeInterval: number | null = null;
let pollingCount = 0;

function networkKey(network: { name?: string; passphrase?: string } | null | undefined): string | null {
  if (!network) return null;
  return `${network.name ?? ""}|${network.passphrase ?? ""}`;
}

export function useFeeData(refreshInterval = 0, isVisible: boolean = true) {
  const { client, network } = useSorokit();
  const [, forceRender] = useState({});
  const currentNetworkKey = networkKey(network);

  // #955 — pause polling while the tab is backgrounded. Browsers throttle
  // timers in hidden tabs anyway, so the poll buys nothing there but still
  // costs network requests; `visibilitychange` lets the interval be cleared
  // outright and re-armed with a fresh estimate when the tab comes back.
  const [tabVisible, setTabVisible] = useState<boolean>(() =>
    typeof document === "undefined" ? true : document.visibilityState !== "hidden",
  );

  useEffect(() => {
    if (typeof document === "undefined") return;
    const onVisibilityChange = () => {
      setTabVisible(document.visibilityState !== "hidden");
    };
    onVisibilityChange();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  // Resolves with the fee this request loaded, or null if it was skipped,
  // failed, or was superseded by a network switch.
  const load = useCallback(async (): Promise<FeeData | null> => {
    if (!client || globalLoading) return null;
    const generation = globalGeneration;
    globalLoading = true;
    notify();
    try {
      const { data, error } = await client.transaction.estimateFee();
      if (generation !== globalGeneration) return null;
      if (error) {
        globalError = error;
      } else if (data) {
        const next: FeeData = {
          baseFee: Math.max(100, parseInt(data.baseFee || "0", 10) || 0).toString(),
          recommended: Math.max(100, parseInt(data.recommended || "0", 10) || 0).toString(),
        };
        // Keep the previous object when the prices are unchanged, so effects
        // depending on `fee` don't re-run on every poll.
        if (
          globalFeeData?.baseFee !== next.baseFee ||
          globalFeeData?.recommended !== next.recommended
        ) {
          globalFeeData = next;
        }
        globalFetchedAt = Date.now();
        globalFetchedClient = client;
        globalError = null;
        return globalFeeData;
      }
    } catch (e) {
      if (generation !== globalGeneration) return null;
      globalError = e instanceof Error ? e.message : "Request timed out";
    } finally {
      if (generation === globalGeneration) {
        globalLoading = false;
        notify();
      }
    }
    return null;
  }, [client]);

  // Issue #958: on a network switch, drop the previous network's fees at once
  // (instead of showing them until the next polling tick) and fetch fresh
  // ones. Several mounted estimators share this cache; the first to see the
  // new network key performs the reset, the rest find it already current.
  useEffect(() => {
    if (currentNetworkKey === globalNetworkKey) return;
    const isSwitch = globalNetworkKey !== null && currentNetworkKey !== null;
    globalNetworkKey = currentNetworkKey;
    if (!isSwitch) return;

    globalGeneration++;
    globalFeeData = null;
    globalFetchedClient = null;
    globalError = null;
    globalLoading = false;
    notify();
    void load();
  }, [currentNetworkKey, load]);

  useEffect(() => {
    const cb = () => forceRender({});
    subscribers.add(cb);
    return () => {
      subscribers.delete(cb);
      if (subscribers.size === 0) {
        globalFeeData = null;
        globalFetchedClient = null;
        globalLoading = false;
        globalError = null;
        globalNetworkKey = null;
        globalGeneration++;
      }
    };
  }, []);

  useEffect(() => {
    if (!isVisible || !tabVisible || !client) return;

    // Fetch immediately on mount/resume, unless a request is already running or
    // the shared cache is still fresh.
    if (!globalLoading && !isFresh(client)) {
      void load();
    }

    if (refreshInterval > 0) {
      pollingCount++;
      if (pollingCount === 1 && !activeInterval) {
        activeInterval = window.setInterval(() => {
          if (!globalLoading) void load();
        }, refreshInterval);
      }
      
      return () => {
        pollingCount--;
        if (pollingCount === 0 && activeInterval !== null) {
          clearInterval(activeInterval);
          activeInterval = null;
        }
      };
    }
  }, [client, isVisible, tabVisible, refreshInterval, load]);

  // Stable identity while nothing changed, so consumers can safely list the
  // whole result as a dependency without re-rendering forever.
  const fee = globalFeeData;
  const loading = globalLoading;
  const error = globalError;
  return useMemo(() => ({ fee, loading, error, load }), [fee, loading, error, load]);
}
