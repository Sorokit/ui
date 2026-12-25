import {
  AlertCircleIcon,
  CheckmarkCircle01Icon,
  Copy01Icon,
  Search01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useSorokit } from "@/context/useSorokit";
import { type NetworkInfo, type TxStatus } from "@/lib/client";
import { cn } from "@/lib/utils";

type TrackerStatus =
  | "pending"
  | "confirmed"
  | "failed"
  | "network_error"
  | "timeout_expired";

interface TrackedTransaction {
  hash: string;
  status: TrackerStatus;
  submittedAt: string;
  confirmedAt: string | null;
  error: string | null;
  lastCheckedAt: string | null;
  networkError: string | null;
  /** Consecutive 429/503 responses seen for this entry, driving backoff. */
  rateLimitStrikes: number;
}

interface TransactionStatusTrackerProps {
  hash?: string;
  amount?: string;
  hashes?: string[];
  pollIntervalMs?: number;
  className?: string;
}

/** Base delay multiplier for exponential backoff, in milliseconds. */
const BACKOFF_BASE_MS = 1000;
/** Ceiling on the backoff delay so a long-running rate limit doesn't stall polling for minutes. */
const BACKOFF_MAX_MS = 30_000;

/**
 * Detects a rate-limit (429) or transient server unavailability (503)
 * response from the client's plain-string error message. The client
 * contract (SorokitClient) surfaces errors as strings rather than
 * structured HTTP responses, so this follows the same substring-matching
 * convention as `friendlyError()` in lib/utils.ts.
 */
export function isRateLimitError(error: string | null | undefined): boolean {
  if (!error) return false;
  const normalized = error.toLowerCase();
  return (
    normalized.includes("429") ||
    normalized.includes("too many requests") ||
    normalized.includes("rate limit") ||
    normalized.includes("503") ||
    normalized.includes("service unavailable")
  );
}

/**
 * Detects a "timeout ledger expired" response - a transaction whose
 * envelope's max ledger sequence passed before it was included in a
 * ledger, distinct from an outright rejection.
 */
export function isTimeoutExpiredError(
  error: string | null | undefined,
): boolean {
  if (!error) return false;
  const normalized = error.toLowerCase();
  return (
    normalized.includes("timeout") ||
    normalized.includes("tx_too_late") ||
    normalized.includes("timebounds") ||
    (normalized.includes("ledger") && normalized.includes("expir"))
  );
}

/**
 * Exponential backoff with full jitter: delay doubles with each consecutive
 * rate-limit strike, capped at BACKOFF_MAX_MS, then a random amount up to
 * that ceiling is chosen so many concurrently polling clients don't retry
 * in lockstep and re-trigger the same rate limit together.
 */
export function computeBackoffDelayMs(
  strikes: number,
  baseMs = BACKOFF_BASE_MS,
): number {
  if (strikes <= 0) return 0;
  const ceiling = Math.min(BACKOFF_MAX_MS, baseMs * 2 ** (strikes - 1));
  return Math.floor(Math.random() * ceiling);
}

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

