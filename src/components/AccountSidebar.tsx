/**
 * AccountSidebar
 *
 * A collapsible, mobile-responsive drawer showing account details: address
 * (with copy), all asset balances, the 5 most recent transactions, and
 * account quick links (network switcher, block explorer, disconnect).
 * Designed to be triggered from anywhere in the app (e.g. via
 * a button click or other trigger).
 *
 * Balance/account data refreshes on an interval while the sidebar is open,
 * via `useSorokit().refreshAccount()` — sorokit-ui has no blockchain logic
 * of its own (see package.json's description), so "real-time" here means
 * polling through whatever `sorokit-core` client the host app provides,
 * the same pattern already used by `ContractEventFeed`'s `pollInterval` and
 * `FeeEstimator`'s `refreshInterval`.
 *
 * @component
 * @example
 * ```tsx
 * import { AccountSidebar } from 'sorokit-ui';
 *
 * function App() {
 *   const [open, setOpen] = useState(false);
 *   return (
 *     <>
 *       <button onClick={() => setOpen(true)}>Open Account</button>
 *       <AccountSidebar open={open} onClose={() => setOpen(false)} />
 *     </>
 *   );
 * }
 * ```
 */
import {
  ArrowDown01Icon,
  ArrowUp01Icon,
  Cancel01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";

import { AddressDisplay } from "@/components/AddressDisplay";
import { AssetBadge } from "@/components/AssetBadge";
import { Button } from "@/components/ui/Button";
import { AssetRowSkeleton } from "@/components/ui/Skeleton";
import { useSorokit } from "@/context/useSorokit";
import { useBiometric } from "@/hooks/useBiometric";
import {
  isLocale,
  LOCALE_LABELS,
  SUPPORTED_LOCALES,
  useI18n,
} from "@/i18n";
import { type Transaction } from "@/lib/client";
import { cn } from "@/lib/utils";

import { TxRow } from "./TransactionHistory";

const COLLAPSED_STORAGE_KEY = "sorokit-account-sidebar-collapsed";
const RECENT_TX_LIMIT = 5;

export interface AccountSidebarProps {
  /** Whether the sidebar is visible */
  open: boolean;
  /** Called on backdrop click, close button, or Escape */
  onClose: () => void;
  /** Auto-refresh interval for account/balance data in ms while open. 0 disables polling. */
  refreshIntervalMs?: number;
}

export function AccountSidebar({
  open,
  onClose,
  refreshIntervalMs = 15_000,
}: AccountSidebarProps) {
  const {
    address,
    isConnected,
    balances,
    isLoadingAccount,
    refreshAccount,
    disconnectWallet,
    network,
    client,
  } = useSorokit();
  const [collapsed, setCollapsed] = useState(() => {
    if (typeof localStorage === "undefined") return false;
    return localStorage.getItem(COLLAPSED_STORAGE_KEY) === "true";
  });
  const { locale, setLocale, t } = useI18n();
  const {
    supported: biometricSupported,
    enabled: biometricEnabled,
    enable: enableBiometric,
    disable: disableBiometric,
  } = useBiometric();
  const [biometricError, setBiometricError] = useState(false);
  const [recentTxs, setRecentTxs] = useState<Transaction[]>([]);
  const [txLoading, setTxLoading] = useState(false);
  const [txError, setTxError] = useState<string | null>(null);
  // Bumped by the Retry button to re-run the recent-transactions effect.
  const [txReloadKey, setTxReloadKey] = useState(0);
  const [activeBalanceIndex, setActiveBalanceIndex] = useState(0);
  const balanceItemRefs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(COLLAPSED_STORAGE_KEY, String(collapsed));
  }, [collapsed]);

  // Load the 5 most recent transactions when the sidebar opens for a
  // connected address. Deferred via setTimeout(0), same pattern
  // SorokitProvider uses for its own data-loading effects.
  useEffect(() => {
    if (!open || !address || !client) return;
    let active = true;
    const timerId = window.setTimeout(() => {
      setTxLoading(true);
      setTxError(null);
      client
        .transaction.getHistory(address, 1, RECENT_TX_LIMIT)
        .then(({ data, error }) => {
          if (!active) return;
          if (error) {
            setTxError(error);
            return;
          }
          setRecentTxs(data ?? []);
        })
        .catch((err: unknown) => {
          if (!active) return;
          setTxError(
            err instanceof Error && err.message
              ? err.message
              : "Failed to load recent transactions",
          );
        })
        .finally(() => {
          if (active) setTxLoading(false);
        });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timerId);
    };
  }, [open, address, client, txReloadKey]);

  // Poll account/balance data while the sidebar is open.
  useEffect(() => {
    if (!open || !isConnected || refreshIntervalMs <= 0) return;
    const id = setInterval(() => {
      void refreshAccount();
    }, refreshIntervalMs);
    return () => clearInterval(id);
  }, [open, isConnected, refreshIntervalMs, refreshAccount]);

  // Escape closes the sidebar.
  useEffect(() => {
    if (!open) return;
    function handleKeyDown(e: globalThis.KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  // Clamp the active balance-listbox index in render rather than an effect
  // (no cascading re-render) so it always stays in range as the balance list
  // changes shape, e.g. after a refresh drops an asset with a zero balance.
  const clampedActiveBalanceIndex = Math.min(
    activeBalanceIndex,
    Math.max(0, balances.length - 1),
  );

  /**
   * Standard ARIA `listbox` keyboard navigation: ArrowDown/ArrowUp move the
   * active descendant, Enter "selects" it (triggers a balance refresh scoped
   * to that asset's row is out of scope without a per-asset refresh API, so
   * Enter re-triggers the same refreshAccount() the "Refresh balances" button
   * uses, scoped to acting on the highlighted item for parity with a real
   * selection).
   */
  function handleBalanceListKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (balances.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveBalanceIndex((i) => {
        const next = (i + 1) % balances.length;
        balanceItemRefs.current[next]?.focus();
        return next;
      });
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveBalanceIndex((i) => {
        const next = (i - 1 + balances.length) % balances.length;
        balanceItemRefs.current[next]?.focus();
        return next;
      });
    } else if (e.key === "Enter") {
      e.preventDefault();
      void refreshAccount();
    }
  }

  if (!open) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-black/60"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Account details"
        className={cn(
          "fixed top-0 right-0 z-50 h-full flex flex-col",
          "bg-surface border-l border-line shadow-2xl",
          "animate-in slide-in-from-right duration-200",
          collapsed ? "w-[88px]" : "w-full sm:w-[340px]",
        )}
      >
        <div className="flex items-center justify-between px-4 h-14 border-b border-line shrink-0">
          {!collapsed && (
            <h2 className="text-[13px] font-semibold text-ink">Account</h2>
          )}
          <div className="flex items-center gap-1 ml-auto">
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              aria-label={collapsed ? "Expand account sidebar" : "Collapse account sidebar"}
              aria-pressed={collapsed}
              className="p-1.5 rounded-lg hover:bg-surface-2 text-ink-3 hover:text-ink-2 transition-colors"
            >
              <HugeiconsIcon
                icon={collapsed ? ArrowDown01Icon : ArrowUp01Icon}
                size={14}
                color="currentColor"
                strokeWidth={1.5}
                className={collapsed ? "-rotate-90" : "rotate-90"}
              />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close account sidebar"
              className="p-1.5 rounded-lg hover:bg-surface-2 text-ink-3 hover:text-ink-2 transition-colors"
            >
              <HugeiconsIcon
                icon={Cancel01Icon}
                size={14}
                color="currentColor"
                strokeWidth={1.5}
              />
            </button>
          </div>
        </div>

        {!address ? (
          <p className="text-[13px] text-ink-3 text-center py-10 px-4">
            Connect your wallet to view account details
          </p>
        ) : (
          <div className="flex-1 overflow-y-auto">
            {/* Address */}
            <div className={cn("px-4 py-4 border-b border-line", collapsed && "px-2 flex justify-center")}>
              {collapsed ? (
                <div
                  className="w-8 h-8 rounded-full bg-brand flex items-center justify-center text-[11px] font-bold text-white shrink-0"
                  title={address}
                >
                  {address.slice(0, 2).toUpperCase()}
                </div>
              ) : (
                <AddressDisplay address={address} showFull label="Address" size="sm" />
              )}
            </div>

            {/* Balances */}
            <div className={cn("py-3", collapsed ? "px-2" : "px-4")}>
              {!collapsed && (
                <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-4 mb-2">
                  Assets ({balances.length})
                </p>
              )}
              {isLoadingAccount && balances.length === 0 ? (
                <div className={collapsed ? "" : "rounded-lg border border-line overflow-hidden"}>
                  <AssetRowSkeleton />
                </div>
              ) : balances.length === 0 ? (
                !collapsed && (
                  <p role="status" className="text-[12px] text-ink-3">
                    No linked accounts. Fund this address or connect another
                    wallet to see balances here.
                  </p>
                )
              ) : collapsed ? (
                <div className="flex flex-col items-center gap-2">
                  {balances.slice(0, 3).map((b) => (
                    <div
                      key={b.asset}
                      className="w-6 h-6 rounded-full bg-surface-2 flex items-center justify-center text-[9px] font-bold text-ink-2"
                      title={`${b.balance} ${b.assetType === "native" ? "XLM" : (b.assetCode ?? b.asset)}`}
                    >
                      {(b.assetType === "native" ? "XLM" : (b.assetCode ?? b.asset)).slice(0, 2)}
                    </div>
                  ))}
                </div>
              ) : (
                <div
                  role="listbox"
                  aria-label="Account balances"
                  aria-activedescendant={`balance-item-${clampedActiveBalanceIndex}`}
                  tabIndex={0}
                  onKeyDown={handleBalanceListKeyDown}
                  className="flex flex-col gap-3 outline-none"
                >
                  {balances.map((b, i) => (
                    <div
                      key={b.asset}
                      id={`balance-item-${i}`}
                      ref={(el) => {
                        balanceItemRefs.current[i] = el;
                      }}
                      role="option"
                      aria-selected={i === clampedActiveBalanceIndex}
                      tabIndex={-1}
                      onClick={() => setActiveBalanceIndex(i)}
                      className={cn(
                        "flex items-center justify-between rounded-md px-1 -mx-1 py-0.5",
                        i === clampedActiveBalanceIndex && "bg-surface-2",
                      )}
                    >
                      <AssetBadge balance={b} size="sm" showIssuer={false} />
                      <span className="text-[12px] font-semibold tabular-nums text-ink">
                        {parseFloat(b.balance).toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 4,
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {!collapsed && (
              <>
                {/* Recent transactions */}
                <div className="px-4 py-3 border-t border-line">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-4 mb-2">
                    Recent Activity
                  </p>
                  {txError && !txLoading ? (
                    <div
                      role="alert"
                      className="flex flex-col items-start gap-2 rounded-lg border border-error-dim-strong bg-error-dim px-3 py-2"
                    >
                      <p className="text-[12px] font-medium text-red">
                        Couldn&apos;t load recent transactions
                      </p>
                      <p className="text-[11px] text-ink-3">{txError}</p>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setTxReloadKey((k) => k + 1)}
                      >
                        Retry
                      </Button>
                    </div>
                  ) : txLoading && recentTxs.length === 0 ? (
                    <div className="flex flex-col gap-2">
                      {[1, 2, 3].map((i) => (
                        <div key={i} className="h-10 rounded-lg bg-surface-2 animate-pulse" />
                      ))}
                    </div>
                  ) : recentTxs.length === 0 ? (
                    <p className="text-[12px] text-ink-3">No recent transactions</p>
                  ) : (
                    <div className="rounded-lg border border-line overflow-hidden -mx-4">
                      {recentTxs.map((tx) => (
                        <TxRow key={tx.hash} tx={tx} />
                      ))}
                    </div>
                  )}
                </div>

                {/* Settings quick links */}
                <div className="px-4 py-3 border-t border-line flex flex-col gap-2">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-4 mb-1">
                    {t("settings.title")}
                  </p>
                  {network && (
                    <div className="flex items-center justify-between text-[12px] text-ink-2">
                      <span>{t("settings.network")}</span>
                      <span className="capitalize">{network.name}</span>
                    </div>
                  )}

                  {/* Language selector (#1157) */}
                  <div className="flex items-center justify-between text-[12px] text-ink-2">
                    <label htmlFor="sorokit-language-select">
                      {t("settings.language")}
                    </label>
                    <select
                      id="sorokit-language-select"
                      aria-label={t("settings.language")}
                      value={locale}
                      onChange={(event) => {
                        if (isLocale(event.target.value)) {
                          setLocale(event.target.value);
                        }
                      }}
                      className="rounded-md border border-line bg-surface px-2 py-1 text-[12px] text-ink"
                    >
                      {SUPPORTED_LOCALES.map((code) => (
                        <option key={code} value={code}>
                          {LOCALE_LABELS[code]}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Biometric quick unlock toggle (#1152) */}
                  <div className="flex items-center justify-between text-[12px] text-ink-2">
                    <label htmlFor="sorokit-biometric-toggle">
                      {t("settings.biometricUnlock")}
                    </label>
                    <input
                      id="sorokit-biometric-toggle"
                      type="checkbox"
                      checked={biometricEnabled}
                      disabled={!biometricSupported}
                      onChange={(event) => {
                        setBiometricError(false);
                        if (event.target.checked) {
                          void enableBiometric().then((ok) => {
                            if (!ok) setBiometricError(true);
                          });
                        } else {
                          disableBiometric();
                        }
                      }}
                      className="accent-brand"
                    />
                  </div>
                  {!biometricSupported && (
                    <p className="text-[11px] text-ink-4">
                      {t("settings.biometricUnsupported")}
                    </p>
                  )}
                  {biometricError && (
                    <p role="alert" className="text-[11px] text-red">
                      {t("settings.biometricError")}
                    </p>
                  )}

                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void refreshAccount()}
                    disabled={isLoadingAccount}
                  >
                    {t("settings.refreshBalances")}
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    requireConfirm
                    confirmLabel="Confirm disconnect?"
                    onClick={() => {
                      void disconnectWallet();
                      onClose();
                    }}
                  >
                    {t("settings.disconnect")}
                  </Button>
                </div>
              </>
            )}
          </div>
        )}
      </aside>
    </>
  );
}
