import { useSyncExternalStore } from "react";

/**
 * Event fired after `navigate()` changes the URL. `pushState`/`replaceState`
 * do not emit `popstate`, so this lets every `useLocation()` subscriber learn
 * about programmatic navigation.
 */
export const LOCATION_CHANGE_EVENT = "sorokit:locationchange";

export interface Location {
  pathname: string;
  search: string;
  hash: string;
}

function subscribe(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  window.addEventListener(LOCATION_CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(LOCATION_CHANGE_EVENT, onChange);
  };
}

const getPathname = () => window.location.pathname;
const getSearch = () => window.location.search;
const getHash = () => window.location.hash;
const getServerSnapshot = () => "";

/**
 * Router-agnostic current location (#1288). Reads `window.location` during
 * the first render — so consumers are correct on page load, before any
 * interaction — and re-renders on back/forward and on `navigate()`.
 */
export function useLocation(): Location {
  const pathname = useSyncExternalStore(subscribe, getPathname, () => "/");
  const search = useSyncExternalStore(subscribe, getSearch, getServerSnapshot);
  const hash = useSyncExternalStore(subscribe, getHash, getServerSnapshot);
  return { pathname, search, hash };
}

/** Push (or replace) a history entry and notify `useLocation()` subscribers. */
export function navigate(to: string, options: { replace?: boolean } = {}) {
  if (options.replace) window.history.replaceState(null, "", to);
  else window.history.pushState(null, "", to);
  window.dispatchEvent(new Event(LOCATION_CHANGE_EVENT));
}
