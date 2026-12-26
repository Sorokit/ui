import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Cancel01Icon,
  CheckmarkCircle01Icon,
  Copy01Icon,
  Download01Icon,
  FilterIcon,
  Setting06Icon,
  SortByDown01Icon,
  SortByUp01Icon,
  Tick01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { useSorokit } from "@/context/useSorokit";
import type { NetworkInfo, Transaction } from "@/lib/client";
import { cn, truncateAddress } from "@/lib/utils";

const PAGE_SIZE = 20;
const MEMO_TRUNCATE_LENGTH = 20;

/* ------------------------------------------------------------------ */
/*  Types                                                             */
/* ------------------------------------------------------------------ */

import { type PaymentDraft, paymentDraft } from "@/lib/payment-draft";

export type SortField =
  | "createdAt"
  | "ledger"
  | "feePaid"
  | "operationCount"
  | "amount";
export type SortDirection = "asc" | "desc";

export type TransactionColumnKey =
  | "hash"
  | "ledger"
  | "date"
  | "amount"
  | "fee"
  | "ops"
  | "memo"
  | "status";

export type ColumnVisibility = Record<TransactionColumnKey, boolean>;

export const COLUMN_VISIBILITY_STORAGE_KEY =
  "sorokit-transaction-history-columns";

export const DEFAULT_COLUMN_VISIBILITY: ColumnVisibility = {
  hash: true,
  ledger: true,
  date: true,
  amount: true,
  fee: true,
  ops: true,
  memo: true,
  status: true,
};

const COLUMN_DEFINITIONS: ReadonlyArray<{
  key: TransactionColumnKey;
  label: string;
}> = [
  { key: "hash", label: "Hash" },
  { key: "ledger", label: "Ledger" },
  { key: "date", label: "Date" },
  { key: "amount", label: "Amount" },
  { key: "fee", label: "Fee" },
  { key: "ops", label: "Ops" },
  { key: "memo", label: "Memo" },
  { key: "status", label: "Status" },
];

export interface TransactionFilters {
  status: "all" | "success" | "failed";
  dateFrom: string;
  dateTo: string;
  amountFrom: string;
  amountTo: string;
}

export interface TransactionHistoryTableProps {
  className?: string;
  pageSize?: number;
  /** Optional callback for CSV export. If provided, called instead of DOM download. */
  onExport?: (csv: string) => void;
  /** Optional localStorage key for persisting column visibility preferences. */
  storageKey?: string;
  /** Optional initial column visibility overrides when no saved preference exists. */
  defaultVisibleColumns?: Partial<ColumnVisibility>;
  /** Optional callback to repeat a payment from a history row. */
  onSendAgain?: (draft: PaymentDraft) => void;
}

/**
 * Loads saved column visibility preferences from localStorage.
 * Falls back to defaults when storage is unavailable, empty, invalid, or has all columns hidden.
 */
export function loadColumnVisibility(
  storageKey: string = COLUMN_VISIBILITY_STORAGE_KEY,
  defaults?: Partial<ColumnVisibility>,
): ColumnVisibility {
  const base: ColumnVisibility = {
    ...DEFAULT_COLUMN_VISIBILITY,
    ...defaults,
  };
  if (typeof window === "undefined") return base;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return base;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return base;
    }
    const record = parsed as Record<string, unknown>;
    const merged: ColumnVisibility = { ...base };
    for (const { key } of COLUMN_DEFINITIONS) {
      if (typeof record[key] === "boolean") {
        merged[key] = record[key];
      }
    }
    // Guard against corrupted preferences hiding every column
    const hasAnyVisible = COLUMN_DEFINITIONS.some(({ key }) => merged[key]);
    return hasAnyVisible ? merged : base;
  } catch {
    return base;
  }
}

/**
 * Persists column visibility preferences to localStorage.
 */
export function saveColumnVisibility(
  visibility: ColumnVisibility,
  storageKey: string = COLUMN_VISIBILITY_STORAGE_KEY,
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(visibility));
  } catch {
    // Ignore storage quota or private-browsing errors
  }
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                           */
/* ------------------------------------------------------------------ */

function formatDate(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  return {
    date: d.toLocaleDateString([], {
      month: "short",
      day: "numeric",
      year: "numeric",
    }),
    time: d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
  };
}

