import {
  type ComponentType,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { DashboardOverview } from "@/components/DashboardOverview";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { GovernanceDashboard } from "@/components/GovernanceDashboard";
import { NetworkBanner } from "@/components/NetworkBanner";
import { NetworkStatusBanner } from "@/components/NetworkStatusBanner";
import { RateLimitIndicator } from "@/components/RateLimitIndicator";
import { type NavSection, Sidebar } from "@/components/Sidebar";
import { TopBar } from "@/components/TopBar";
import { PAGE_TITLES } from "@/lib/nav-labels";
import { AccountScreen } from "@/screens/AccountScreen";
import { WalletScreen } from "@/screens/WalletScreen";

// Screens that are less likely to be the entry point are code-split so the
// initial bundle only pays for what's visited.
const BudgetScreen = lazy(() =>
  import("@/screens/BudgetScreen").then((m) => ({ default: m.BudgetScreen })),
);
const ChartingScreen = lazy(() =>
  import("@/screens/ChartingScreen").then((m) => ({ default: m.ChartingScreen })),
);
const NetworkScreen = lazy(() =>
  import("@/screens/NetworkScreen").then((m) => ({ default: m.NetworkScreen })),
);
const NFTScreen = lazy(() =>
  import("@/screens/NFTScreen").then((m) => ({ default: m.NFTScreen })),
);
const PortfolioAnalyticsScreen = lazy(() =>
  import("@/screens/PortfolioAnalyticsScreen").then((m) => ({
    default: m.PortfolioAnalyticsScreen,
  })),
);
const RecoveryScreen = lazy(() =>
  import("@/screens/RecoveryScreen").then((m) => ({ default: m.RecoveryScreen })),
);
const SettingsScreen = lazy(() =>
  import("@/screens/SettingsScreen").then((m) => ({
    default: m.SettingsScreen,
  })),
);
const SorobanScreen = lazy(() =>
  import("@/screens/SorobanScreen").then((m) => ({ default: m.SorobanScreen })),
);
const StakingDashboard = lazy(() =>
  import("@/components/StakingDashboard").then((m) => ({
    default: m.StakingDashboard,
  })),
);
const TransactionsScreen = lazy(() =>
  import("@/screens/TransactionsScreen").then((m) => ({
    default: m.TransactionsScreen,
  })),
);
const YieldFarmingScreen = lazy(() =>
  import("@/screens/YieldFarmingScreen").then((m) => ({
    default: m.YieldFarmingScreen,
  })),
);

const SCREENS: Record<NavSection, ComponentType> = {
  wallet: WalletScreen,
  account: AccountScreen,
  transactions: TransactionsScreen,
  soroban: SorobanScreen,
  network: NetworkScreen,
  recovery: RecoveryScreen,
  charts: ChartingScreen,
  portfolio: PortfolioAnalyticsScreen,
  staking: StakingDashboard,
  farming: YieldFarmingScreen,
  budget: BudgetScreen,
  nfts: NFTScreen,
  governance: GovernanceDashboard,
  settings: SettingsScreen,
};

const SCREEN_LABELS: Record<NavSection, string> = {
  wallet: "Wallet",
  account: "Account",
  transactions: "Transactions",
  soroban: "Soroban",
  network: "Network",
  recovery: "Recovery",
  charts: "Charts",
  portfolio: "Portfolio Analytics",
  staking: "Staking",
  farming: "Yield Farming",
  budget: "Budget",
  nfts: "NFTs",
  governance: "Governance",
  settings: "Settings",
};

/**
 * Fallback shown when a single screen's ErrorBoundary catches a render
 * error. Scoped to the screen's own area — Sidebar, TopBar, and the other
 * (hidden) screens are rendered by Dashboard outside this boundary, so a
 * crash here never tears down the rest of the shell.
 */
function ScreenErrorFallback({
  screenName,
  onRetry,
}: {
  screenName: string;
  onRetry: () => void;
}) {
  return (
    <div className="flex flex-col items-center gap-3 py-10 text-center">
      <p className="text-[13px] font-medium text-ink">
        {screenName} couldn't load
      </p>
      <p className="text-[12px] text-ink-3">
        Something went wrong rendering this screen. The rest of the dashboard
        is unaffected.
      </p>
      <button
        onClick={onRetry}
        className="inline-flex items-center h-8 px-3.5 rounded-lg bg-surface-2 border border-line hover:border-line-2 text-[12px] text-ink-2 transition-colors cursor-pointer"
      >
        Retry
      </button>
    </div>
  );
}

export interface DashboardProps {
  /** Max width of the main content column. Defaults to "700px". */
  maxContentWidth?: string;
  /**
   * Controlled active section. When provided, `Dashboard` renders this section
   * and never changes it internally — the parent owns the state and should
   * update it from `onSectionChange`.
   */
  activeSection?: NavSection;
  /** Fired whenever a nav item is chosen, in both controlled and uncontrolled mode. */
  onSectionChange?: (section: NavSection) => void;
  /** Initial section in uncontrolled mode. Ignored when `activeSection` is set. */
  defaultSection?: NavSection;
}

export function Dashboard({
  maxContentWidth = "700px",
  activeSection,
  onSectionChange,
  defaultSection = "wallet",
}: DashboardProps = {}) {
  const isControlled = activeSection !== undefined;
  const [internalActive, setInternalActive] =
    useState<NavSection>(defaultSection);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const active = isControlled ? activeSection : internalActive;

  // Keep the browser tab title in sync with the active screen (#551) — screen
  // readers, multi-tab users and history entries all rely on it. Runs on mount
  // as well, so the Wallet default is applied without waiting for a nav click.
  useEffect(() => {
    document.title = PAGE_TITLES[active];
  }, [active]);

  // Screens keep their mounted state once actually shown (e.g. a half-typed
  // Soroban form) instead of being torn down every time navigation moves
  // away. Tracked off `active` (what actually rendered), not the nav click,
  // so controlled mode only mounts a screen once the parent confirms it.
  const [visited, setVisited] = useState<Set<NavSection>>(
    () => new Set([active]),
  );
  if (!visited.has(active)) {
    setVisited((prev) => new Set(prev).add(active));
  }

  // Move focus to the active section heading on navigation (#879).
  const focusSectionHeading = useCallback((section: NavSection) => {
    const wrapper = document.querySelector<HTMLElement>(
      `[data-testid="screen-wrapper-${section}"]`,
    );
    if (!wrapper) return;
    const heading = wrapper.querySelector<HTMLElement>(
      "h1, h2, h3, h4, h5, h6, [role='heading']",
    );
    if (heading) {
      if (!heading.hasAttribute("tabindex")) {
        heading.setAttribute("tabindex", "-1");
      }
      heading.focus();
    }
  }, []);

  const isFirstMount = useRef(true);
  useEffect(() => {
    if (isFirstMount.current) {
      isFirstMount.current = false;
      return;
    }
    focusSectionHeading(active);
  }, [active, focusSectionHeading]);

  const handleNavigate = useCallback(
    (section: NavSection) => {
      // In controlled mode the parent decides what renders next; only report.
      if (!isControlled) setInternalActive(section);
      onSectionChange?.(section);
      if (section === active) {
        focusSectionHeading(section);
      }
    },
    [isControlled, onSectionChange, active, focusSectionHeading],
  );

  return (
    <div className="flex h-screen overflow-hidden bg-base">
      <Sidebar
        active={active}
        onNavigate={handleNavigate}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <TopBar
          active={active}
          onMenuToggle={() => setSidebarOpen((o) => !o)}
          sidebarOpen={sidebarOpen}
          onNavigate={handleNavigate}
        />
        <NetworkBanner active={active} />
        <NetworkStatusBanner />
        <RateLimitIndicator />
        <main className="flex-1 min-h-0 overflow-y-auto">
          <div
            className="mx-auto px-6 py-8 sm:px-10 sm:py-10 min-h-[300px]"
            style={{ maxWidth: maxContentWidth }}
          >
            <DashboardOverview onNavigate={handleNavigate} />
            {[...visited].map((section) => {
              const Screen = SCREENS[section];
              return (
                <div
                  key={section}
                  hidden={section !== active}
                  aria-hidden={section !== active}
                  data-testid={`screen-wrapper-${section}`}
                >
                  <ErrorBoundary
                    isolate
                    fallback={(_error, reset) => (
                      <ScreenErrorFallback
                        screenName={SCREEN_LABELS[section]}
                        onRetry={reset}
                      />
                    )}
                  >
                    <Suspense fallback={null}>
                      <Screen />
                    </Suspense>
                  </ErrorBoundary>
                </div>
              );
            })}
          </div>
        </main>
      </div>
    </div>
  );
}
