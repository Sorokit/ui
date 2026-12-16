/**
 * ContractEventFeed Component
 *
 * Real-time feed of contract events from Soroban smart contracts.
 * Displays event history, filtering, and search capabilities.
 *
 * @component
 * @example
 * ```tsx
 * import { ContractEventFeed } from 'sorokit-ui';
 *
 * export function Dashboard() {
 *   return (
 *     <ContractEventFeed
 *       contractId="CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4"
 *       pollInterval={5000}
 *     />
 *   );
 * }
 * ```
 *
 * @param props - Component props
 * @param props.contractId - Smart contract ID to monitor
 * @param props.limit - Maximum number of events to fetch per poll (default: 10)
 * @param props.pollInterval - Auto-poll interval in ms (default: 0, disabled)
 * @param props.filterTypes - Event types to show by default (default: all types)
 * @param props.filterTopics - Only show events carrying at least one of these
 *   topic names (default: no topic filter)
 * @param props.maxValueLength - Character length before an event value gets a
 *   "Show more" toggle (default: 200)
 * @param props.pageSize - Events shown per page, with Prev/Next controls
 *   (default: every fetched event on a single page)
 *
 * @returns The rendered ContractEventFeed component
 *
 * @remarks
 * - Shows timestamp, topics, and event data
 * - Filterable by event type via toggle buttons
 * - Displays a relative "Last updated" timestamp while polling is active
 * - Requires SorokitProvider context
 * - Known issue: QR code scanner doesn't work with complex metadata (issue #8)
 *
 * @see {@link SorokitProvider} for setup
 * @see GitHub issue #8 for QR code scanner limitation
 */