function truncateMemo(memo: string): string {
  return memo.length > MEMO_TRUNCATE_LENGTH
    ? `${memo.slice(0, MEMO_TRUNCATE_LENGTH)}…`
    : memo;
}

function matchesFilters(tx: Transaction, filters: TransactionFilters): boolean {
  if (filters.status !== "all") {
    if (filters.status === "success" && !tx.successful) return false;
    if (filters.status === "failed" && tx.successful) return false;
  }
  if (filters.dateFrom && new Date(tx.createdAt) < new Date(filters.dateFrom))
    return false;
  if (
    filters.dateTo &&
    new Date(tx.createdAt) > new Date(filters.dateTo + "T23:59:59")
  )
    return false;
  const feeNum = Number(tx.feePaid);
  if (filters.amountFrom && feeNum < Number(filters.amountFrom)) return false;
  if (filters.amountTo && feeNum > Number(filters.amountTo)) return false;
  return true;
}

/**
 * Decimal places for known Stellar assets. XLM has 7; common stablecoins
 * such as USDC use 6. Other assets default to the Stellar maximum of 7.
 */
const ASSET_DECIMALS: Record<string, number> = {
  XLM: 7,
  USDC: 6,
  USDT: 6,
  EURC: 6,
};

export function getAssetDecimals(asset?: string): number {
  if (!asset) return 7;
  const code = asset.split(":")[0].toUpperCase();
  return ASSET_DECIMALS[code] ?? 7;
}

/**
 * Parses a decimal amount string to a number, rounded to the asset's
 * decimal places so mixed-asset rows compare numerically, not as text.
 */
export function parseAmountForSort(
  amount: string | undefined,
  asset?: string,
): number {
  if (!amount) return 0;
  const value = Number(amount);
  if (!Number.isFinite(value)) return 0;
  return Number(value.toFixed(getAssetDecimals(asset)));
}

function compareValues(
  a: Transaction,
  b: Transaction,
  field: SortField,
  dir: SortDirection,
): number {
  if (field === "createdAt") {
    return dir === "asc"
      ? a.createdAt.localeCompare(b.createdAt)
      : b.createdAt.localeCompare(a.createdAt);
  }
  if (field === "amount") {
    const aNum = parseAmountForSort(a.amount, a.asset);
    const bNum = parseAmountForSort(b.amount, b.asset);
    return dir === "asc" ? aNum - bNum : bNum - aNum;
  }
  // `feePaid` is a numeric string: compared as text, "1000" sorts below "200".
  const aNum = Number(a[field]);
  const bNum = Number(b[field]);
  return dir === "asc" ? aNum - bNum : bNum - aNum;
}

/**
 * Maps a Stellar network to its Stellar Expert explorer URL segment.
 * Returns `null` for networks Stellar Expert does not index (futurenet,
 * localnet), in which case the hash stays as plain text.
 */
function explorerTxUrl(
  network: NetworkInfo | null,
  hash: string,
): string | null {
  if (!network) return null;
  const segment =
    network.name === "mainnet"
      ? "public"
      : network.name === "testnet"
        ? "testnet"
        : null;
  if (!segment) return null;
  return `https://stellar.expert/explorer/${segment}/tx/${hash}`;
}

/* ------------------------------------------------------------------ */
/*  CSV Export (RFC 4180)                                              */
/* ------------------------------------------------------------------ */

