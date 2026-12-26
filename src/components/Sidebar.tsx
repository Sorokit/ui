import {
  Analytics01Icon,
  ArrowDataTransferHorizontalIcon,
  Blockchain01Icon,
  ChartLineDataIcon,
  CodeIcon,
  Coins01Icon,
  Globe02Icon,
  Legal01Icon,
  Plant01Icon,
  Setting06Icon,
  Shield02Icon,
  User02Icon,
  Wallet01Icon,
  Wallet03Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { useEffect, useRef, useState } from "react";

import { AccountCardCompact } from "@/components/AccountCard";
import { Tooltip } from "@/components/ui/Tooltip";
import { useSorokit } from "@/context/useSorokit";
import { cn } from "@/lib/utils";

import packageJson from "../../package.json";

export type NavSection =
  | "wallet"
  | "account"
  | "transactions"
  | "soroban"
  | "network"
  | "recovery"
  | "charts"
  | "portfolio"
  | "staking"
  | "farming"
  | "budget"
  | "nfts"
  | "governance"
  | "settings";

export const NAV: { id: NavSection; label: string; icon: IconSvgElement }[] = [
  { id: "wallet", label: "Wallet", icon: Wallet01Icon },
  { id: "account", label: "Account", icon: User02Icon },
  {
    id: "transactions",
    label: "Transactions",
    icon: ArrowDataTransferHorizontalIcon,
  },
  { id: "soroban", label: "Soroban", icon: CodeIcon },
  { id: "network", label: "Network", icon: Globe02Icon },
  { id: "recovery", label: "Recovery Assistant", icon: Shield02Icon },
  { id: "charts", label: "Advanced Charting", icon: ChartLineDataIcon },
  { id: "portfolio", label: "Portfolio Analytics", icon: Analytics01Icon },
  { id: "staking", label: "Staking", icon: Coins01Icon },
  { id: "farming", label: "Yield Farming", icon: Plant01Icon },
  { id: "budget", label: "Budget Manager", icon: Wallet03Icon },
  { id: "nfts", label: "NFTs", icon: Blockchain01Icon },
  { id: "governance", label: "Governance", icon: Legal01Icon },
  { id: "settings", label: "Settings", icon: Setting06Icon },
];

export function isItemActive(itemId: string, active: string): boolean {
  if (!active || !itemId) return false;
  if (active === itemId) return true;
  const cleanId = itemId.replace(/^\//, "");
  const cleanActive = active.replace(/^\//, "");
  if (cleanActive === cleanId) return true;
  return cleanActive.startsWith(cleanId + "/");
}

interface SidebarProps {
  active: NavSection | string;
  /** Fired before closing the drawer so the destination screen can mount while the menu dismisses. */
  onNavigate: (s: NavSection) => void;
  open: boolean;
  /** Called immediately after navigation when a section is selected. */
  onClose: () => void;
}

export function Sidebar({ active, onNavigate, open, onClose }: SidebarProps) {
  const { isConnected } = useSorokit();
  const sidebarRef = useRef<HTMLElement | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);

  // Initialize visual highlight from localStorage without firing onNavigate on mount (#850).
  // Controlled activeSection navigation (e.g. deep-linking to /soroban) must not be overridden on initial render.
  const [visualActive, setVisualActive] = useState<NavSection | string>(() => {
    const isDeepLink =
      active !== "wallet" ||
      (typeof window !== "undefined" && window.location.pathname !== "/");
    if (isDeepLink || typeof localStorage === "undefined") return active;
    const saved = localStorage.getItem("sorokit-active-nav");
    return saved && NAV.some((item) => item.id === saved) ? saved : active;
  });

  // Sync visual highlight immediately whenever the `active` prop changes (#1049).
  const [prevActive, setPrevActive] = useState(active);
  if (prevActive !== active) {
    setPrevActive(active);
    setVisualActive(active);
  }

  const [collapsed, setCollapsed] = useState(() => {
    if (typeof localStorage === "undefined") return false;
    return localStorage.getItem("sorokit-sidebar-collapsed") === "true";
  });

  useEffect(() => {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem("sorokit-sidebar-collapsed", String(collapsed));
  }, [collapsed]);

  // Lock background body scroll while mobile navigation drawer is active
  useEffect(() => {
    if (!open) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [open]);

  function handleNav(id: NavSection) {
    setVisualActive(id);
    if (active === id) {
      onClose();
      return;
    }
    localStorage.setItem("sorokit-active-nav", id);
    onNavigate(id);
    onClose();
  }

  useEffect(() => {
    const isMobile = window.innerWidth < 1024;
    if (!isMobile || !open) return;

    // Keep track of the active element that triggered the open
    triggerRef.current = document.activeElement as HTMLElement;

    // Focus first nav item when open transitions to true on mobile
    const firstNavItem = sidebarRef.current?.querySelector("button");
    if (firstNavItem) {
      (firstNavItem as HTMLElement).focus();
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }

      if (e.key === "ArrowDown") {
        if (!sidebarRef.current) return;
        const focusableElements =
          sidebarRef.current.querySelectorAll<HTMLElement>(
            'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
          );
        if (focusableElements.length === 0) return;

        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        if (document.activeElement === lastElement) {
          firstElement.focus();
        } else if (document.activeElement === firstElement) {
          lastElement.focus();
        } else {
          const currentIndex = Array.from(focusableElements).indexOf(
            document.activeElement as HTMLElement,
          );
          if (currentIndex >= 0 && currentIndex < focusableElements.length - 1) {
            focusableElements[currentIndex + 1].focus();
          }
        }
        e.preventDefault();
      }

      if (e.key === "ArrowUp") {
        if (!sidebarRef.current) return;
        const focusableElements =
          sidebarRef.current.querySelectorAll<HTMLElement>(
            'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
          );
        if (focusableElements.length === 0) return;

        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        if (document.activeElement === firstElement) {
          lastElement.focus();
        } else if (document.activeElement === lastElement) {
          firstElement.focus();
        } else {
          const currentIndex = Array.from(focusableElements).indexOf(
            document.activeElement as HTMLElement,
          );
          if (currentIndex > 0 && currentIndex <= focusableElements.length - 1) {
            focusableElements[currentIndex - 1].focus();
          }
        }
        e.preventDefault();
      }

      if (e.key === "Tab") {
        if (!sidebarRef.current) return;
        const focusableElements =
          sidebarRef.current.querySelectorAll<HTMLElement>(
            'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
          );
        if (focusableElements.length === 0) return;

        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        if (e.shiftKey) {
          if (document.activeElement === firstElement) {
            lastElement.focus();
            e.preventDefault();
          }
        } else {
          if (document.activeElement === lastElement) {
            firstElement.focus();
            e.preventDefault();
          }
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      // Return focus when sidebar closes
      if (triggerRef.current) {
        triggerRef.current.focus();
        triggerRef.current = null;
      }
    };
  }, [open, onClose]);

  return (
    <>
      {/* Mobile backdrop */}
      {open && (
        <div
          role="button"
          tabIndex={0}
          aria-label="Close navigation"
          className="fixed inset-0 z-20 bg-black/60 lg:hidden"
          onClick={onClose}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onClose();
            }
          }}
        />
      )}

      {/* Sidebar panel */}
      <aside
        ref={sidebarRef}
        role="dialog"
        aria-modal="true"
        aria-label="Navigation"
        className={cn(
          "fixed top-0 left-0 z-30 h-full flex flex-col",
          "bg-surface border-r border-line",
          "transition-all duration-200 ease-in-out",
          collapsed ? "w-[68px]" : "w-[260px]",
          open ? "translate-x-0" : "-translate-x-full",
          "lg:relative lg:translate-x-0 lg:z-auto",
        )}
      >
        {/* Logo + collapse toggle */}
        <div className="flex items-center justify-between px-3 h-[60px] border-b border-line shrink-0">
          <button
            type="button"
            onClick={() => {
              setVisualActive("wallet");
              if (typeof localStorage !== "undefined") {
                localStorage.setItem("sorokit-active-nav", "wallet");
              }
              onNavigate("wallet");
            }}
            className="flex items-center gap-3 text-left cursor-pointer overflow-hidden"
          >
            <div className="w-8 h-8 rounded-lg bg-brand flex items-center justify-center shrink-0">
              <svg width="16" height="16" viewBox="0 0 12 12" fill="none">
                <path
                  d="M2 6C2 3.79 3.79 2 6 2C8.21 2 10 3.79 10 6C10 8.21 8.21 10 6 10"
                  stroke="white"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
                <path
                  d="M6 10C4.9 10 4 9.1 4 8C4 6.9 4.9 6 6 6"
                  stroke="white"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
                <circle cx="6" cy="6" r="1" fill="white" />
              </svg>
            </div>
            {!collapsed && (
              <div>
                <p className="text-[15px] font-semibold text-ink leading-none">
                  sorokit
                </p>
                <p className="text-[11px] text-ink-4 mt-0.5">Stellar Dashboard</p>
              </div>
            )}
          </button>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="hidden lg:flex items-center justify-center p-1.5 rounded-lg hover:bg-surface-2 text-ink-3 hover:text-ink-2 transition-colors shrink-0"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path d={collapsed ? "M5 3L9 7L5 11" : "M9 3L5 7L9 11"} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </button>
        </div>

        {/* Nav */}
        <nav
          aria-label="Main navigation"
          className="flex-1 overflow-y-auto py-3 px-3"
        >
          {!collapsed && (
            <p className="px-2 mb-2 mt-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-4">
              Navigation
            </p>
          )}
          <div className="flex flex-col gap-0.5">
            {NAV.map((item) => {
              const activeItem = isItemActive(item.id, visualActive);
              const navButton = (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNav(item.id)}
                  aria-label={collapsed ? item.label : undefined}
                  aria-current={activeItem ? "page" : undefined}
                  className={cn(
                    "relative w-full flex items-center rounded-lg transition-all cursor-pointer overflow-hidden",
                    "text-[13px] focus-visible:outline-none mb-0.5",
                    collapsed ? "justify-center py-2.5" : "gap-3 px-3 py-2.5 text-left",
                    activeItem
                      ? "bg-surface-3 text-ink font-medium border border-line-2"
                      : "text-ink-3 hover:bg-surface-2 hover:text-ink-2 border border-transparent",
                  )}
                >
                  {/* Active indicator bar */}
                  {activeItem && (
                    <span className="absolute left-0 top-0 bottom-0 w-[2px] bg-brand rounded-r-full" />
                  )}
                  <HugeiconsIcon
                    icon={item.icon}
                    size={16}
                    color="currentColor"
                    strokeWidth={1.5}
                    className={cn(
                      "shrink-0",
                      activeItem ? "text-brand" : "",
                    )}
                  />
                  {!collapsed && item.label}
                </button>
              );

              if (collapsed) {
                return (
                  <Tooltip key={item.id} content={item.label} side="right">
                    {navButton}
                  </Tooltip>
                );
              }

              return navButton;
            })}
          </div>
        </nav>

        {/* Bottom wallet */}
        {isConnected && !collapsed && (
          <div className="px-3 py-3 border-t border-line shrink-0">
            <AccountCardCompact onNavigate={() => handleNav("account")} />
          </div>
        )}

        {/* Version footer */}
        <div className={cn("border-t border-line shrink-0", collapsed ? "py-2" : "px-5 py-2")}>
          <p className={cn("text-[10px] text-ink-4", collapsed && "text-center")}>v{packageJson.version}</p>
        </div>
      </aside>
    </>
  );
}