import {
  Activity01Icon,
  AlertCircleIcon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  Copy01Icon,
  Refresh01Icon,
  Tick01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { useSorokit } from "@/context/useSorokit";
import { useIsVisible } from "@/hooks/useIsVisible";
import type { ContractEvent } from "@/lib/client";
import { cn, truncateAddress } from "@/lib/utils";

const EVENT_TYPE_VARIANT: Record<
  string,
  "success" | "warning" | "teal" | "purple" | "default"
> = {
  transfer: "teal",
  mint: "success",
  burn: "warning",
  approve: "purple",
};

const DEFAULT_MAX_VALUE_LENGTH = 200;
const TOPIC_PREVIEW_COUNT = 3;
const HIGHLIGHT_DURATION_MS = 1500;
/** Stellar/Soroban contract IDs are 56-character StrKeys: `C` + 55 base32 chars. */
const CONTRACT_ID_PATTERN = /^C[A-Z2-7]{55}$/;

function validateContractId(contractId: string): string | null {
  const trimmed = contractId.trim();
  if (!trimmed) return null;
  if (!CONTRACT_ID_PATTERN.test(trimmed)) {
    return 'Invalid contract ID — expected a 56-character Soroban address starting with "C"';
  }
  return null;
}

// Issue #732: persist the last-seen ledger per contract so navigating away and
// back (an unmount/remount, not just a re-render) resumes where the feed left
// off instead of silently skipping whatever arrived while it was hidden.
const FROM_LEDGER_STORAGE_PREFIX = "sorokit:contract-event-feed:fromLedger:";

function fromLedgerStorageKey(contractId: string): string {
  return `${FROM_LEDGER_STORAGE_PREFIX}${contractId}`;
}

function readPersistedFromLedger(contractId: string): number | undefined {
  try {
    const raw = window.sessionStorage.getItem(fromLedgerStorageKey(contractId));
    if (raw === null) return undefined;
    const ledger = Number(raw);
    // A corrupted or tampered value must not be forwarded to `getEvents` as
    // NaN — fall back to the prop/default window instead.
    return Number.isFinite(ledger) && ledger >= 0 ? ledger : undefined;
  } catch {
    return undefined;
  }
}

function persistFromLedger(contractId: string, ledger: number): void {
  if (!Number.isFinite(ledger) || ledger < 0) return;
  try {
    window.sessionStorage.setItem(fromLedgerStorageKey(contractId), String(ledger));
  } catch {
    /* sessionStorage unavailable (e.g. private browsing) — resume is best-effort */
  }
}

function clearPersistedFromLedger(contractId: string): void {
  try {
    window.sessionStorage.removeItem(fromLedgerStorageKey(contractId));
  } catch {
    /* ignore */
  }
}

function formatRelativeTime(fromMs: number, nowMs: number): string {
  const diff = Math.max(0, nowMs - fromMs);
  if (diff < 5000) return "Updated just now";
  if (diff < 60000) return `Updated ${Math.floor(diff / 1000)}s ago`;
  const minutes = Math.floor(diff / 60000);
  return `Updated ${minutes}m ago`;
}

function EventValue({
  value,
  maxValueLength,
}: {
  value: unknown;
  maxValueLength: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const formatted = JSON.stringify(value, null, 2);
  const isTruncatable = formatted.length > maxValueLength;
  const display =
    isTruncatable && !expanded
      ? `${formatted.slice(0, maxValueLength)}…`
      : formatted;

  return (
    <div className="flex flex-col gap-1 mt-0.5">
      <pre className="text-[10px] font-mono text-ink-3 bg-surface-2 rounded-lg px-3 py-2 border border-line whitespace-pre-wrap break-all">
        {display}
      </pre>
      {isTruncatable && (
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className="self-start text-[10px] font-semibold text-brand hover:underline"
        >
          {expanded ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}

function TopicTag({ topic }: { topic: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy(e: React.MouseEvent) {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(topic);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* fallback */
    }
  }

  return (
    <span className="group inline-flex items-center gap-1 text-[10px] font-mono text-ink-3 bg-surface-2 rounded px-1.5 py-0.5 border border-line">
      <span>{topic.length > 20 ? truncateAddress(topic, 8, 4) : topic}</span>
      <button
        type="button"
        onClick={handleCopy}
        title="Copy topic"
        aria-label={copied ? "Topic copied" : "Copy topic"}
        className="opacity-0 group-hover:opacity-100 hover:text-ink-1 transition-opacity cursor-pointer p-0.5"
      >
        <HugeiconsIcon
          icon={copied ? Tick01Icon : Copy01Icon}
          size={10}
          color="currentColor"
          strokeWidth={1.5}
        />
      </button>
    </span>
  );
}

function EventRow({
  event,
  maxValueLength,
  isNew,
}: {
  event: ContractEvent;
  maxValueLength: number;
  isNew: boolean;
}) {
  const variant = EVENT_TYPE_VARIANT[event.type] ?? "default";
  const time = new Date(event.createdAt).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const [topicsExpanded, setTopicsExpanded] = useState(false);
  const hiddenTopicCount = event.topics.length - TOPIC_PREVIEW_COUNT;
  const visibleTopics = topicsExpanded
    ? event.topics
    : event.topics.slice(0, TOPIC_PREVIEW_COUNT);

  return (
    <div
      className={cn(
        "flex items-start gap-3 px-5 py-3.5 border-b border-line last:border-0",
        isNew && "animate-highlight",
      )}
    >
      <div className="flex flex-col items-center gap-1 shrink-0 mt-0.5">
        <Badge variant={variant}>{event.type}</Badge>
        <span className="text-[10px] text-ink-4 font-mono">{time}</span>
      </div>
      <div className="flex flex-col gap-1 min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-4">
            Ledger
          </span>
          <span className="text-[11px] text-ink-2 font-mono">
            {event.ledger}
          </span>
        </div>
        {event.topics.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            {visibleTopics.map((t, i) => (
              <TopicTag key={i} topic={t} />
            ))}
            {hiddenTopicCount > 0 && (
              <button
                type="button"
                onClick={() => setTopicsExpanded((e) => !e)}
                className="text-[10px] font-semibold text-brand hover:underline"
              >
                {topicsExpanded ? "Show less" : `+${hiddenTopicCount} more`}
              </button>
            )}
          </div>
        )}
        {event.value !== null && event.value !== undefined && (
          <EventValue value={event.value} maxValueLength={maxValueLength} />
        )}
      </div>
    </div>
  );
}

export interface ContractEventFeedProps {
  /** The Soroban contract ID to monitor */
  contractId: string;
  /** Auto-poll interval in ms. 0 = manual only. */
  pollInterval?: number;
  /** Max number of events fetched per request. */
  limit?: number;
  /** Event types shown by default. Defaults to every type present in the feed. */
  filterTypes?: string[];
  /**
   * Only show events whose topics include at least one of these names (exact
   * match). Omitted or empty shows events regardless of topic.
   */
  filterTopics?: string[];
  /** Character length before an event value is truncated with a "Show more" toggle. */
  maxValueLength?: number;
  /**
   * Optional start ledger to fetch events from. When omitted, the feed
   * requests the latest events from the network's current ledger. When set,
   * `getEvents(...)` is called with this value as the third argument so
   * consumers can page through historical event windows.
   */
  fromLedger?: number;
  /**
   * Events shown per page. Pages are cut from the events already fetched (see
   * `limit`), after filtering. Omitted shows every event with no page controls.
   */
  pageSize?: number;
  className?: string;
}

export function ContractEventFeed({
  contractId,
  pollInterval = 0,
  limit = 10,
  filterTypes,
  filterTopics,
  maxValueLength = DEFAULT_MAX_VALUE_LENGTH,
  fromLedger,
  pageSize,
  className,
}: ContractEventFeedProps) {
  const { client, registerWatcher } = useSorokit();
  const [containerRef, isVisible] = useIsVisible<HTMLDivElement>();
  const [events, setEvents] = useState<ContractEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(() =>
    validateContractId(contractId),
  );
  // True while live polling keeps failing after at least one successful load.
  // The last good events stay on screen and the next successful poll clears it.
  const [reconnecting, setReconnecting] = useState(false);
  const [live, setLive] = useState(
    () => pollInterval > 0 && validateContractId(contractId) === null,
  );
  // Read inside `load` without making it a dependency, so toggling Live or
  // changing pollInterval doesn't trigger an extra fetch.
  const pollingRef = useRef(live && pollInterval > 0);
  useEffect(() => {
    pollingRef.current = live && pollInterval > 0;
  }, [live, pollInterval]);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [activeTypes, setActiveTypes] = useState<Set<string> | null>(
    filterTypes ? new Set(filterTypes) : null,
  );
  const [page, setPage] = useState(1);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Issue #442: generation counter for `load`. Bumped on every call and
  // whenever `contractId` changes, so a response that arrives after a newer
  // request started - or after the feed moved to another contract - is
  // discarded instead of overwriting the current events.
  const requestIdRef = useRef(0);

  // IDs highlighted as newly-arrived. `prevEventIdsRef` is the baseline from
  // the previous successful load — `null` means no baseline yet, so the very
  // first load doesn't flag every event as "new".
  const [newEventIds, setNewEventIds] = useState<Set<string>>(new Set());
  const prevEventIdsRef = useRef<Set<string> | null>(null);

  // Issue #732: the ledger actually used for `getEvents`. Seeded from the
  // `fromLedger` prop, falling back to whatever was persisted for this
  // contract by a previous mount — this is what makes an unmount/remount
  // resume instead of resetting to the prop default.
  const [effectiveFromLedger, setEffectiveFromLedger] = useState<number | undefined>(
    () => fromLedger ?? readPersistedFromLedger(contractId),
  );

  // Drop the previous contract's events as soon as `contractId` changes.
  // `load` only replaces `events` once the new fetch succeeds, so without this
  // the old contract's events stay on screen — and survive outright if the new
  // fetch errors. Adjusted during render rather than in an effect so no stale
  // frame is committed.
  const [prevContractId, setPrevContractId] = useState(contractId);
  if (prevContractId !== contractId) {
    // The old contract's cursor is no longer relevant once we've moved on.
    clearPersistedFromLedger(prevContractId);
    const nextValidationError = validateContractId(contractId);
    setPrevContractId(contractId);
    setEvents([]);
    setPage(1);
    setError(nextValidationError);
    setReconnecting(false);
    setLastUpdatedAt(null);
    setNewEventIds(new Set());
    setEffectiveFromLedger(fromLedger ?? readPersistedFromLedger(contractId));
    if (nextValidationError) {
      setLive(false);
    } else if (pollInterval > 0) {
      setLive(true);
    }
  }

  // An explicit `fromLedger` prop change (as opposed to a contractId switch)
  // always overrides whatever was persisted — the caller asked for a specific
  // ledger, so honor it exactly, mirroring the `prevContractId` pattern above.
  const [prevFromLedgerProp, setPrevFromLedgerProp] = useState(fromLedger);
  if (prevFromLedgerProp !== fromLedger) {
    setPrevFromLedgerProp(fromLedger);
    setEffectiveFromLedger(fromLedger ?? readPersistedFromLedger(contractId));
  }

  // Issue #442: `live` is seeded from `pollInterval` at mount, so a runtime
  // change of the prop has to re-seed it - otherwise a feed mounted with
  // polling off (pollInterval 0) never starts polling when the prop turns on.
  // Synced during render, mirroring the `prevContractId` pattern above.
  const [prevPollInterval, setPrevPollInterval] = useState(pollInterval);
  if (prevPollInterval !== pollInterval) {
    setPrevPollInterval(pollInterval);
    setLive(pollInterval > 0);
  }

  useEffect(() => {
    prevEventIdsRef.current = null;
    // Issue #442: invalidate whatever `load` has in flight for the previous
    // contract. This effect is declared before the loading effect, so it runs
    // first and the fresh load below gets the next generation number.
    requestIdRef.current += 1;
  }, [contractId]);

  const clearPollingInterval = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const load = useCallback(async () => {
    const trimmedId = contractId.trim();
    if (!trimmedId || !client) return;
    const validationError = validateContractId(trimmedId);
    if (validationError) {
      clearPollingInterval();
      setLive(false);
      setError(validationError);
      setLoading(false);
      return;
    }
    // Issue #442: claim a generation up front; anything that resolves once a
    // newer request exists is stale and must not touch state.
    const requestId = ++requestIdRef.current;
    const isStale = () => requestId !== requestIdRef.current;
    // A failed poll after a successful load is treated as a dropped
    // connection rather than a hard error: keep the feed and retry next tick.
    const handleFailure = (message: string) => {
      if (pollingRef.current && prevEventIdsRef.current !== null) {
        setReconnecting(true);
      } else {
        clearPollingInterval();
        setLive(false);
        setError(message.trim() || "Failed to load events");
      }
    };
    setLoading(true);
    try {
      const { data, error: err } = await client.soroban.getEvents(
        trimmedId,
        limit,
        effectiveFromLedger,
      );
      if (isStale()) return;
      if (err) {
        handleFailure(err);
        setLoading(false);
        return;
      }
      const newData = data ?? [];
      if (newData.length > 0) {
        // Issue #732: remember the furthest ledger we've seen for this
        // contract so a future remount can resume past it instead of
        // re-requesting the default window and silently missing nothing —
        // just re-fetching what's already been shown.
        const maxLedger = Math.max(...newData.map((e) => e.ledger));
        persistFromLedger(contractId, maxLedger + 1);
      }
      if (prevEventIdsRef.current !== null) {
        const baseline = prevEventIdsRef.current;
        const addedIds = newData
          .filter((e) => !baseline.has(e.id))
          .map((e) => e.id);
        if (addedIds.length > 0) {
          setNewEventIds((prev) => new Set([...prev, ...addedIds]));
          window.setTimeout(() => {
            setNewEventIds((prev) => {
              const next = new Set(prev);
              addedIds.forEach((id) => next.delete(id));
              return next;
            });
          }, HIGHLIGHT_DURATION_MS);
        }
      }
      prevEventIdsRef.current = new Set(newData.map((e) => e.id));
      setEvents(newData);
      setError(null);
      setReconnecting(false);
      setLastUpdatedAt(Date.now());
    } catch (e) {
      if (isStale()) return;
      const message =
        e instanceof Error && e.message.trim()
          ? e.message
          : typeof e === "string" && e.trim()
            ? e
            : "Failed to load events";
      handleFailure(message);
    } finally {
      // Issue #442: a stale call must not clear the spinner that belongs to the
      // request that superseded it.
      if (!isStale()) setLoading(false);
    }
  }, [client, contractId, limit, effectiveFromLedger, clearPollingInterval]);

  // Issue #442: the `setEvents([])` effect that used to sit here (behind a
  // react-hooks/set-state-in-effect suppression) duplicated the render-phase
  // reset above and ran again on mount. Removed - the render-phase reset
  // already clears the previous contract's events without an extra pass.

  useEffect(() => {
    if (!contractId.trim() || validateContractId(contractId) !== null) return;
    const timerId = window.setTimeout(() => {
      void load();
    }, 0);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [load, contractId]);

  // Issue #442: polling owns only the timer - the initial fetch belongs to the
  // effect above, so mount fires exactly one request. Keyed on `pollInterval`,
  // so changing the prop at runtime tears the old timer down and re-arms a new
  // one at the new period.
  useEffect(() => {
    if (
      !live ||
      !isVisible ||
      pollInterval <= 0 ||
      contractId.trim() === "" ||
      error !== null ||
      validateContractId(contractId) !== null
    ) {
      clearPollingInterval();
      return;
    }

    intervalRef.current = setInterval(() => {
      void load();
    }, pollInterval);

    return () => {
      clearPollingInterval();
    };
  }, [
    live,
    isVisible,
    pollInterval,
    load,
    contractId,
    error,
    clearPollingInterval,
  ]);

  // Register a cancel callback so `resetTransactionWatchers` can stop polling
  // on network switch (#715).
  useEffect(() => {
    const deregister = registerWatcher?.(clearPollingInterval) ?? (() => {});
    return () => {
      deregister();
      clearPollingInterval();
    };
  }, [registerWatcher, clearPollingInterval]);

  // Tick the relative "Last updated" label once a second while polling is
  // active and visible — ticking a hidden screen's clock wastes a timer for
  // a label nobody can see.
  useEffect(() => {
    if (!live || !isVisible || pollInterval <= 0 || error !== null) return;
    const tickId = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tickId);
  }, [live, isVisible, pollInterval, error]);

  const handleRetry = useCallback(() => {
    if (pollInterval > 0 && validateContractId(contractId) === null) {
      setLive(true);
    }
    void load();
  }, [pollInterval, contractId, load]);

  const topicFilterKey = filterTopics?.join("\u0000") ?? "";
  const topicFilteredEvents = useMemo(() => {
    if (!topicFilterKey) return events;
    const wanted = new Set(topicFilterKey.split("\u0000"));
    return events.filter((e) => e.topics.some((t) => wanted.has(t)));
  }, [events, topicFilterKey]);

  const typeCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of topicFilteredEvents) {
      counts.set(e.type, (counts.get(e.type) ?? 0) + 1);
    }
    return counts;
  }, [topicFilteredEvents]);

  const availableTypes = useMemo(
    () => Array.from(typeCounts.keys()).sort(),
    [typeCounts],
  );

  const filteredEvents = useMemo(() => {
    if (!activeTypes) return topicFilteredEvents;
    return topicFilteredEvents.filter((e) => activeTypes.has(e.type));
  }, [topicFilteredEvents, activeTypes]);

  // Clamped rather than stored, so a refresh or filter that leaves fewer pages
  // shows the new last page instead of an empty one.
  const eventsPerPage =
    pageSize === undefined
      ? Math.max(1, filteredEvents.length)
      : Math.max(1, Math.floor(pageSize));
  const totalPages = Math.max(
    1,
    Math.ceil(filteredEvents.length / eventsPerPage),
  );
  const currentPage = Math.min(page, totalPages);
  const pagedEvents = filteredEvents.slice(
    (currentPage - 1) * eventsPerPage,
    currentPage * eventsPerPage,
  );

  function toggleType(type: string) {
    setPage(1);
    setActiveTypes((prev) => {
      // Start from "all types currently available" the first time a filter is toggled.
      const base = prev ?? new Set(availableTypes);
      const next = new Set(base);
      if (next.has(type)) {
        next.delete(type);
      } else {
        next.add(type);
      }
      return next;
    });
  }

  const isTypeActive = (type: string) =>
    activeTypes ? activeTypes.has(type) : true;

  return (
    <div
      ref={containerRef}
      className={cn("rounded-xl border border-line bg-surface overflow-hidden", className)}
    >
      <div className="flex items-center justify-between px-5 py-4 border-b border-line">
        <div>
          <h3 className="text-[14px] font-semibold text-ink">
            Contract Events
          </h3>
          <p className="text-[12px] text-ink-3 mt-0.5 font-mono">
            {truncateAddress(contractId, 10, 6)}
          </p>
          {live && pollInterval > 0 && lastUpdatedAt !== null && (
            <p className="text-[10px] text-ink-4 mt-0.5">
              {formatRelativeTime(lastUpdatedAt, now)}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {reconnecting && (
            <Badge variant="warning" dot live>
              Reconnecting…
            </Badge>
          )}
          {pollInterval > 0 && (
            <button
              onClick={() => {
                if (!live && error !== null) {
                  handleRetry();
                } else {
                  setLive((l) => !l);
                }
              }}
              aria-pressed={live}
              aria-label={live ? "Live, pause updates" : "Paused, resume updates"}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${live ? "bg-success-dim text-green border-success-dim-strong" : "bg-surface-2 text-ink-3 border-line-2"}`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${live ? "bg-green animate-pulse" : "bg-ink-3"}`}
              />
              {live ? "Live" : "Paused"}
            </button>
          )}
          <button
            type="button"
            onClick={() => setEvents([])}
            disabled={events.length === 0}
            title="Clear events"
            aria-label="Clear events"
            className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-surface-2 hover:bg-surface-3 text-ink-2 border border-line transition-colors disabled:opacity-40"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={() => {
              const jsonStr = JSON.stringify(events, null, 2);
              const blob = new Blob([jsonStr], { type: "application/json" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = `contract-events-${contractId || "export"}.json`;
              a.click();
              URL.revokeObjectURL(url);
            }}
            disabled={events.length === 0}
            title="Export JSON"
            aria-label={`Export ${events.length} event${events.length === 1 ? "" : "s"} as JSON`}
            className="px-2 py-1 rounded-lg text-[11px] font-semibold bg-surface-2 hover:bg-surface-3 text-ink-2 border border-line transition-colors disabled:opacity-40"
          >
            Export JSON
          </button>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            aria-label="Refresh"
            title="Refresh"
            className="p-1.5 rounded-lg hover:bg-surface-2 text-ink-3 hover:text-ink-2 transition-colors disabled:opacity-40"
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

      {availableTypes.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 px-5 py-3 border-b border-line">
          {availableTypes.map((type) => {
            const active = isTypeActive(type);
            return (
              <button
                key={type}
                type="button"
                onClick={() => toggleType(type)}
                aria-pressed={active}
                className={cn(
                  "px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors capitalize",
                  active
                    ? "bg-brand-dim text-brand border-[rgba(86,69,212,0.25)]"
                    : "bg-surface-2 text-ink-3 border-line-2 opacity-60",
                )}
              >
                {type} ({typeCounts.get(type)})
              </button>
            );
          })}
        </div>
      )}

      {error ? (
        <div
          role="alert"
          className="flex flex-col items-center gap-3 px-5 py-10"
        >
          <HugeiconsIcon
            icon={AlertCircleIcon}
            size={32}
            color="currentColor"
            className="text-red"
            strokeWidth={1.5}
          />
          <p className="text-[13px] text-red text-center">{error}</p>
          <button
            onClick={handleRetry}
            disabled={loading}
            className="px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-red-dim text-red border border-red-dim-strong hover:bg-red-dim-strong transition-colors disabled:opacity-40"
          >
            Retry
          </button>
        </div>
      ) : loading && events.length === 0 ? (
        <div className="px-5 py-4 flex flex-col gap-3">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-12 rounded-lg bg-surface-2 animate-pulse"
            />
          ))}
        </div>
      ) : events.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-5 py-10">
          <HugeiconsIcon
            icon={Activity01Icon}
            size={32}
            color="currentColor"
            className="text-ink-3"
            strokeWidth={1.5}
          />
          <p className="text-[13px] text-ink-3 text-center">No events found</p>
        </div>
      ) : filteredEvents.length === 0 ? (
        <div className="flex flex-col items-center gap-2 px-5 py-10">
          <HugeiconsIcon
            icon={Activity01Icon}
            size={32}
            color="currentColor"
            className="text-ink-3"
            strokeWidth={1.5}
          />
          <p className="text-[13px] text-ink-3 text-center">
            No events match the selected filters
          </p>
        </div>
      ) : (
        <>
          <div aria-live="polite">
            {pagedEvents.map((e) => (
              <EventRow
                key={e.id}
                event={e}
                maxValueLength={maxValueLength}
                isNew={newEventIds.has(e.id)}
              />
            ))}
          </div>
          {totalPages > 1 && (
            <nav
              aria-label="Contract events pagination"
              className="flex items-center justify-between px-5 py-3 border-t border-line"
            >
              <span className="text-[11px] text-ink-3">
                Page {currentPage} of {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={currentPage <= 1}
                  onClick={() => setPage(currentPage - 1)}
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
                  disabled={currentPage >= totalPages}
                  onClick={() => setPage(currentPage + 1)}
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
            </nav>
          )}
        </>
      )}
    </div>
  );
}
