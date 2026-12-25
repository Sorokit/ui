import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/** Default throttle interval (100ms -> max 10 updates/second). */
export const DEFAULT_VISIBILITY_THROTTLE_MS = 100;

/** Default root margin for predictive visibility before entering viewport. */
export const DEFAULT_VISIBILITY_ROOT_MARGIN = "100px";

export interface UseIsVisibleOptions {
  /**
   * IntersectionObserver threshold(s). Defaults to `0` — any non-zero
   * intersection counts as visible. Raise it (or pass an array) when a
   * component should only be considered "visible" once enough of it is on
   * screen, e.g. to gate an expensive animation on a mostly-visible panel.
   */
  threshold?: number | number[];
  /**
   * IntersectionObserver rootMargin. Defaults to `"100px"` for predictive
   * visibility detection 100px before entering the viewport.
   */
  rootMargin?: string;
  /**
   * IntersectionObserver root. Defaults to the viewport; pass a scroll
   * container when visibility should be measured against it instead.
   */
  root?: Element | Document | null;
  /**
   * Minimum interval in milliseconds between visibility state updates.
   * Defaults to `100` (max 10 updates/second) to prevent layout thrashing
   * during rapid scrolling.
   */
  throttleMs?: number;
}

/**
 * Tracks whether the element `ref` is attached to currently has a laid-out,
 * non-zero-area box — i.e. it isn't `display: none` (directly, or via a
 * `hidden` ancestor) and isn't scrolled fully out of any clipping
 * container. Backed by a memoized `IntersectionObserver` with a 100ms
 * throttle and 100px predictive rootMargin by default.
 *
 * Returns `true` before the first observer callback fires (optimistic —
 * assume visible until proven otherwise) so a component doesn't skip its
 * very first load while waiting on the initial IntersectionObserver
 * entry, which can arrive a frame or two after mount.
 */
export function useIsVisible<T extends Element>(
  options: UseIsVisibleOptions = {},
): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T | null>(null);
  const [isVisible, setIsVisible] = useState(true);
  const {
    threshold = 0,
    rootMargin = DEFAULT_VISIBILITY_ROOT_MARGIN,
    root,
    throttleMs = DEFAULT_VISIBILITY_THROTTLE_MS,
  } = options;

  // Thresholds are commonly passed as an inline array, which would be a new
  // identity on every render and needlessly tear down/recreate the observer.
  // Key memoization on the serialized value instead.
  const thresholdKey = Array.isArray(threshold)
    ? threshold.join(",")
    : String(threshold);

  const lastUpdateRef = useRef<number>(-Infinity);
  const pendingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingValueRef = useRef<boolean | null>(null);
  const throttleMsRef = useRef(throttleMs);

  useEffect(() => {
    throttleMsRef.current = throttleMs;
  }, [throttleMs]);

  const handleEntries = useCallback<IntersectionObserverCallback>(([entry]) => {
    if (!entry) return;
    const nextVisible = entry.isIntersecting;
    const interval = throttleMsRef.current;

    if (interval <= 0) {
      setIsVisible(nextVisible);
      return;
    }

    const now = Date.now();
    const elapsed = now - lastUpdateRef.current;

    if (elapsed >= interval) {
      if (pendingTimerRef.current !== null) {
        clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = null;
      }
      pendingValueRef.current = null;
      lastUpdateRef.current = now;
      setIsVisible(nextVisible);
      return;
    }

    // Within throttle window: coalesce rapid updates and flush the latest
    // value once the remaining interval elapses.
    pendingValueRef.current = nextVisible;
    if (pendingTimerRef.current === null) {
      pendingTimerRef.current = setTimeout(() => {
        pendingTimerRef.current = null;
        if (pendingValueRef.current !== null) {
          lastUpdateRef.current = Date.now();
          const latest = pendingValueRef.current;
          pendingValueRef.current = null;
          setIsVisible(latest);
        }
      }, interval - elapsed);
    }
  }, []);

  // Memoize observer configuration across re-renders so the observer is not
  // torn down and recreated unless threshold values, rootMargin, or root change.
  const observerOptions = useMemo<IntersectionObserverInit>(
    () => ({
      threshold,
      rootMargin,
      root,
    }),
    // `thresholdKey` stands in for `threshold` (which may be an array).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [thresholdKey, rootMargin, root],
  );

  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(handleEntries, observerOptions);
    observer.observe(node);
    return () => {
      observer.disconnect();
      if (pendingTimerRef.current !== null) {
        clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = null;
      }
      pendingValueRef.current = null;
    };
  }, [handleEntries, observerOptions]);

  return [ref, isVisible];
}
