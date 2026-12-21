import { navigate, useLocation } from "@/hooks/useLocation";
import { cn } from "@/lib/utils";

export interface HeaderNavItem {
  label: string;
  href: string;
  /**
   * Only highlight on an exact path match. Defaults to true for "/" and false
   * otherwise, so "/transactions/abc" still highlights "/transactions".
   */
  exact?: boolean;
}

export interface HeaderNavigationProps {
  items: HeaderNavItem[];
  className?: string;
  "aria-label"?: string;
  /**
   * Called when a link is clicked. Return `false` when the host app has
   * handled routing itself; otherwise the component navigates via the
   * History API (and `useLocation()` picks up the change).
   */
  onNavigate?: (href: string) => void | false;
}

function normalize(path: string) {
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

/** True when `item` matches `pathname` (exact, or as a path-segment prefix). */
export function isNavItemActive(item: HeaderNavItem, pathname: string): boolean {
  const current = normalize(pathname || "/");
  const target = normalize(item.href);
  const exact = item.exact ?? target === "/";
  if (current === target) return true;
  return !exact && current.startsWith(`${target}/`);
}

/**
 * Index of the item to highlight: the most specific (longest href) match, so
 * nested routes never highlight both a parent and a child link.
 */
export function findActiveNavIndex(items: HeaderNavItem[], pathname: string): number {
  let best = -1;
  items.forEach((item, i) => {
    if (!isNavItemActive(item, pathname)) return;
    if (best === -1 || normalize(item.href).length > normalize(items[best].href).length) {
      best = i;
    }
  });
  return best;
}

/**
 * Top-level navigation bar (#1288). The active link is derived from
 * `useLocation()` during render, so it is highlighted on page load — not only
 * after the user interacts — and follows back/forward and programmatic
 * navigation.
 */
export function HeaderNavigation({
  items,
  className,
  "aria-label": ariaLabel = "Main navigation",
  onNavigate,
}: HeaderNavigationProps) {
  const { pathname } = useLocation();
  const activeIndex = findActiveNavIndex(items, pathname);

  return (
    <nav aria-label={ariaLabel} className={className}>
      <ul className="flex items-center gap-1">
        {items.map((item, i) => {
          const active = i === activeIndex;
          return (
            <li key={item.href}>
              <a
                href={item.href}
                aria-current={active ? "page" : undefined}
                data-active={active || undefined}
                onClick={(e) => {
                  // Leave modified clicks (new tab/window) to the browser.
                  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
                    return;
                  }
                  e.preventDefault();
                  if (onNavigate?.(item.href) === false) return;
                  if (normalize(window.location.pathname) !== normalize(item.href)) {
                    navigate(item.href);
                  }
                }}
                className={cn(
                  "px-3 py-1.5 rounded-lg text-[13px] font-medium transition-colors",
                  active
                    ? "bg-brand-dim text-brand"
                    : "text-ink-3 hover:text-ink hover:bg-surface-2",
                )}
              >
                {item.label}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
