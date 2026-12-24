/**
 * Session-scoped filter persistence for {@link ActivityTimeline} (#1035).
 *
 * Keeps date-range, operation-type, search, and status filters intact across
 * screen navigation (unmount/remount) while keying entries by wallet address
 * and clearing them on wallet disconnect.
 */

export const ACTIVITY_TIMELINE_FILTER_STORAGE_PREFIX =
  "sorokit_activity_timeline_filters_";

export type ActivityTimelineStatusFilter = "all" | "success" | "failed";

export interface PersistedActivityTimelineFilters {
  operationType: string;
  dateFrom: string;
  dateTo: string;
  searchInput: string;
  statusFilter: ActivityTimelineStatusFilter;
}

export const DEFAULT_ACTIVITY_TIMELINE_FILTERS: PersistedActivityTimelineFilters =
  {
    operationType: "all",
    dateFrom: "",
    dateTo: "",
    searchInput: "",
    statusFilter: "all",
  };

/** Returns the `sessionStorage` key for a given wallet address. */
export function getActivityTimelineFilterStorageKey(address: string): string {
  return `${ACTIVITY_TIMELINE_FILTER_STORAGE_PREFIX}${address}`;
}

/** Returns true when every filter field is still at its default value. */
export function isDefaultActivityTimelineFilters(
  filters: PersistedActivityTimelineFilters,
): boolean {
  return (
    filters.operationType === DEFAULT_ACTIVITY_TIMELINE_FILTERS.operationType &&
    filters.dateFrom === DEFAULT_ACTIVITY_TIMELINE_FILTERS.dateFrom &&
    filters.dateTo === DEFAULT_ACTIVITY_TIMELINE_FILTERS.dateTo &&
    filters.searchInput === DEFAULT_ACTIVITY_TIMELINE_FILTERS.searchInput &&
    filters.statusFilter === DEFAULT_ACTIVITY_TIMELINE_FILTERS.statusFilter
  );
}

/**
 * Reads persisted timeline filters for `address` from `sessionStorage`.
 * Falls back to defaults when storage is unavailable or contains invalid data.
 */
export function readActivityTimelineFilters(
  address: string,
  validOperationTypes?: ReadonlySet<string>,
): PersistedActivityTimelineFilters {
  if (typeof window === "undefined") {
    return DEFAULT_ACTIVITY_TIMELINE_FILTERS;
  }

  try {
    const raw = window.sessionStorage.getItem(
      getActivityTimelineFilterStorageKey(address),
    );
    if (!raw) return DEFAULT_ACTIVITY_TIMELINE_FILTERS;

    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return DEFAULT_ACTIVITY_TIMELINE_FILTERS;
    }

    const record = parsed as Record<string, unknown>;
    const rawOperationType =
      typeof record.operationType === "string" ? record.operationType : "all";
    const operationType =
      validOperationTypes && !validOperationTypes.has(rawOperationType)
        ? "all"
        : rawOperationType;
    const dateFrom = typeof record.dateFrom === "string" ? record.dateFrom : "";
    const dateTo = typeof record.dateTo === "string" ? record.dateTo : "";
    const searchInput =
      typeof record.searchInput === "string" ? record.searchInput : "";
    const statusFilter: ActivityTimelineStatusFilter =
      record.statusFilter === "success" || record.statusFilter === "failed"
        ? record.statusFilter
        : "all";

    return {
      operationType,
      dateFrom,
      dateTo,
      searchInput,
      statusFilter,
    };
  } catch {
    return DEFAULT_ACTIVITY_TIMELINE_FILTERS;
  }
}

/**
 * Persists timeline filters for `address` to `sessionStorage`. Removes the key
 * when all filters are back at their defaults.
 */
export function writeActivityTimelineFilters(
  address: string,
  filters: PersistedActivityTimelineFilters,
): void {
  if (typeof window === "undefined") return;

  try {
    const key = getActivityTimelineFilterStorageKey(address);
    if (isDefaultActivityTimelineFilters(filters)) {
      window.sessionStorage.removeItem(key);
      return;
    }
    window.sessionStorage.setItem(key, JSON.stringify(filters));
  } catch {
    // sessionStorage unavailable (e.g. restricted browsing mode) — best-effort
  }
}

/**
 * Clears persisted timeline filters from `sessionStorage`. When `address` is
 * given, clears only that address's entry; otherwise clears every persisted
 * timeline filter entry (used on wallet disconnect).
 */
export function clearActivityTimelineFilters(address?: string): void {
  if (typeof window === "undefined") return;

  try {
    if (address) {
      window.sessionStorage.removeItem(
        getActivityTimelineFilterStorageKey(address),
      );
      return;
    }

    const keysToRemove: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i++) {
      const key = window.sessionStorage.key(i);
      if (key && key.startsWith(ACTIVITY_TIMELINE_FILTER_STORAGE_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // sessionStorage unavailable — ignore
  }
}
