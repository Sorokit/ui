import {
  ArrowDown01Icon,
  ChevronDownIcon,
  ClockIcon,
  Delete01Icon,
  Refresh01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { useSorokit } from "@/context/useSorokit";
import type { AllowanceEntry } from "@/lib/client";
import { cn } from "@/lib/utils";

interface AllowanceManagerProps {
  className?: string;
  /** Current Soroban ledger sequence, used to evaluate ledger-based expiry. */
  currentLedger?: number;
}

/**
 * Valid 56-character Stellar testnet account address used when no wallet
 * address is available. The previous fallback was 55 characters long, which
 * made the RPC reject it (issue #650).
 */
const FALLBACK_ADDRESS = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";

function formatAssetName(entry: AllowanceEntry): string {
  if (entry.tokenCode && entry.tokenCode !== "XLM") {
    return entry.tokenCode;
  }
  if (entry.asset === "native") {
    return "XLM";
  }
  return entry.asset;
}

export function formatCurrency(amount: string, tokenCode?: string): string {
  if (!tokenCode || tokenCode === "XLM") {
    return amount;
  }
  if (!amount) return amount;
  const [intPart, fracPart] = amount.split(".");
  if (!intPart || !/^-?\d+$/.test(intPart)) return amount;
  // Issue #650: group the digits as a string instead of routing the balance
  // through parseFloat, which truncated 7-decimal stroops and 128-bit values.
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  if (fracPart === undefined) return grouped;
  const trimmed = fracPart.slice(0, 7);
  return trimmed ? `${grouped}.${trimmed}` : grouped;
}

export function isExpired(
  expirationDate?: string,
  expirationLedger?: number,
  currentLedger?: number,
): boolean {
  // Issue #650: allowances can expire by Soroban ledger sequence rather than by
  // wall-clock time — check the ledger first when both values are known.
  if (typeof expirationLedger === "number" && typeof currentLedger === "number") {
    return currentLedger >= expirationLedger;
  }
  if (!expirationDate) return false;
  const time = new Date(expirationDate).getTime();
  if (Number.isNaN(time)) return false;
  return time < Date.now();
}

/** Approximate Stellar ledger close time, used to turn ledger counts into wall-clock estimates. */
export const LEDGER_CLOSE_SECONDS = 5;

function formatRelativeDuration(seconds: number): string {
  const abs = Math.abs(seconds);
  let value: number;
  let unit: string;
  if (abs < 60) {
    value = Math.round(abs);
    unit = "second";
  } else if (abs < 3600) {
    value = Math.round(abs / 60);
    unit = "minute";
  } else if (abs < 86400) {
    value = Math.round(abs / 3600);
    unit = "hour";
  } else {
    value = Math.round(abs / 86400);
    unit = "day";
  }
  const label = `~${value} ${unit}${value === 1 ? "" : "s"}`;
  return seconds >= 0 ? `${label} from now` : `${label} ago`;
}

/**
 * Estimate when an allowance expiring at `expirationLedger` will lapse, given
 * the network's current ledger and ~5-second ledger close times.
 */
export function estimateLedgerExpiry(
  expirationLedger: number,
  currentLedger: number,
  nowMs: number = Date.now(),
): { date: Date; relative: string } {
  const seconds = (expirationLedger - currentLedger) * LEDGER_CLOSE_SECONDS;
  return {
    date: new Date(nowMs + seconds * 1000),
    relative: formatRelativeDuration(seconds),
  };
}

/**
 * Returns an inline validation message for a spender address, or null when it
 * is acceptable. Approving the active account as its own spender is blocked.
 */
export function validateSpender(spender: string, activeAddress?: string | null): string | null {
  const trimmed = spender.trim();
  if (!trimmed) return "Spender address is required";
  if (activeAddress && trimmed.toUpperCase() === activeAddress.trim().toUpperCase()) {
    return "You can't approve your own address as a spender";
  }
  return null;
}

function truncateAddress(address: string, start = 8, end = 6): string {
  if (address.length <= start + end) return address;
  return `${address.slice(0, start)}...${address.slice(-end)}`;
}

const SORT_COLUMNS = [
  { key: "asset", label: "Asset" },
  { key: "spender", label: "Spender" },
  { key: "amount", label: "Amount" },
  { key: "expiry", label: "Expiry" },
] as const;

type SortColumn = (typeof SORT_COLUMNS)[number]["key"];

function compareAmounts(a: string, b: string): number {
  const decimal = /^([+-]?)(\d*)(?:\.(\d*))?$/;
  const left = decimal.exec(a.trim());
  const right = decimal.exec(b.trim());
  if (!left || !right) return Number(a) - Number(b);

  const places = Math.max(left[3]?.length ?? 0, right[3]?.length ?? 0);
  const toUnits = ([, sign, whole, fraction = ""]: RegExpExecArray) =>
    BigInt(`${sign}${whole || "0"}${fraction.padEnd(places, "0")}`);
  const difference = toUnits(left) - toUnits(right);
  return difference < 0n ? -1 : difference > 0n ? 1 : 0;
}

function expirySortValue(entry: AllowanceEntry, currentLedger: number | undefined, now: number) {
  if (entry.expirationLedger != null && currentLedger != null) {
    return { group: 0, value: now + (entry.expirationLedger - currentLedger) * LEDGER_CLOSE_SECONDS * 1000 };
  }
  const date = Date.parse(entry.expirationDate ?? "");
  if (Number.isFinite(date)) return { group: 0, value: date };
  if (entry.expirationLedger != null) return { group: 1, value: entry.expirationLedger };
  return { group: 2, value: 0 };
}

/** Lists and manages token allowances, with sorting by asset, spender, amount, or expiry. */
export function AllowanceManager({ className, currentLedger }: AllowanceManagerProps) {
  const { address, isConnected, client } = useSorokit();
  const [allowances, setAllowances] = useState<AllowanceEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [processing, setProcessing] = useState<Record<string, 'increase' | 'decrease' | 'revoke' | null>>({});
  const [showNewForm, setShowNewForm] = useState(false);
  // Issue #1294: allowance keys with a transaction in flight. Tracked in a ref
  // (not just state) so two actions fired in the same tick can't both pass
  // the check and submit competing approve/revoke txs for one allowance.
  const inFlight = useRef(new Set<string>());

  const [sort, setSort] = useState<{ column: SortColumn; ascending: boolean; referenceTime: number } | null>(null);

  const sortedAllowances = useMemo(() => {
    if (!sort) return allowances;
    const direction = sort.ascending ? 1 : -1;
    return [...allowances].sort((a, b) => {
      switch (sort.column) {
        case "asset":
          return direction * formatAssetName(a).localeCompare(formatAssetName(b));
        case "spender":
          return direction * (a.spenderName || a.spender).localeCompare(b.spenderName || b.spender);
        case "amount":
          return direction * compareAmounts(a.amount, b.amount);
        case "expiry": {
          const aExpiry = expirySortValue(a, currentLedger, sort.referenceTime);
          const bExpiry = expirySortValue(b, currentLedger, sort.referenceTime);
          // Ledger-only expiries without a reference ledger follow dated entries.
          return aExpiry.group - bExpiry.group || direction * (aExpiry.value - bExpiry.value);
        }
      }
    });
  }, [allowances, currentLedger, sort]);

  const sourceAccount = address || FALLBACK_ADDRESS;

  const loadAllowances = useCallback(async () => {
    try {
      const { data, error: err } = await client.allowance.getAllowances(sourceAccount);
      if (err) {
        setError(err);
        return;
      }
      setAllowances(data ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load allowances");
    } finally {
      setLoading(false);
    }
  }, [client, sourceAccount]);

  useEffect(() => {
    let active = true;
    if (!isConnected || !address || !client) {
      return;
    }
    client
      .allowance.getAllowances(sourceAccount)
      .then(({ data, error: err }) => {
        if (!active) return;
        if (err) {
          setError(err);
        } else {
          setAllowances(data ?? []);
        }
        setLoading(false);
      })
      .catch((e) => {
        if (!active) return;
        setError(e instanceof Error ? e.message : "Failed to load allowances");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [address, client, isConnected, sourceAccount]);

  const handleIncrease = async (entry: AllowanceEntry) => {
    const key = `${entry.asset}-${entry.spender}`;
    if (inFlight.current.has(key)) return;
    inFlight.current.add(key);
    setProcessing(prev => ({ ...prev, [key]: 'increase' }));

    try {
      const params = {
        sourceAccount,
        asset: entry.asset,
        spender: entry.spender,
        amount: "100.00",
      };

      const { error: err } = await client.allowance.approveAllowance(params);
      if (err) {
        setError(err);
        return;
      }

      await loadAllowances();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to increase allowance");
    } finally {
      inFlight.current.delete(key);
      setProcessing(prev => ({ ...prev, [key]: null }));
    }
  };

  const handleDecrease = async (entry: AllowanceEntry, newAmount: string) => {
    const key = `${entry.asset}-${entry.spender}`;
    if (inFlight.current.has(key)) return;
    inFlight.current.add(key);
    setProcessing(prev => ({ ...prev, [key]: 'decrease' }));

    try {
      const params = {
        sourceAccount,
        asset: entry.asset,
        spender: entry.spender,
        amount: newAmount,
      };

      const { error: err } = await client.allowance.approveAllowance(params);
      if (err) {
        setError(err);
        return;
      }

      await loadAllowances();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to decrease allowance");
    } finally {
      inFlight.current.delete(key);
      setProcessing(prev => ({ ...prev, [key]: null }));
    }
  };

  const handleRevoke = async (entry: AllowanceEntry) => {
    const key = `${entry.asset}-${entry.spender}`;
    if (inFlight.current.has(key)) return;
    inFlight.current.add(key);
    setProcessing(prev => ({ ...prev, [key]: 'revoke' }));

    try {
      const params = {
        sourceAccount,
        asset: entry.asset,
        spender: entry.spender,
      };

      const { error: err } = await client.allowance.revokeAllowance(params);
      if (err) {
        setError(err);
        return;
      }

      await loadAllowances();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to revoke allowance");
    } finally {
      inFlight.current.delete(key);
      setProcessing(prev => ({ ...prev, [key]: null }));
    }
  };

  const handleApproveNew = async (params: { asset: string; spender: string; amount: string }) => {
    // Re-check here too so a bypassed form can never submit a self-approval.
    if (validateSpender(params.spender, address)) return false;
    try {
      const { error: err } = await client.allowance.approveAllowance({
        sourceAccount,
        asset: params.asset.trim(),
        spender: params.spender.trim(),
        amount: params.amount,
      });
      if (err) {
        setError(err);
        return false;
      }
      await loadAllowances();
      setShowNewForm(false);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to approve allowance");
      return false;
    }
  };

  const handleRetry = useCallback(() => {
    setError(null);
    void loadAllowances();
  }, [loadAllowances]);

  if (!isConnected || !address) {
    return (
      <div className={cn("space-y-4", className)}>
        <div className="rounded-xl border border-line bg-surface p-8 text-center">
          <p className="text-[14px] font-medium text-ink">Connect your wallet</p>
          <p className="text-[12px] text-ink-3 mt-1">Connect your wallet to manage allowances</p>
        </div>
      </div>
    );
  }

  const renderAllowanceCard = (entry: AllowanceEntry, index: number) => {
    const isExp = isExpired(entry.expirationDate, entry.expirationLedger, currentLedger);
    const isProcessingIncrease = processing[`${entry.asset}-${entry.spender}`] === 'increase';
    const isProcessingDecrease = processing[`${entry.asset}-${entry.spender}`] === 'decrease';
    const isProcessingRevoke = processing[`${entry.asset}-${entry.spender}`] === 'revoke';
    // Lock every action on this allowance while any of its txs is pending.
    const isBusy = processing[`${entry.asset}-${entry.spender}`] != null;
    const isExpanded = expanded === `${entry.asset}-${entry.spender}`;
    const tokenCode = formatAssetName(entry);

    return (
      <div
        key={`${entry.asset}-${entry.spender}`}
        className="rounded-xl border border-line bg-surface overflow-hidden transition-all duration-200 hover:border-line-2"
      >
        <div
          className="px-5 py-4 cursor-pointer"
          onClick={() => setExpanded(isExpanded ? null : `${entry.asset}-${entry.spender}`)}
        >
          <div className="flex items-center justify-between gap-4">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-lg font-semibold text-ink truncate">
                  {tokenCode}
                </span>
                {isExp && (
                  <Badge variant="error" className="text-[10px]">EXPIRED</Badge>
                )}
              </div>
              <div className="flex items-center gap-2 text-[12px] text-ink-3">
                <span className="font-mono truncate" title={entry.spender}>
                  {truncateAddress(entry.spender)}
                </span>
                {entry.spenderName && (
                  <span className="text-ink-4">({entry.spenderName})</span>
                )}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[14px] font-semibold text-ink">
                {formatCurrency(entry.amount, tokenCode)}
              </div>
              <div className="text-[11px] text-ink-4"> Allowance</div>
            </div>
            <HugeiconsIcon
              icon={ChevronDownIcon}
              size={16}
              color="currentColor"
              strokeWidth={1.5}
              className={cn(
                "text-ink-3 shrink-0 transition-transform",
                isExpanded ? "rotate-180" : ""
              )}
            />
          </div>
        </div>

        {isExpanded && (
          <div className="px-5 py-4 border-t border-line bg-surface-2 animate-in fade-in">
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-4">Token Code</span>
                  <div className="text-[13px] text-ink font-mono mt-0.5">
                    {tokenCode}
                  </div>
                </div>
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-4">Spender</span>
                  <div className="text-[13px] text-ink font-mono break-all mt-0.5">
                    {entry.spender}
                  </div>
                </div>
              </div>

              {typeof entry.expirationLedger === "number" && (
                <div className="flex items-center gap-2">
                  <HugeiconsIcon
                    icon={ClockIcon}
                    size={12}
                    className="text-ink-3"
                    strokeWidth={1.5}
                  />
                  <LedgerExpiry
                    expirationLedger={entry.expirationLedger}
                    currentLedger={currentLedger}
                  />
                </div>
              )}

              {entry.expirationDate && (
                <div className="flex items-center gap-2">
                  <HugeiconsIcon
                    icon={ClockIcon}
                    size={12}
                    className="text-ink-3"
                    strokeWidth={1.5}
                  />
                  <span className="text-[12px] text-ink-2">
                    Expires: {new Date(entry.expirationDate).toLocaleDateString()}
                  </span>
                </div>
              )}

              <div className="pt-2 border-t border-line">
                <div className="text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-4 mb-2">ACTIONS</div>
                <div className="flex flex-wrap gap-2">
                  <IncreaseButton entry={entry} onIncrease={handleIncrease} processing={isProcessingIncrease} disabled={isBusy} />
                  <DecreaseDialog entry={entry} onDecrease={handleDecrease} processing={isProcessingDecrease} disabled={isBusy} />
                  <RevokeButton entry={entry} onRevoke={handleRevoke} processing={isProcessingRevoke} disabled={isBusy} index={index} />
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className={cn("space-y-4", className)}>
      <div className="rounded-xl border border-line bg-surface overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-line">
          <div>
            <h3 className="text-[14px] font-semibold text-ink">Allowance Management</h3>
            <p className="text-[12px] text-ink-3 mt-0.5">
              Manage allowances granted to contracts
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowNewForm((v) => !v)}
              aria-expanded={showNewForm}
              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-surface-2 hover:bg-surface border border-line text-ink-2 transition-colors"
            >
              New allowance
            </button>
            <button
              onClick={() => void handleRetry()}
              disabled={loading}
              className="p-1.5 rounded-lg hover:bg-surface-2 text-ink-3 hover:text-ink-2 transition-colors disabled:opacity-40"
              title="Refresh"
              aria-label="Refresh allowances"
            >
              <HugeiconsIcon
                icon={Refresh01Icon}
                size={14}
                color="currentColor"
                strokeWidth={1.5}
                className={loading ? "animate-spin" : ""}
              />
            </button>
          </div>
        </div>

        {showNewForm && (
          <NewAllowanceForm
            activeAddress={address}
            onSubmit={handleApproveNew}
            onCancel={() => setShowNewForm(false)}
          />
        )}

        <div className="px-5 py-4" aria-live="polite" aria-atomic="true">
          {loading && allowances.length === 0 ? (
            <div className="flex flex-col gap-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="rounded-xl border border-line bg-surface p-4 animate-pulse">
                  <div className="flex items-center gap-4">
                    <div className="h-8 w-8 rounded-full bg-surface-2" />
                    <div className="flex-1 flex flex-col gap-2">
                      <div className="h-4 w-24 rounded bg-surface-2" />
                      <div className="h-3 w-32 rounded bg-surface-2" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-full bg-error-dim flex items-center justify-center shrink-0 mt-0.5">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10"/>
                  <line x1="12" y1="8" x2="12" y2="12"/>
                  <line x1="12" y1="16" x2="12.01" y2="16"/>
                </svg>
              </div>
              <div className="flex-1">
                <p className="text-[13px] font-semibold text-ink">Failed to load allowances</p>
                <p className="text-[12px] text-red mt-0.5">{error}</p>
                <button
                  onClick={() => void handleRetry()}
                  className="text-[12px] text-brand font-medium hover:text-brand-dim mt-2"
                >
                  Try again
                </button>
              </div>
            </div>
          ) : allowances.length === 0 ? (
            <p className="text-[13px] text-ink-3 text-center py-10">
              No allowances found
            </p>
          ) : (
            <div className="space-y-3">
              <div role="group" aria-label="Sort allowances" className="grid grid-cols-4 gap-2">
                {SORT_COLUMNS.map(({ key, label }) => {
                  const active = sort?.column === key;
                  const direction = sort?.ascending ? "ascending" : "descending";
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={active}
                      aria-label={active ? `${label}, ${direction}` : label}
                      className={cn(
                        "rounded-lg border border-line px-1 py-2 text-xs font-medium",
                        active ? "bg-brand-dim text-brand" : "bg-surface-2 text-ink-2",
                      )}
                      onClick={() => {
                        const referenceTime = Date.now();
                        setSort((previous) => ({
                          column: key,
                          ascending: previous?.column === key ? !previous.ascending : true,
                          referenceTime,
                        }));
                      }}
                    >
                      {label}{active && <span aria-hidden="true"> {sort?.ascending ? "↑" : "↓"}</span>}
                    </button>
                  );
                })}
              </div>
              {sortedAllowances.map(renderAllowanceCard)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function IncreaseButton({
  entry,
  onIncrease,
  processing,
  disabled = processing,
}: {
  entry: AllowanceEntry;
  onIncrease: (entry: AllowanceEntry) => void;
  processing: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onIncrease(entry);
      }}
      disabled={disabled}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-dim hover:bg-brand text-ink transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
      title="Increase allowance"
    >
      <HugeiconsIcon
        icon={ArrowDown01Icon}
        size={14}
        color="currentColor"
        strokeWidth={1.5}
        className="rotate-180"
      />
      <span className="text-[12px] font-medium">
        {processing ? 'Processing...' : 'Increase'}
      </span>
    </button>
  );
}

function DecreaseDialog({
  entry,
  onDecrease,
  processing,
  disabled = processing,
}: {
  entry: AllowanceEntry;
  onDecrease: (entry: AllowanceEntry, amount: string) => void;
  processing: boolean;
  disabled?: boolean;
}) {
  const [show, setShow] = useState(false);
  const [amount, setAmount] = useState('');

  const handleDecrease = () => {
    if (!amount || parseFloat(amount) <= 0) return;
    onDecrease(entry, amount);
    setShow(false);
    setAmount('');
  };

  return (
    <>
      <button
        onClick={(e) => {
          e.stopPropagation();
          setShow(true);
        }}
        disabled={disabled}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-2 border border-line hover:bg-surface transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        title="Decrease allowance"
      >
        <HugeiconsIcon
          icon={ArrowDown01Icon}
          size={14}
          color="currentColor"
          strokeWidth={1.5}
        />
        <span className="text-[12px] font-medium text-ink">Decrease</span>
      </button>

      {show && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShow(false);
              setAmount('');
            }
          }}
        >
          <div
            className="bg-surface rounded-xl border border-line p-5 w-full max-w-md"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-[16px] font-semibold text-ink mb-1">Decrease Allowance</h3>
            <p className="text-[13px] text-ink-3 mb-4">
              Current: {formatCurrency(entry.amount, formatAssetName(entry))}
            </p>
            <div className="space-y-3">
              <div>
                <label htmlFor="decrease-amount" className="text-[12px] font-medium text-ink-3 mb-1 block">
                  New Amount
                </label>
                <input
                  id="decrease-amount"
                  type="number"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0.00"
                  className="w-full h-10 rounded-lg border border-line bg-surface-2 px-3 text-[14px] text-ink outline-none focus:border-line-2 focus:ring-1 focus:ring-brand-dim"
                  min="0"
                  step="0.01"
                />
              </div>
              <div className="flex gap-2 mt-5">
                <button
                  onClick={() => {
                    setShow(false);
                    setAmount('');
                  }}
                  className="flex-1 px-4 py-2 rounded-lg border border-line bg-surface-2 text-[14px] font-medium text-ink hover:bg-surface transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleDecrease}
                  disabled={!amount || parseFloat(amount) <= 0 || parseFloat(amount) >= parseFloat(entry.amount)}
                  className="flex-1 px-4 py-2 rounded-lg bg-red hover:bg-red-dim text-white text-[14px] font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Decrease
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function RevokeButton({
  entry,
  onRevoke,
  processing,
  disabled = processing,
  index,
}: {
  entry: AllowanceEntry;
  onRevoke: (entry: AllowanceEntry) => void;
  processing: boolean;
  disabled?: boolean;
  index: number;
}) {
  const [confirming, setConfirming] = useState(false);
  const titleId = useId();

  const handleRevoke = () => {
    onRevoke(entry);
    setConfirming(false);
  };

  return (
    <>
      <button
        data-testid={`revoke-allowance-${index}`}
        onClick={(e) => {
          e.stopPropagation();
          setConfirming(true);
        }}
        disabled={disabled}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-error-dim hover:bg-red text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        title="Revoke allowance"
      >
        {processing ? (
          <span className="animate-spin inline-block w-4 h-4 border-2 border-white border-t-transparent rounded-full mr-1" />
        ) : (
          <HugeiconsIcon
            icon={Delete01Icon}
            size={14}
            color="currentColor"
            strokeWidth={1.5}
          />
        )}
        <span className="text-[12px] font-medium">
          {processing ? 'Processing...' : 'Revoke'}
        </span>
      </button>

      {confirming && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setConfirming(false);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="bg-surface rounded-xl border border-line p-5 w-full max-w-md"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id={titleId} className="text-[16px] font-semibold text-ink mb-2">Confirm Revoke</h3>
            <p className="text-[13px] text-ink-3 mb-4">
              Are you sure you want to revoke the allowance for <span className="font-medium text-ink">{formatAssetName(entry)}</span> to <span className="font-mono">{truncateAddress(entry.spender)}</span>?
              This action cannot be undone.
            </p>
            <div className="flex gap-2 mt-5">
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="flex-1 px-4 py-2 rounded-lg border border-line bg-surface-2 text-[14px] font-medium text-ink hover:bg-surface transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="confirm-revoke"
                onClick={handleRevoke}
                className="flex-1 px-4 py-2 rounded-lg bg-red hover:bg-red-dim text-white text-[14px] font-medium transition-colors"
              >
                Revoke
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function LedgerExpiry({
  expirationLedger,
  currentLedger,
}: {
  expirationLedger: number;
  currentLedger?: number;
}) {
  if (typeof currentLedger !== "number") {
    return (
      <span className="text-[12px] text-ink-2">
        Expires at ledger {expirationLedger}
      </span>
    );
  }
  const { date, relative } = estimateLedgerExpiry(expirationLedger, currentLedger);
  return (
    <span
      className="text-[12px] text-ink-2"
      title={`Estimated from ${LEDGER_CLOSE_SECONDS}-second ledger close times`}
      data-testid="ledger-expiry"
    >
      Expires at ledger {expirationLedger} · {relative}{" "}
      <span className="text-ink-4">({date.toLocaleString()})</span>
    </span>
  );
}

function NewAllowanceForm({
  activeAddress,
  onSubmit,
  onCancel,
}: {
  activeAddress: string | null;
  onSubmit: (params: { asset: string; spender: string; amount: string }) => Promise<boolean>;
  onCancel: () => void;
}) {
  const [asset, setAsset] = useState("");
  const [spender, setSpender] = useState("");
  const [amount, setAmount] = useState("");
  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const fieldId = useId();
  const spenderErrorId = `${fieldId}-spender-error`;

  const spenderError = validateSpender(spender, activeAddress);
  // Only surface "required" after the user has interacted; a self-approval is
  // flagged as soon as it's typed.
  const visibleSpenderError =
    spenderError && (touched || spender.trim() !== "") ? spenderError : null;
  const amountValid = amount !== "" && parseFloat(amount) > 0;
  const canSubmit = !spenderError && asset.trim() !== "" && amountValid && !submitting;

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setTouched(true);
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      const ok = await onSubmit({ asset, spender, amount });
      if (ok) {
        setAsset("");
        setSpender("");
        setAmount("");
        setTouched(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    "w-full h-9 rounded-lg border bg-surface-2 px-3 text-[13px] text-ink outline-none focus:ring-1";

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      aria-label="New allowance"
      className="px-5 py-4 border-b border-line bg-surface-2 space-y-3"
      noValidate
    >
      <div>
        <label htmlFor={`${fieldId}-asset`} className="text-[12px] font-medium text-ink-3 mb-1 block">
          Token
        </label>
        <input
          id={`${fieldId}-asset`}
          type="text"
          value={asset}
          onChange={(e) => setAsset(e.target.value)}
          placeholder="Token code or contract ID"
          className={cn(inputClass, "border-line focus:border-line-2 focus:ring-brand-dim")}
        />
      </div>
      <div>
        <label htmlFor={`${fieldId}-spender`} className="text-[12px] font-medium text-ink-3 mb-1 block">
          Spender address
        </label>
        <input
          id={`${fieldId}-spender`}
          type="text"
          value={spender}
          onChange={(e) => setSpender(e.target.value)}
          onBlur={() => setTouched(true)}
          placeholder="G... or C..."
          aria-invalid={visibleSpenderError ? true : undefined}
          aria-describedby={visibleSpenderError ? spenderErrorId : undefined}
          className={cn(
            inputClass,
            "font-mono",
            visibleSpenderError
              ? "border-red focus:border-red focus:ring-error-dim"
              : "border-line focus:border-line-2 focus:ring-brand-dim",
          )}
        />
        {visibleSpenderError && (
          <p id={spenderErrorId} role="alert" className="text-[11px] text-red mt-1">
            {visibleSpenderError}
          </p>
        )}
      </div>
      <div>
        <label htmlFor={`${fieldId}-amount`} className="text-[12px] font-medium text-ink-3 mb-1 block">
          Amount
        </label>
        <input
          id={`${fieldId}-amount`}
          type="number"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="Amount"
          min="0"
          step="0.01"
          className={cn(inputClass, "border-line focus:border-line-2 focus:ring-brand-dim")}
        />
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 rounded-lg border border-line bg-surface text-[13px] font-medium text-ink hover:bg-surface-2 transition-colors"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={!canSubmit}
          className="px-4 py-2 rounded-lg bg-brand hover:bg-brand-dim text-white text-[13px] font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {submitting ? "Approving..." : "Approve"}
        </button>
      </div>
    </form>
  );
}