function escapeCsv(value: string): string {
  if (value.includes(",") || value.includes('"') || value.includes("\n")) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function generateCsvString(rows: Transaction[]): string {
  const headers = [
    "Hash",
    "Ledger",
    "Date",
    "Time",
    "Status",
    "Fee (stroops)",
    "Operations",
    "Memo",
  ];
  const lines: string[] = [headers.join(",")];

  for (const tx of rows) {
    const { date, time } = formatDate(tx.createdAt);
    lines.push(
      [
        escapeCsv(tx.hash),
        tx.ledger,
        escapeCsv(date),
        escapeCsv(time),
        tx.successful ? "Success" : "Failed",
        tx.feePaid,
        tx.operationCount,
        escapeCsv(tx.memo ?? ""),
      ].join(","),
    );
  }

  return lines.join("\n");
}

function downloadCsv(rows: Transaction[], onExport?: (csv: string) => void): void {
  const csv = generateCsvString(rows);

  // If onExport callback is provided, use it (for testing)
  if (onExport) {
    onExport(csv);
    return;
  }

  // Default DOM-based download
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `transactions-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/* ------------------------------------------------------------------ */
/*  Status Icon                                                        */
/* ------------------------------------------------------------------ */

function StatusIcon({ successful }: { successful: boolean }) {
  return (
    <div
      className={cn(
        "w-7 h-7 rounded-full flex items-center justify-center shrink-0",
        successful ? "bg-success-dim" : "bg-error-dim",
      )}
    >
      <HugeiconsIcon
        icon={successful ? CheckmarkCircle01Icon : Cancel01Icon}
        size={12}
        color="currentColor"
        strokeWidth={1.5}
        className={successful ? "text-green" : "text-red"}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  FilterBar                                                          */
/* ------------------------------------------------------------------ */

interface FilterBarProps {
  filters: TransactionFilters;
  onChange: (filters: TransactionFilters) => void;
  show: boolean;
  onToggle: () => void;
}

function FilterBar({ filters, onChange, show, onToggle }: FilterBarProps) {
  return (
    <div className="border-b border-line">
      <button
        type="button"
        onClick={onToggle}
        className="flex items-center gap-1.5 text-[11px] font-medium text-ink-3 hover:text-ink transition-colors px-5 py-2 w-full"
      >
        <HugeiconsIcon
          icon={FilterIcon}
          size={12}
          color="currentColor"
          strokeWidth={1.5}
        />
        {show ? "Hide filters" : "Show filters"}
      </button>
      {show && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 px-5 pb-4">
          <select
            value={filters.status}
            onChange={(e) =>
              onChange({
                ...filters,
                status: e.target.value as TransactionFilters["status"],
              })
            }
            className="bg-surface border border-line rounded-lg px-2.5 py-1.5 text-[12px] text-ink outline-none focus:border-ink-3 transition-colors"
            aria-label="Filter by status"
          >
            <option value="all">All statuses</option>
            <option value="success">Success</option>
            <option value="failed">Failed</option>
          </select>
          <Input
            type="date"
            label=""
            value={filters.dateFrom}
            onChange={(e) => onChange({ ...filters, dateFrom: e.target.value })}
            placeholder="From date"
            className="text-[12px]"
          />
          <Input
            type="date"
            label=""
            value={filters.dateTo}
            onChange={(e) => onChange({ ...filters, dateTo: e.target.value })}
            placeholder="To date"
            className="text-[12px]"
          />
          <Input
            type="number"
            label=""
            value={filters.amountFrom}
            onChange={(e) =>
              onChange({ ...filters, amountFrom: e.target.value })
            }
            placeholder="Min fee"
            className="text-[12px]"
          />
          <Input
            type="number"
            label=""
            value={filters.amountTo}
            onChange={(e) => onChange({ ...filters, amountTo: e.target.value })}
            placeholder="Max fee"
            className="text-[12px]"
          />
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Copy Hash Button                                                   */
/* ------------------------------------------------------------------ */

const COPY_HASH_RESET_MS = 2000;

function CopyHashButton({ hash }: { hash: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(hash);
      setCopied(true);
      setTimeout(() => setCopied(false), COPY_HASH_RESET_MS);
    } catch {
      // Clipboard access can fail (e.g. non-secure context or denied
      // permission); silently no-op rather than throw in the UI.
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label="Copy transaction hash"
      className={cn(
        "shrink-0 p-1 rounded-md transition-colors",
        copied
          ? "text-green bg-success-dim"
          : "text-ink-3 hover:text-ink-2 hover:bg-surface-2",
      )}
    >
      <HugeiconsIcon
        icon={copied ? Tick01Icon : Copy01Icon}
        size={10}
        color="currentColor"
        strokeWidth={2}
      />
    </button>
  );
}

/* ------------------------------------------------------------------ */
/*  Sortable Header                                                    */
/* ------------------------------------------------------------------ */

interface SortHeaderProps {
  label: string;
  field: SortField;
  currentField: SortField;
  direction: SortDirection;
  onChange: (field: SortField) => void;
  className?: string;
}

function SortHeader({
  label,
  field,
  currentField,
  direction,
  onChange,
  className,
}: SortHeaderProps) {
  const isActive = currentField === field;
  return (
    <th
      className={cn(
        "text-[11px] font-semibold text-ink-3 uppercase tracking-wider px-4 py-3 text-left cursor-pointer select-none hover:text-ink transition-colors",
        className,
      )}
      onClick={() => onChange(field)}
      aria-sort={
        isActive ? (direction === "asc" ? "ascending" : "descending") : "none"
      }
    >
      <div className="flex items-center gap-1">
        {label}
        <HugeiconsIcon
          icon={isActive ? SortByUp01Icon : SortByDown01Icon}
          size={10}
          color="currentColor"
          strokeWidth={1.5}
          className={cn(
            "transition-transform",
            isActive && direction === "desc" && "rotate-180",
          )}
        />
      </div>
    </th>
  );
}

/* ------------------------------------------------------------------ */
/*  Column Settings Menu                                               */
/* ------------------------------------------------------------------ */

interface ColumnSettingsMenuProps {
  visibleColumns: ColumnVisibility;
  onToggle: (column: TransactionColumnKey) => void;
  onReset: () => void;
}

function ColumnSettingsMenu({
  visibleColumns,
  onToggle,
  onReset,
}: ColumnSettingsMenuProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !rootRef.current?.contains(event.target)
      ) {
        setOpen(false);
      }
    };

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  const visibleCount = COLUMN_DEFINITIONS.filter(
    ({ key }) => visibleColumns[key],
  ).length;
  const allVisible = visibleCount === COLUMN_DEFINITIONS.length;

  return (
    <div ref={rootRef} className="relative">
      <IconButton
        variant="secondary"
        size="sm"
        aria-label="Customize columns"
        aria-expanded={open}
        aria-controls={panelId}
        aria-haspopup="dialog"
        onClick={() => setOpen((current) => !current)}
        icon={
          <HugeiconsIcon
            icon={Setting06Icon}
            size={14}
            color="currentColor"
            strokeWidth={1.5}
          />
        }
      />
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Customize columns"
          className="absolute right-0 top-full z-50 mt-2 w-48 rounded-lg border border-line bg-surface p-3 shadow-lg"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-3">
              Columns
            </span>
            {!allVisible && (
              <button
                type="button"
                onClick={onReset}
                className="text-[11px] font-medium text-brand hover:underline"
              >
                Reset
              </button>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            {COLUMN_DEFINITIONS.map(({ key, label }) => {
              const checked = visibleColumns[key];
              const isLastVisible = checked && visibleCount <= 1;
              return (
                <label
                  key={key}
                  className={cn(
                    "flex items-center gap-2 text-[12px] text-ink select-none py-0.5",
                    isLastVisible
                      ? "opacity-60 cursor-not-allowed"
                      : "cursor-pointer",
                  )}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={isLastVisible}
                    onChange={() => onToggle(key)}
                    className="h-3.5 w-3.5 rounded border-line accent-brand"
                  />
                  <span>{label}</span>
                </label>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Transaction History Table                                          */
/* ------------------------------------------------------------------ */

export function TransactionHistoryTable({
  className,
  pageSize = PAGE_SIZE,
  onExport,
  storageKey = COLUMN_VISIBILITY_STORAGE_KEY,
  defaultVisibleColumns,
  onSendAgain,
}: TransactionHistoryTableProps) {
  const { address, isConnected, network, client } = useSorokit();
  const [allTxs, setAllTxs] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [sortField, setSortField] = useState<SortField>("createdAt");
  const [sortDir, setSortDir] = useState<SortDirection>("desc");
  const [filters, setFilters] = useState<TransactionFilters>({
    status: "all",
    dateFrom: "",
    dateTo: "",
    amountFrom: "",
    amountTo: "",
  });
  const [showFilters, setShowFilters] = useState(false);
  const [visibleColumns, setVisibleColumns] = useState<ColumnVisibility>(() =>
    loadColumnVisibility(storageKey, defaultVisibleColumns),
  );

  const handleToggleColumn = useCallback(
    (column: TransactionColumnKey) => {
      setVisibleColumns((prev) => {
        const nextChecked = !prev[column];
        if (!nextChecked) {
          const remaining = COLUMN_DEFINITIONS.filter(
            ({ key }) => key !== column && prev[key],
          ).length;
          if (remaining === 0) return prev;
        }
        const next: ColumnVisibility = { ...prev, [column]: nextChecked };
        saveColumnVisibility(next, storageKey);
        return next;
      });
    },
    [storageKey],
  );

  const handleResetColumns = useCallback(() => {
    const reset: ColumnVisibility = { ...DEFAULT_COLUMN_VISIBILITY };
    setVisibleColumns(reset);
    saveColumnVisibility(reset, storageKey);
  }, [storageKey]);

  // Fetch all transactions
  useEffect(() => {
    if (!address || !client) return;
    let active = true;
    const timerId = window.setTimeout(() => {
      setLoading(true);
      client
        .transaction.getHistory(address, 1, 1000)
        .then(({ data, error: err }) => {
          if (!active) return;
          if (err) {
            setError(err);
            return;
          }
          setAllTxs(data ?? []);
          setError(null);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timerId);
    };
  }, [address, client]);

  useEffect(() => {
    queueMicrotask(() => {
      setPage((prev) => (prev !== 1 ? 1 : prev));
    });
  }, [filters]);

  // Toggle sort
  const handleSort = useCallback(
    (field: SortField) => {
      if (field === sortField) {
        setSortDir((d) => (d === "asc" ? "desc" : "asc"));
      } else {
        setSortField(field);
        setSortDir("desc");
      }
    },
    [sortField],
  );

  // Filter + sort + paginate
  const filtered = useMemo(
    () => allTxs.filter((tx) => matchesFilters(tx, filters)),
    [allTxs, filters],
  );
  const sorted = useMemo(
    () => [...filtered].sort((a, b) => compareValues(a, b, sortField, sortDir)),
    [filtered, sortField, sortDir],
  );
  const totalFiltered = sorted.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  const paged = sorted.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div
      className={cn(
        "rounded-xl border border-line bg-surface",
        className,
      )}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-line">
        <div>
          <h3 className="text-[14px] font-semibold text-ink">
            Transaction History
          </h3>
          <p className="text-[12px] text-ink-3 mt-0.5">
            {totalFiltered > 0
              ? `${totalFiltered} transaction${totalFiltered !== 1 ? "s" : ""}`
              : "Past transactions"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {loading && (
            <span className="w-4 h-4 border border-ink-3 border-t-transparent rounded-full animate-spin" />
          )}
          <ColumnSettingsMenu
            visibleColumns={visibleColumns}
            onToggle={handleToggleColumn}
            onReset={handleResetColumns}
          />
          {allTxs.length > 0 && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => downloadCsv(allTxs, onExport)}
            >
              <HugeiconsIcon
                icon={Download01Icon}
                size={12}
                color="currentColor"
                strokeWidth={1.5}
              />
              <span className="hidden sm:inline">CSV</span>
            </Button>
          )}
        </div>
      </div>

      {/* Filters */}
      <FilterBar
        filters={filters}
        onChange={setFilters}
        show={showFilters}
        onToggle={() => setShowFilters((s) => !s)}
      />

      {/* States */}
      {!isConnected ? (
        <div className="text-[13px] text-ink-3 text-center py-10">
          Connect your wallet to view history
        </div>
      ) : error ? (
        <div className="text-[13px] text-red text-center py-10">{error}</div>
      ) : loading && allTxs.length === 0 ? (
        <div className="px-5 py-4 flex flex-col gap-3">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="flex items-center gap-3 animate-pulse">
              <div className="w-8 h-8 rounded-full bg-surface-2 shrink-0" />
              <div className="flex-1 flex flex-col gap-1.5">
                <div className="h-3 w-32 rounded bg-surface-2" />
                <div className="h-2.5 w-20 rounded bg-surface-2" />
              </div>
              <div className="h-5 w-14 rounded-full bg-surface-2" />
            </div>
          ))}
        </div>
      ) : allTxs.length === 0 ? (
        <div className="text-[13px] text-ink-3 text-center py-10">
          No transactions found
        </div>
      ) : paged.length === 0 ? (
        <div className="text-[13px] text-ink-3 text-center py-10">
          No transactions match the current filters
        </div>
      ) : (
        <>
          {/* Desktop table with overflow container and scroll shadow indicators */}
          <div className="relative">
            <div
              className="overflow-x-auto scrollbar-thin"
              data-testid="table-overflow-wrapper"
            >
              <table className="w-full min-w-[600px]">
                <thead>
                  <tr className="border-b border-line">
                    <th className="text-[11px] font-semibold text-ink-3 uppercase tracking-wider px-4 py-3 text-left w-10" />
                    {visibleColumns.hash && (
                      <SortHeader
                        label="Hash"
                        field="createdAt"
                        currentField={sortField}
                        direction={sortDir}
                        onChange={handleSort}
                      />
                    )}
                    {visibleColumns.ledger && (
                      <SortHeader
                        label="Ledger"
                        field="ledger"
                        currentField={sortField}
                        direction={sortDir}
                        onChange={handleSort}
                        className="w-20 text-right"
                      />
                    )}
                    {visibleColumns.date && (
                      <SortHeader
                        label="Date"
                        field="createdAt"
                        currentField={sortField}
                        direction={sortDir}
                        onChange={handleSort}
                        className="w-36"
                      />
                    )}
                    {visibleColumns.amount && (
                      <SortHeader
                        label="Amount"
                        field="amount"
                        currentField={sortField}
                        direction={sortDir}
                        onChange={handleSort}
                        className="w-32 text-right"
                      />
                    )}
                    {visibleColumns.fee && (
                      <SortHeader
                        label="Fee"
                        field="feePaid"
                        currentField={sortField}
                        direction={sortDir}
                        onChange={handleSort}
                        className="w-28 text-right"
                      />
                    )}
                    {visibleColumns.ops && (
                      <SortHeader
                        label="Ops"
                        field="operationCount"
                        currentField={sortField}
                        direction={sortDir}
                        onChange={handleSort}
                        className="w-16 text-center"
                      />
                    )}
                    {visibleColumns.memo && (
                      <th className="text-[11px] font-semibold text-ink-3 uppercase tracking-wider px-4 py-3 text-left w-36">
                        Memo
                      </th>
                    )}
                    {visibleColumns.status && (
                      <th className="text-[11px] font-semibold text-ink-3 uppercase tracking-wider px-4 py-3 text-left w-24">
                        Status
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {paged.map((tx) => {
                    const { date, time } = formatDate(tx.createdAt);
                    const draft = onSendAgain && paymentDraft(tx, address);
                    return (
                      <tr
                        key={tx.hash}
                        data-failed-row={!tx.successful ? "true" : undefined}
                        className={cn(
                          "border-b border-line last:border-0 hover:bg-surface-2/50 transition-colors",
                          !tx.successful && "bg-error/5 dark:bg-error/10",
                        )}
                      >
                        <td className="px-4 py-3">
                          <StatusIcon successful={tx.successful} />
                        </td>
                        {visibleColumns.hash && (
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-1">
                              {(() => {
                                const url = explorerTxUrl(network, tx.hash);
                                return url ? (
                                  <a
                                    data-txhash
                                    href={url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-[13px] text-ink font-mono hover:underline hover:text-brand inline-flex items-center gap-1"
                                  >
                                    {truncateAddress(tx.hash, 8, 6)}
                                    <span
                                      aria-hidden="true"
                                      className="opacity-60"
                                    >
                                      ↗
                                    </span>
                                  </a>
                                ) : (
                                  <span
                                    data-txhash
                                    className="text-[13px] text-ink font-mono"
                                  >
                                    {truncateAddress(tx.hash, 8, 6)}
                                  </span>
                                );
                              })()}
                              <CopyHashButton hash={tx.hash} />
                            </div>
                          </td>
                        )}
                        {visibleColumns.ledger && (
                          <td className="px-4 py-3 text-[13px] text-ink text-right font-mono">
                            {tx.ledger}
                          </td>
                        )}
                        {visibleColumns.date && (
                          <td className="px-4 py-3">
                            <span className="text-[13px] text-ink">{date}</span>
                            <span className="block text-[10px] text-ink-3">
                              {time}
                            </span>
                          </td>
                        )}
                        {visibleColumns.amount && (
                          <td className="px-4 py-3 text-[13px] text-ink text-right font-mono">
                            {tx.amount ? (
                              <span>
                                {tx.amount}
                                {tx.asset ? ` ${tx.asset}` : ""}
                              </span>
                            ) : (
                              <span aria-hidden="true">—</span>
                            )}
                          </td>
                        )}
                        {visibleColumns.fee && (
                          <td className="px-4 py-3 text-[13px] text-ink text-right font-mono">
                            {tx.feePaid}
                          </td>
                        )}
                        {visibleColumns.ops && (
                          <td className="px-4 py-3 text-[13px] text-ink text-center">
                            {tx.operationCount}
                          </td>
                        )}
                        {visibleColumns.memo && (
                          <td className="px-4 py-3 text-[12px] text-ink-3">
                            {tx.memo ? (
                              <span title={tx.memo}>
                                {truncateMemo(tx.memo)}
                              </span>
                            ) : (
                              <span aria-hidden="true">—</span>
                            )}
                          </td>
                        )}
                        {visibleColumns.status && (
                          <td className="px-4 py-3">
                            <Badge
                              variant={tx.successful ? "success" : "error"}
                              live
                            >
                              {tx.successful ? "Success" : "Failed"}
                            </Badge>
                            {draft && (
                              <button
                                type="button"
                                className="ml-2 text-xs text-brand"
                                onClick={() => onSendAgain?.(draft)}
                              >
                                Send Again
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile scroll indicator gradients */}
            <div
              data-testid="scroll-indicator-right"
              className="pointer-events-none absolute right-0 top-0 bottom-0 w-6 bg-gradient-to-l from-surface to-transparent opacity-75 md:hidden"
            />
            <div
              data-testid="scroll-indicator-left"
              className="pointer-events-none absolute left-0 top-0 bottom-0 w-6 bg-gradient-to-r from-surface to-transparent opacity-75 md:hidden"
            />
          </div>

          {/* Mobile card list */}
          <div className="md:hidden divide-y divide-line">
            {paged.map((tx) => {
              const { date, time } = formatDate(tx.createdAt);
              return (
                <div
                  key={tx.hash}
                  data-failed-row={!tx.successful ? "true" : undefined}
                  className={cn(
                    "flex items-center gap-3 px-4 py-3",
                    !tx.successful && "bg-error/5 dark:bg-error/10",
                  )}
                >
                  <StatusIcon successful={tx.successful} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      {visibleColumns.hash && (
                        <>
                          {(() => {
                            const url = explorerTxUrl(network, tx.hash);
                            return url ? (
                              <a
                                data-txhash
                                href={url}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[13px] text-ink font-mono truncate hover:underline hover:text-brand"
                              >
                                {truncateAddress(tx.hash, 8, 6)}
                              </a>
                            ) : (
                              <span
                                data-txhash
                                className="text-[13px] text-ink font-mono truncate"
                              >
                                {truncateAddress(tx.hash, 8, 6)}
                              </span>
                            );
                          })()}
                          <CopyHashButton hash={tx.hash} />
                        </>
                      )}
                      {visibleColumns.status && (
                        <Badge
                          variant={tx.successful ? "success" : "error"}
                          live
                          className="shrink-0"
                        >
                          {tx.successful ? "Success" : "Failed"}
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center flex-wrap gap-2 mt-0.5 text-[11px] text-ink-3">
                      {visibleColumns.ledger && <span>Ledger {tx.ledger}</span>}
                      {visibleColumns.date && (
                        <span>
                          {date} {time}
                        </span>
                      )}
                      {visibleColumns.amount && tx.amount && (
                        <span>
                          {tx.amount}
                          {tx.asset ? ` ${tx.asset}` : ""}
                        </span>
                      )}
                      {visibleColumns.fee && <span>{tx.feePaid} stroops</span>}
                      {visibleColumns.ops && <span>{tx.operationCount} ops</span>}
                    </div>
                    {visibleColumns.memo && tx.memo && (
                      <div
                        className="mt-0.5 text-[10px] text-ink-3 truncate"
                        title={tx.memo}
                      >
                        {truncateMemo(tx.memo)}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between px-5 py-3 border-t border-line">
              <span className="text-[11px] text-ink-3">
                Page {page} of {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  className="min-h-[44px] sm:min-h-0"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  <HugeiconsIcon
                    icon={ArrowLeft01Icon}
                    size={12}
                    color="currentColor"
                    strokeWidth={2}
                  />
                  Prev
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  className="min-h-[44px] sm:min-h-0"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                  <HugeiconsIcon
                    icon={ArrowRight01Icon}
                    size={12}
                    color="currentColor"
                    strokeWidth={2}
                  />
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