function formatTimestamp(value: string | null): string {
  if (!value) return "—";
  return new Date(value).toLocaleString("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function printReceipt(entry: TrackedTransaction, amount?: string): boolean {
  const receipt = window.open("", "_blank");
  if (!receipt) return false;
  receipt.opener = null;
  const doc = receipt.document;
  doc.title = "Transaction receipt";
  const style = doc.createElement("style");
  style.textContent = "body{font:14pt system-ui;margin:2rem;color:#111} dd{overflow-wrap:anywhere;margin:0 0 1em} dt{font-weight:bold}";
  doc.head.append(style);
  const title = doc.createElement("h1");
  title.textContent = "Transaction receipt";
  const details = doc.createElement("dl");
  const rows = [
    ["Transaction hash", entry.hash],
    ["Status", "Confirmed"],
    ["Confirmed at", formatTimestamp(entry.confirmedAt)],
    ...(amount ? [["Amount", amount]] : []),
  ];
  for (const [label, value] of rows) {
    const term = doc.createElement("dt");
    const description = doc.createElement("dd");
    term.textContent = label;
    description.textContent = value;
    details.append(term, description);
  }
  doc.body.replaceChildren(title, details);
  receipt.print();
  return true;
}

function getStatusLabel(status: TrackerStatus): string {
  switch (status) {
    case "confirmed":
      return "Confirmed";
    case "failed":
      return "Failed";
    case "timeout_expired":
      return "Expired";
    case "network_error":
      return "Pending";
    default:
      return "Pending";
  }
}

function getStatusTone(status: TrackerStatus): "success" | "error" | "warning" {
  switch (status) {
    case "confirmed":
      return "success";
    case "failed":
      return "error";
    case "timeout_expired":
      return "error";
    case "network_error":
      return "warning";
    default:
      return "warning";
  }
}

/**
 * Returns an estimated completion time based on tracker status and network.
 */
export function getEstimatedTime(
  status: TrackerStatus,
  network?: NetworkInfo | null,
): string {
  if (status === "confirmed") {
    return "Completed";
  }
  if (status === "failed") {
    return "Failed";
  }
  if (status === "timeout_expired") {
    return "Expired";
  }
  if (status === "network_error") {
    return "Delayed (retrying...)";
  }

  const networkName = network?.name?.toLowerCase();
  switch (networkName) {
    case "localnet":
    case "standalone":
      return "~5 seconds";
    case "testnet":
      return "~20 seconds";
    case "futurenet":
      return "~30 seconds";
    case "mainnet":
    default:
      return "~45 seconds";
  }
}

function isTerminalStatus(status: TrackerStatus): boolean {
  return (
    status === "confirmed" ||
    status === "failed" ||
    status === "timeout_expired"
  );
}

function createTrackedTransaction(hash: string): TrackedTransaction {
  return {
    hash,
    status: "pending",
    submittedAt: new Date().toISOString(),
    confirmedAt: null,
    rateLimitStrikes: 0,
    error: null,
    lastCheckedAt: null,
    networkError: null,
  };
}

export function TransactionStatusTracker({
  hash,
  hashes = [],
  amount,
  pollIntervalMs = 2000,
  className,
}: TransactionStatusTrackerProps) {
  const { network, client, registerWatcher } = useSorokit();
  const initialHashes = useMemo(() => {
    const combined = [hash, ...hashes].filter(Boolean) as string[];
    return [...new Set(combined)];
  }, [hash, hashes]);
  const [tracked, setTracked] = useState<TrackedTransaction[]>(() =>
    initialHashes.map(createTrackedTransaction),
  );
  const trackedRef = useRef(tracked);
  const txIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [inputValue, setInputValue] = useState("");
  const [printFailure, setPrintFailure] = useState<string>();
  const [copiedHash, setCopiedHash] = useState<string | null>(null);

  useEffect(() => {
    trackedRef.current = tracked;
  }, [tracked]);

  useEffect(() => {
    if (initialHashes.length === 0) return;

    setTracked((prev) => {
      const next = [...prev];
      let changed = false;
      initialHashes.forEach((entryHash) => {
        if (!next.some((item) => item.hash === entryHash)) {
          next.push(createTrackedTransaction(entryHash));
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [initialHashes]);

  // When network switches, cancel and purge pending transaction polls from previous network
  const prevNetworkRef = useRef(network?.name);
  useEffect(() => {
    if (prevNetworkRef.current && prevNetworkRef.current !== network?.name) {
      setTracked((prev) =>
        prev.filter((item) => isTerminalStatus(item.status)),
      );
    }
    prevNetworkRef.current = network?.name;
  }, [network?.name]);

  // Per-entry timestamp (ms epoch) before which a rate-limited entry must not
  // be re-polled. Kept outside React state since it's an internal scheduling
  // detail, not something the UI renders directly.
  const backoffUntilRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    if (tracked.length === 0 || !client) return;

    const pollTransactions = async () => {
      const now = Date.now();
      const unresolved = trackedRef.current.filter(
        (entry) =>
          !isTerminalStatus(entry.status) &&
          (backoffUntilRef.current.get(entry.hash) ?? 0) <= now,
      );
      if (unresolved.length === 0) return;

      await Promise.all(
        unresolved.map(async (entry) => {
          try {
            const { data, error } = await client.transaction.getStatus(
              entry.hash,
            );

            if (isRateLimitError(error)) {
              // Back off this entry specifically rather than slowing down
              // polling for every tracked transaction, and rather than
              // hammering Horizon again immediately at the next interval tick.
              const strikes = entry.rateLimitStrikes + 1;
              const delay = computeBackoffDelayMs(strikes, pollIntervalMs);
              backoffUntilRef.current.set(entry.hash, Date.now() + delay);
              setTracked((prev) =>
                prev.map((item) =>
                  item.hash === entry.hash
                    ? {
                        ...item,
                        rateLimitStrikes: strikes,
                        lastCheckedAt: new Date().toISOString(),
                        networkError: `Rate limited by the network - retrying in ${Math.ceil(delay / 1000)}s`,
                      }
                    : item,
                ),
              );
              return;
            }

            backoffUntilRef.current.delete(entry.hash);
            const nextStatus = mapStatus(data, error);
            setTracked((prev) =>
              prev.map((item) => {
                if (item.hash !== entry.hash) return item;
                const confirmedAt =
                  nextStatus === "confirmed"
                    ? new Date().toISOString()
                    : item.confirmedAt;
                const networkError =
                  nextStatus === "network_error"
                    ? (error ?? "Network issue while polling")
                    : null;
                return {
                  ...item,
                  status: nextStatus,
                  confirmedAt,
                  error:
                    nextStatus === "failed"
                      ? (error ?? "Transaction failed")
                      : nextStatus === "timeout_expired"
                        ? (error ??
                          "The transaction's timeout ledger expired before it was included.")
                        : null,
                  lastCheckedAt: new Date().toISOString(),
                  networkError,
                  rateLimitStrikes: 0,
                };
              }),
            );
          } catch (e) {
            setTracked((prev) =>
              prev.map((item) =>
                item.hash === entry.hash
                  ? {
                      ...item,
                      status: "network_error",
                      error: null,
                      lastCheckedAt: new Date().toISOString(),
                      networkError:
                        e instanceof Error
                          ? e.message
                          : "Network issue while polling",
                    }
                  : item,
              ),
            );
          }
        }),
      );
    };

    void pollTransactions();
    txIntervalRef.current = globalThis.setInterval(() => {
      void pollTransactions();
    }, pollIntervalMs);

    return () => {
      if (txIntervalRef.current !== null) {
        clearInterval(txIntervalRef.current);
        txIntervalRef.current = null;
      }
    };
  }, [client, network?.name, network?.rpcUrl, pollIntervalMs, tracked.length]);

  // Register a cancel callback so `resetTransactionWatchers` can stop polling
  // on network switch (#715).
  useEffect(() => {
    const cancel = () => {
      if (txIntervalRef.current !== null) {
        clearInterval(txIntervalRef.current);
        txIntervalRef.current = null;
      }
    };
    const deregister = registerWatcher?.(cancel) ?? (() => {});
    return () => {
      deregister();
      cancel();
    };
  }, [registerWatcher]);

  const addTrackedHash = () => {
    const nextHash = inputValue.trim();
    if (!nextHash || tracked.some((item) => item.hash === nextHash)) return;
    setTracked((prev) => [...prev, createTrackedTransaction(nextHash)]);
    setInputValue("");
  };

  const handleCopy = async (hash: string) => {
    try {
      await navigator.clipboard.writeText(hash);
      setCopiedHash(hash);
      window.setTimeout(
        () => setCopiedHash((current) => (current === hash ? null : current)),
        1800,
      );
    } catch {
      // Ignore clipboard failures and keep the UI responsive.
    }
  };

  return (
    <div
      className={cn(
        "rounded-xl border border-line bg-surface overflow-hidden",
        className,
      )}
    >
      <div className="border-b border-line px-5 py-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-[14px] font-semibold text-ink">
              Transaction Status Tracker
            </h3>
            <p className="text-[12px] text-ink-3 mt-0.5">
              Watch transaction progress in real time and inspect failures.
            </p>
          </div>
        </div>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <Input
            value={inputValue}
            onChange={(event) => setInputValue(event.target.value)}
            placeholder="Enter a transaction hash"
            className="flex-1"
          />
          <Button variant="secondary" size="sm" onClick={addTrackedHash}>
            Track transaction
          </Button>
        </div>
      </div>

      <div className="p-5">
        {tracked.length === 0 ? (
          <div className="flex items-center gap-3 rounded-lg border border-dashed border-line px-4 py-5 text-[13px] text-ink-3">
            <HugeiconsIcon icon={Search01Icon} size={16} strokeWidth={1.5} />
            <span>Add a transaction hash to start tracking it.</span>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {tracked.map((entry) => {
              const explorerUrl = explorerTxUrl(network, entry.hash);
              const statusLabel = getStatusLabel(entry.status);
              return (
                <div
                  key={entry.hash}
                  className="rounded-lg border border-line bg-surface-2 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <Badge variant={getStatusTone(entry.status)}>
                          {statusLabel}
                        </Badge>
                        {entry.status === "confirmed" && <SuccessCheck />}
                        <div
                          className="text-[12px] text-ink-3"
                          data-testid={`tracker-estimated-time-${entry.hash}`}
                        >
                          Estimated time: {getEstimatedTime(entry.status, network)}
                        </div>
                        {entry.status === "network_error" && (
                          <span className="text-[11px] text-ink-3">
                            Network issue — retrying soon
                          </span>
                        )}
                      </div>
                      <p
                        className="mt-2 text-[12px] font-medium text-ink"
                        data-testid={`tracker-hash-${entry.hash}`}
                      >
                        Tracking {entry.hash}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => printReceiptFrame(entry, network)}
                        className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-[11px] text-ink-3 transition-colors hover:bg-surface-2"
                        aria-label={`Print receipt for transaction ${entry.hash}`}
                        title="Print receipt"
                      >
                        Print
                      </button>
                      <button
                        onClick={() => void handleCopy(entry.hash)}
                        className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-[11px] text-ink-3 transition-colors hover:bg-surface-2"
                        aria-label={`Copy transaction hash ${entry.hash}`}
                        title="Copy transaction hash"
                      >
                        <span className="flex items-center gap-1.5">
                          <HugeiconsIcon
                            icon={Copy01Icon}
                            size={12}
                            strokeWidth={1.5}
                          />
                          {copiedHash === entry.hash ? "Copied" : "Copy"}
                        </span>
                      </button>
                      {entry.status === "confirmed" && (
                        <Button type="button" size="sm" onClick={() => setPrintFailure(printReceipt(entry, amount) ? undefined : entry.hash)}>
                          Print receipt
                        </Button>
                      )}
                      {printFailure === entry.hash && <span role="status">Allow pop-ups to print the receipt.</span>}
                      {explorerUrl && (
                        <a
                          href={explorerUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-[11px] text-brand hover:underline"
                          aria-label={`View transaction ${entry.hash} on block explorer`}
                        >
                          View on block explorer
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 grid gap-2 text-[12px] text-ink-3 sm:grid-cols-3">
                    <div>
                      <p className="font-semibold uppercase tracking-[0.08em] text-ink-4">
                        Submitted
                      </p>
                      <p>{formatTimestamp(entry.submittedAt)}</p>
                    </div>
                    <div>
                      <p className="font-semibold uppercase tracking-[0.08em] text-ink-4">
                        {entry.status === "confirmed"
                          ? "Confirmed"
                          : entry.status === "failed"
                            ? "Failed"
                            : "Last checked"}
                      </p>
                      <p>
                        {entry.status === "confirmed"
                          ? formatTimestamp(entry.confirmedAt)
                          : formatTimestamp(entry.lastCheckedAt)}
                      </p>
                    </div>
                    <div>
                      <p className="font-semibold uppercase tracking-[0.08em] text-ink-4">
                        Estimated Time
                      </p>
                      <p>{getEstimatedTime(entry.status, network)}</p>
                    </div>
                  </div>

                  {entry.status === "failed" && entry.error ? (
                    <div className="mt-3 flex items-start gap-2 rounded-lg border border-error-dim-strong bg-error-dim px-3 py-2 text-[12px] text-red">
                      <HugeiconsIcon
                        icon={AlertCircleIcon}
                        size={14}
                        strokeWidth={1.5}
                      />
                      <p>{entry.error}</p>
                    </div>
                  ) : null}

                  {entry.status === "timeout_expired" ? (
                    <div className="mt-3 flex items-start gap-2 rounded-lg border border-error-dim-strong bg-error-dim px-3 py-2 text-[12px] text-red">
                      <HugeiconsIcon
                        icon={AlertCircleIcon}
                        size={14}
                        strokeWidth={1.5}
                      />
                      <p>
                        This transaction expired before it was included in a
                        ledger (its timeout was reached). It was not applied to
                        the network - submit a new transaction if you still
                        intend to send it.
                      </p>
                    </div>
                  ) : null}

                  {!isTerminalStatus(entry.status) && entry.networkError ? (
                    <div className="mt-3 flex items-start gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-[12px] text-ink-3">
                      <HugeiconsIcon
                        icon={AlertCircleIcon}
                        size={14}
                        strokeWidth={1.5}
                      />
                      <p>{entry.networkError}</p>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Prints a plain receipt for one tracked transaction. The receipt is written
 * into a hidden, sandboxed iframe (no scripts) so only the receipt is printed,
 * and every value is escaped.
 */
function printReceiptFrame(entry: TrackedTransaction, network: NetworkInfo | null) {
  const rows: Array<[string, string | null]> = [
    ["Transaction hash", entry.hash],
    ["Status", getStatusLabel(entry.status)],
    ["Network", network?.name ?? null],
    ["Submitted", entry.submittedAt ? formatTimestamp(entry.submittedAt) : null],
    [
      entry.status === "confirmed" ? "Confirmed" : "Last checked",
      formatTimestamp(entry.status === "confirmed" ? entry.confirmedAt : entry.lastCheckedAt),
    ],
    ["Error", entry.error],
    ["Block explorer", explorerTxUrl(network, entry.hash)],
  ];
  const body = rows
    .filter((row): row is [string, string] => !!row[1] && row[1] !== "\u2014")
    .map(([label, value]) => `<tr><th>${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`)
    .join("");
  const html =
    "<!doctype html><html><head><meta charset=\"utf-8\"><title>Transaction receipt</title>" +
    "<style>body{font-family:system-ui,sans-serif;margin:32px;color:#000}h1{font-size:20px}" +
    "table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:8px 0;" +
    "border-bottom:1px solid #ccc;font-size:14px;vertical-align:top}th{width:30%}" +
    "td{word-break:break-all}</style></head><body><h1>Transaction receipt</h1>" +
    `<table>${body}</table></body></html>`;

  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.setAttribute("sandbox", "allow-same-origin allow-modals");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;";
  frame.onload = () => {
    const win = frame.contentWindow;
    if (!win) return;
    win.addEventListener("afterprint", () => frame.remove());
    win.focus();
    win.print();
  };
  frame.srcdoc = html;
  document.body.appendChild(frame);
}

/**
 * Checkmark shown on a confirmed transaction. The ring pings once, for about two
 * seconds, and only when the user has not asked for reduced motion.
 */
function SuccessCheck() {
  const [playing, setPlaying] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => setPlaying(false), 1800);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <span
      aria-hidden="true"
      data-testid="success-animation"
      className="relative inline-flex h-5 w-5 items-center justify-center text-green"
    >
      {playing && (
        <span className="absolute inset-0 rounded-full bg-green opacity-30 motion-safe:animate-ping" />
      )}
      <HugeiconsIcon
        icon={CheckmarkCircle01Icon}
        size={16}
        color="currentColor"
        strokeWidth={1.5}
      />
    </span>
  );
}

function mapStatus(
  status: TxStatus | null | undefined,
  error: string | null,
): TrackerStatus {
  if (error) {
    return isTimeoutExpiredError(error) ? "timeout_expired" : "failed";
  }

  switch (status) {
    case "success":
      return "confirmed";
    case "failed":
      return "failed";
    case "pending":
      return "pending";
    case "not_found":
      return "failed";
    default:
      return "pending";
  }
}
