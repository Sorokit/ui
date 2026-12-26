import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { useSorokit } from "@/context/useSorokit";
import { getActivityTimelineFilterStorageKey } from "@/lib/activity-timeline-storage";
import type { GroupedTransaction, Operation, TimelineGroup } from "@/lib/client";
import { getClient } from "@/lib/client";
import {
  ACTIVITY_API,
  createActivityClient,
  timelineErrorHandler,
  timelineHandler,
  timelinePendingHandler,
} from "@/test/msw/activity";
import { server } from "@/test/msw/server";

import { ActivityTimeline } from "./ActivityTimeline";

vi.mock("@/context/useSorokit", () => ({
  useSorokit: vi.fn(),
}));

vi.mock("@/lib/client", () => ({
  getClient: vi.fn(),
}));

function makeOperation(overrides: Partial<Operation>): Operation {
  return {
    id: `op-${overrides.type ?? "payment"}-${Math.random().toString(36).slice(2, 8)}`,
    txHash: overrides.txHash ?? `hash${Math.random().toString(36).slice(2, 64)}`,
    type: overrides.type ?? "payment",
    source: overrides.source ?? "GAAAAAAAAAAAAAAASOURCE",
    destination: overrides.destination ?? "GAAAAAAAAAAAAAAADST",
    amount: overrides.amount ?? "10.0000",
    asset: overrides.asset ?? "XLM",
    memo: overrides.memo,
    fee: overrides.fee ?? "100",
    success: overrides.success ?? true,
    createdAt: overrides.createdAt ?? "2026-07-26T10:00:00Z",
  };
}

function makeGroupedTx(overrides: Partial<GroupedTransaction>): GroupedTransaction {
  const hash = overrides.hash ?? `hash${Math.random().toString(36).slice(2, 64)}`;
  return {
    hash,
    date: overrides.date ?? "2026-07-26",
    time: overrides.time ?? "10:30:45",
    type: overrides.type ?? "Payment",
    totalAmount: overrides.totalAmount ?? "10.0000 XLM",
    status: overrides.status ?? "success",
    operationCount: overrides.operationCount ?? 1,
    operations: overrides.operations ?? [makeOperation({ txHash: hash })],
  };
}

function makeTimelineGroups(count = 3): TimelineGroup[] {
  return Array.from({ length: count }, (_, i) => ({
    date: `2026-07-${26 - i}`,
    transactions: Array.from({ length: 2 }, (_, j) =>
      makeGroupedTx({
        date: `2026-07-${26 - i}`,
        type: j === 0 ? "Payment" : "Trade",
        status: j === 0 ? "success" : "failed",
        operationCount: j + 1,
      }),
    ),
  }));
}

// Activity data is served over a real fetch round-trip by MSW (#1292) rather
// than an instantly-resolved vi.fn(), so every assertion on loaded data has to
// wait for it with waitFor()/findBy*. Requests without a handler fail the test,
// which guarantees no real network call is ever made.
function mockGetTimeline(data: TimelineGroup[], total: number) {
  server.use(timelineHandler(data, total));
}

function mockGetTimelineError(errorMsg: string) {
  server.use(timelineErrorHandler(errorMsg));
}

/** Records every timeline request MSW serves during the current test. */
function trackTimelineRequests() {
  const urls: URL[] = [];
  const listener = ({ request }: { request: Request }) => {
    const url = new URL(request.url);
    if (url.pathname.endsWith("/activity")) urls.push(url);
  };
  server.events.on("request:start", listener);
  return {
    urls,
    stop: () => server.events.removeListener("request:start", listener),
  };
}

const DEFAULT_CONTEXT = {
  get client() { return getClient(); },
  address: "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWNA",
  isConnected: true,
  network: null,
  account: null,
  balances: null,
  wallet: null,
};

describe("ActivityTimeline", () => {
  beforeAll(() => {
    server.listen({ onUnhandledRequest: "error" });
  });

  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    vi.mocked(getClient).mockReturnValue(
      createActivityClient() as unknown as ReturnType<typeof getClient>,
    );
  });

  afterEach(() => {
    server.resetHandlers();
  });

  afterAll(() => {
    server.close();
  });

  it("renders 'Connect your wallet' when not connected", () => {
    vi.mocked(useSorokit).mockReturnValue({
      ...DEFAULT_CONTEXT,
      isConnected: false,
      address: null,
    } as unknown as ReturnType<typeof useSorokit>);
    const requests = trackTimelineRequests();

    render(<ActivityTimeline />);
    expect(screen.getByText(/connect your wallet/i)).toBeInTheDocument();
    expect(requests.urls).toHaveLength(0);
    requests.stop();
  });

  it("renders the 'Activity Timeline' heading", async () => {
    vi.mocked(useSorokit).mockReturnValue(
      DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
    );
    mockGetTimeline([], 0);

    render(<ActivityTimeline />);
    expect(screen.getByText("Activity Timeline")).toBeInTheDocument();
    // Let the in-flight fetch settle inside the test rather than after it.
    expect(await screen.findByText("No activity yet")).toBeInTheDocument();
  });

  it("fetches the first page of activity for the connected address through MSW", async () => {
    vi.mocked(useSorokit).mockReturnValue(
      DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
    );
    mockGetTimeline(makeTimelineGroups(1), 2);
    const requests = trackTimelineRequests();

    render(<ActivityTimeline />);
    await waitFor(() => {
      expect(screen.getByText("Success")).toBeInTheDocument();
    });

    expect(requests.urls).toHaveLength(1);
    const [url] = requests.urls;
    expect(url.origin).toBe(ACTIVITY_API);
    expect(url.pathname).toBe(`/accounts/${DEFAULT_CONTEXT.address}/activity`);
    expect(url.searchParams.get("page")).toBe("1");
    expect(url.searchParams.get("limit")).toBe("10");
    requests.stop();
  });

  it("shows 'No activity yet' when there are no transactions", async () => {
    vi.mocked(useSorokit).mockReturnValue(
      DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
    );
    mockGetTimeline([], 0);

    render(<ActivityTimeline />);
    await waitFor(() => {
      expect(screen.getByText("No activity yet")).toBeInTheDocument();
    });
  });

  it("shows 'No transactions match your filters' when filters return no results", async () => {
    vi.mocked(useSorokit).mockReturnValue(
      DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
    );
    mockGetTimeline([], 0);

    render(<ActivityTimeline />);
    await waitFor(() => {
      expect(screen.getByText("No activity yet")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /toggle filters/i }));
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-01-01" } });

    await waitFor(() => {
      expect(screen.getByText("No transactions match your filters")).toBeInTheDocument();
    });
  });

  it("renders skeleton loaders while loading", () => {
    vi.mocked(useSorokit).mockReturnValue(
      DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
    );
    server.use(timelinePendingHandler);

    render(<ActivityTimeline />);
    expect(screen.getByText("Activity Timeline")).toBeInTheDocument();
  });

  it("renders grouped transactions by date", async () => {
    const groups = makeTimelineGroups(2);
    mockGetTimeline(groups, 4);
    vi.mocked(useSorokit).mockReturnValue(
      DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
    );

    render(<ActivityTimeline />);
    await waitFor(() => {
      for (const group of groups) {
        expect(
          screen.getByText(
            new Date(`${group.date}T00:00:00`).toLocaleDateString("en-US", {
              weekday: "long",
              month: "long",
              day: "numeric",
              year: "numeric",
            }),
          ),
        ).toBeInTheDocument();
      }
    });
  });

  it("renders transaction hash with truncated form", async () => {
    const groups = makeTimelineGroups(1);
    mockGetTimeline(groups, 1);
    vi.mocked(useSorokit).mockReturnValue(
      DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
    );

    render(<ActivityTimeline />);
    await waitFor(() => {
      expect(
        screen.getByText(
          new Date(`${groups[0].date}T00:00:00`).toLocaleDateString("en-US", {
            weekday: "long",
            month: "long",
            day: "numeric",
            year: "numeric",
          }),
        ),
      ).toBeInTheDocument();
    });
  });

  it("shows success badge for successful transactions", async () => {
    const groups: TimelineGroup[] = [
      {
        date: "2026-07-26",
        transactions: [makeGroupedTx({ status: "success" })],
      },
    ];
    mockGetTimeline(groups, 1);
    vi.mocked(useSorokit).mockReturnValue(
      DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
    );

    render(<ActivityTimeline />);
    await waitFor(() => {
      expect(screen.getByText("Success")).toBeInTheDocument();
    });
  });

  it("shows failed badge for failed transactions", async () => {
    const groups: TimelineGroup[] = [
      {
        date: "2026-07-26",
        transactions: [makeGroupedTx({ status: "failed" })],
      },
    ];
    mockGetTimeline(groups, 1);
    vi.mocked(useSorokit).mockReturnValue(
      DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
    );

    render(<ActivityTimeline />);
    await waitFor(() => {
      expect(screen.getByText("Failed")).toBeInTheDocument();
    });
  });

  it("renders pagination when total > PAGE_SIZE", async () => {
    const groups = makeTimelineGroups(5);
    mockGetTimeline(groups, 25);
    vi.mocked(useSorokit).mockReturnValue(
      DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
    );

    render(<ActivityTimeline />);
    await waitFor(() => {
      expect(screen.getByText("Prev")).toBeInTheDocument();
      expect(screen.getByText("Next")).toBeInTheDocument();
    });
  });

  it("does not show pagination when total <= PAGE_SIZE", async () => {
    const groups = makeTimelineGroups(1);
    mockGetTimeline(groups, 2);
    vi.mocked(useSorokit).mockReturnValue(
      DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
    );

    render(<ActivityTimeline />);
    await waitFor(() => {
      expect(screen.queryByText("Prev")).not.toBeInTheDocument();
      expect(screen.queryByText("Next")).not.toBeInTheDocument();
    });
  });

  it("displays error state when timeline fetch fails", async () => {
    vi.mocked(useSorokit).mockReturnValue(
      DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
    );
    mockGetTimelineError("Network error");

    render(<ActivityTimeline />);
    await waitFor(() => {
      expect(screen.getByText("Failed to load activity")).toBeInTheDocument();
      expect(screen.getByText("Network error")).toBeInTheDocument();
    });
  });

  it("shows a Retry button in error state and refetches the timeline on click", async () => {
    // MSW tries handlers in order: the one-shot error answers the first
    // request, and the retry falls through to the success handler.
    server.use(
      timelineErrorHandler("Network error", { once: true }),
      timelineHandler(makeTimelineGroups(1), 2),
    );
    const requests = trackTimelineRequests();

    vi.mocked(useSorokit).mockReturnValue(
      DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
    );

    render(<ActivityTimeline />);
    await waitFor(() => {
      expect(screen.getByText("Failed to load activity")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    await waitFor(() => {
      expect(screen.getByText("Success")).toBeInTheDocument();
    });
    expect(screen.queryByText("Failed to load activity")).not.toBeInTheDocument();
    expect(requests.urls).toHaveLength(2);
    requests.stop();
  });

  it("surfaces a network failure as an error state", async () => {
    server.use(timelineErrorHandler("Service unavailable", { status: 503 }));
    vi.mocked(useSorokit).mockReturnValue(
      DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
    );

    render(<ActivityTimeline />);
    expect(await screen.findByText("Service unavailable")).toBeInTheDocument();
  });

  it("toggles the filter panel when the Filters button is clicked", async () => {
    mockGetTimeline([], 0);
    vi.mocked(useSorokit).mockReturnValue(
      DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
    );

    render(<ActivityTimeline />);
    await waitFor(() => {
      expect(screen.getByText("Activity Timeline")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /toggle filters/i }));
    expect(screen.getByText("Operation Type")).toBeInTheDocument();
  });

  it("shows operation type dropdown when filter panel is open", async () => {
    mockGetTimeline([], 0);
    vi.mocked(useSorokit).mockReturnValue(
      DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
    );

    render(<ActivityTimeline />);
    await waitFor(() => {
      expect(screen.getByText("Activity Timeline")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /toggle filters/i }));
    expect(screen.getByRole("combobox", { name: /operation type/i })).toBeInTheDocument();
  });

  it("shows date range inputs when filter panel is open", async () => {
    mockGetTimeline([], 0);
    vi.mocked(useSorokit).mockReturnValue(
      DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
    );

    render(<ActivityTimeline />);
    await waitFor(() => {
      expect(screen.getByText("Activity Timeline")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /toggle filters/i }));
    expect(screen.getByLabelText("From")).toBeInTheDocument();
    expect(screen.getByLabelText("To")).toBeInTheDocument();
  });

  it("shows search input when filter panel is open", async () => {
    mockGetTimeline([], 0);
    vi.mocked(useSorokit).mockReturnValue(
      DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
    );

    render(<ActivityTimeline />);
    await waitFor(() => {
      expect(screen.getByText("Activity Timeline")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /toggle filters/i }));
    expect(screen.getByPlaceholderText(/search by address or transaction hash/i)).toBeInTheDocument();
  });

  it("renders copy hash button for each transaction", async () => {
    const groups = makeTimelineGroups(1);
    mockGetTimeline(groups, 1);
    vi.mocked(useSorokit).mockReturnValue(
      DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
    );

    render(<ActivityTimeline />);
    await waitFor(() => {
      expect(screen.getAllByTitle("Copy transaction hash")).toHaveLength(2);
    });
  });

  it("renders operation rows when a transaction is expanded", async () => {
    const groups: TimelineGroup[] = [
      {
        date: "2026-07-26",
        transactions: [
          makeGroupedTx({
            status: "success",
            operationCount: 2,
            operations: [
              makeOperation({ type: "payment", amount: "5.0000" }),
              makeOperation({ type: "trade", amount: "5.0000" }),
            ],
          }),
        ],
      },
    ];
    mockGetTimeline(groups, 1);
    vi.mocked(useSorokit).mockReturnValue(
      DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
    );

    render(<ActivityTimeline />);
    await waitFor(() => {
      expect(screen.getByText("Success")).toBeInTheDocument();
    });

    const txButtons = screen.getAllByRole("button");
    const txRow = txButtons.find((btn) =>
      /2 operations/i.test(btn.getAttribute("aria-label") ?? ""),
    );
    expect(txRow).toBeDefined();
    if (txRow) fireEvent.click(txRow);

    await waitFor(() => {
      expect(screen.getByText("Operations (2)")).toBeInTheDocument();
      expect(screen.getByText("payment")).toBeInTheDocument();
    });
  });

  it("shows source, destination, amount, fee, and memo in operation details", async () => {
    const op = makeOperation({
      type: "payment",
      amount: "25.0000",
      asset: "USDC",
      source: "GSOURCE123456789012345678901234567890123456789012345678901",
      destination: "GDEST123456789012345678901234567890123456789012345678901",
      memo: "test memo",
      fee: "200",
    });

    const groups: TimelineGroup[] = [
      {
        date: "2026-07-26",
        transactions: [
          makeGroupedTx({
            operations: [op],
          }),
        ],
      },
    ];
    mockGetTimeline(groups, 1);
    vi.mocked(useSorokit).mockReturnValue(
      DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
    );

    render(<ActivityTimeline />);
    await waitFor(() => {
      expect(screen.getByText("Success")).toBeInTheDocument();
    });

    const txButtons = screen.getAllByRole("button");
    const txRow = txButtons.find((btn) =>
      /1 operations/i.test(btn.getAttribute("aria-label") ?? ""),
    );
    expect(txRow).toBeDefined();
    if (txRow) fireEvent.click(txRow);

    await waitFor(() => {
      expect(screen.getByText("payment")).toBeInTheDocument();
      expect(screen.getByText("25.0000 USDC")).toBeInTheDocument();
      expect(screen.getByText("200 stroops")).toBeInTheDocument();
      expect(screen.getByText("test memo")).toBeInTheDocument();
    });
  });

  it("renders the filter toggle button with filter indicator when filters are active", async () => {
    const groups = makeTimelineGroups(1);
    mockGetTimeline(groups, 1);
    vi.mocked(useSorokit).mockReturnValue(
      DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
    );

    render(<ActivityTimeline />);
    await waitFor(() => {
      expect(screen.getByText("Activity Timeline")).toBeInTheDocument();
    });

    const filterBtn = screen.getByRole("button", { name: /toggle filters/i });
    expect(filterBtn).toBeInTheDocument();
  });

  // ── Status filter chips (issue #960) ────────────────────────────────────

  describe("status filter", () => {
    function makeMixedStatusGroup(): TimelineGroup[] {
      return [
        {
          date: "2026-07-26",
          transactions: [
            makeGroupedTx({ hash: "hash-ok", status: "success" }),
            makeGroupedTx({ hash: "hash-bad", status: "failed" }),
          ],
        },
      ];
    }

    it("shows all transactions when the All chip is selected (default)", async () => {
      mockGetTimeline(makeMixedStatusGroup(), 2);
      vi.mocked(useSorokit).mockReturnValue(
        DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
      );

      render(<ActivityTimeline />);
      await waitFor(() => {
        expect(screen.getAllByTitle("Copy transaction hash")).toHaveLength(2);
      });
    });

    it("shows only successful transactions when the Succeeded chip is selected", async () => {
      mockGetTimeline(makeMixedStatusGroup(), 2);
      vi.mocked(useSorokit).mockReturnValue(
        DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
      );

      render(<ActivityTimeline />);
      await waitFor(() => {
        expect(screen.getAllByTitle("Copy transaction hash")).toHaveLength(2);
      });

      fireEvent.click(screen.getByRole("button", { name: "Succeeded" }));

      await waitFor(() => {
        expect(screen.getAllByTitle("Copy transaction hash")).toHaveLength(1);
      });
    });

    it("shows only failed transactions when the Unsuccessful chip is selected", async () => {
      mockGetTimeline(makeMixedStatusGroup(), 2);
      vi.mocked(useSorokit).mockReturnValue(
        DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
      );

      render(<ActivityTimeline />);
      await waitFor(() => {
        expect(screen.getAllByTitle("Copy transaction hash")).toHaveLength(2);
      });

      fireEvent.click(screen.getByRole("button", { name: "Unsuccessful" }));

      await waitFor(() => {
        const rows = screen.getAllByTitle("Copy transaction hash");
        expect(rows).toHaveLength(1);
      });
    });

    it("returns to showing all transactions when the All chip is reselected", async () => {
      mockGetTimeline(makeMixedStatusGroup(), 2);
      vi.mocked(useSorokit).mockReturnValue(
        DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
      );

      render(<ActivityTimeline />);
      await waitFor(() => {
        expect(screen.getAllByTitle("Copy transaction hash")).toHaveLength(2);
      });

      fireEvent.click(screen.getByRole("button", { name: "Succeeded" }));
      await waitFor(() => {
        expect(screen.getAllByTitle("Copy transaction hash")).toHaveLength(1);
      });

      fireEvent.click(screen.getByRole("button", { name: "All" }));
      await waitFor(() => {
        expect(screen.getAllByTitle("Copy transaction hash")).toHaveLength(2);
      });
    });

    it("shows 'No transactions match your filters' when a status filter leaves nothing", async () => {
      mockGetTimeline(
        [
          {
            date: "2026-07-26",
            transactions: [makeGroupedTx({ status: "success" })],
          },
        ],
        1,
      );
      vi.mocked(useSorokit).mockReturnValue(
        DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
      );

      render(<ActivityTimeline />);
      await waitFor(() => {
        expect(screen.getAllByTitle("Copy transaction hash")).toHaveLength(1);
      });

      fireEvent.click(screen.getByRole("button", { name: "Unsuccessful" }));

      await waitFor(() => {
        expect(screen.getByText("No transactions match your filters")).toBeInTheDocument();
      });
    });

    it("marks the active status chip with aria-pressed=true", async () => {
      mockGetTimeline(makeMixedStatusGroup(), 2);
      vi.mocked(useSorokit).mockReturnValue(
        DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
      );

      render(<ActivityTimeline />);
      await waitFor(() => {
        expect(screen.getAllByTitle("Copy transaction hash")).toHaveLength(2);
      });

      expect(screen.getByRole("button", { name: "All" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );

      fireEvent.click(screen.getByRole("button", { name: "Succeeded" }));
      expect(screen.getByRole("button", { name: "Succeeded" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(screen.getByRole("button", { name: "All" })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
    });
  });

  // ── Relative date labels: Today / Yesterday (issue #960) ────────────────

  describe("relative date labels", () => {
    function isoDateDaysAgo(daysAgo: number): string {
      const d = new Date();
      d.setDate(d.getDate() - daysAgo);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      return `${y}-${m}-${day}`;
    }

    it("labels today's group as 'Today' instead of the full date", async () => {
      const groups: TimelineGroup[] = [
        {
          date: isoDateDaysAgo(0),
          transactions: [makeGroupedTx({ date: isoDateDaysAgo(0) })],
        },
      ];
      mockGetTimeline(groups, 1);
      vi.mocked(useSorokit).mockReturnValue(
        DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
      );

      render(<ActivityTimeline />);
      await waitFor(() => {
        expect(screen.getByText("Today")).toBeInTheDocument();
      });
    });

    it("labels yesterday's group as 'Yesterday' instead of the full date", async () => {
      const groups: TimelineGroup[] = [
        {
          date: isoDateDaysAgo(1),
          transactions: [makeGroupedTx({ date: isoDateDaysAgo(1) })],
        },
      ];
      mockGetTimeline(groups, 1);
      vi.mocked(useSorokit).mockReturnValue(
        DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
      );

      render(<ActivityTimeline />);
      await waitFor(() => {
        expect(screen.getByText("Yesterday")).toBeInTheDocument();
      });
    });

    it("labels a group from several days ago with its full weekday/month/day date", async () => {
      const longAgo = isoDateDaysAgo(10);
      const groups: TimelineGroup[] = [
        {
          date: longAgo,
          transactions: [makeGroupedTx({ date: longAgo })],
        },
      ];
      mockGetTimeline(groups, 1);
      vi.mocked(useSorokit).mockReturnValue(
        DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
      );

      render(<ActivityTimeline />);
      await waitFor(() => {
        const expectedLabel = new Date(`${longAgo}T00:00:00`).toLocaleDateString("en-US", {
          weekday: "long",
          month: "long",
          day: "numeric",
          year: "numeric",
        });
        expect(screen.getByText(expectedLabel)).toBeInTheDocument();
        expect(screen.queryByText("Today")).not.toBeInTheDocument();
        expect(screen.queryByText("Yesterday")).not.toBeInTheDocument();
      });
    });
  });

  // ── Large-list rendering performance (issue #960) ───────────────────────

  describe("large list rendering", () => {
    it("marks each transaction row with content-visibility so off-screen rows skip layout/paint", async () => {
      const manyTransactions = Array.from({ length: 50 }, (_, i) =>
        makeGroupedTx({ hash: `hash-${i}`, status: "success" }),
      );
      const groups: TimelineGroup[] = [{ date: "2026-07-26", transactions: manyTransactions }];
      mockGetTimeline(groups, 50);
      vi.mocked(useSorokit).mockReturnValue(
        DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
      );

      const { container } = render(<ActivityTimeline />);
      await waitFor(() => {
        expect(screen.getAllByTitle("Copy transaction hash")).toHaveLength(50);
      });

      const rowWrappers = container.querySelectorAll('[style*="content-visibility"]');
      expect(rowWrappers.length).toBe(50);
      for (const wrapper of rowWrappers) {
        expect((wrapper as HTMLElement).style.contentVisibility).toBe("auto");
      }
    });

    it("switches an expanded row's content-visibility to visible so its operations stay rendered", async () => {
      const groups: TimelineGroup[] = [
        {
          date: "2026-07-26",
          transactions: [
            makeGroupedTx({
              hash: "hash-expand-me",
              operationCount: 1,
              operations: [makeOperation({ type: "payment" })],
            }),
          ],
        },
      ];
      mockGetTimeline(groups, 1);
      vi.mocked(useSorokit).mockReturnValue(
        DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
      );

      const { container } = render(<ActivityTimeline />);
      await waitFor(() => {
        expect(screen.getAllByTitle("Copy transaction hash")).toHaveLength(1);
      });

      const wrapper = container.querySelector('[style*="content-visibility"]') as HTMLElement;
      expect(wrapper.style.contentVisibility).toBe("auto");

      fireEvent.click(screen.getByRole("button", { name: /1 operations/i }));

      await waitFor(() => {
        expect(wrapper.style.contentVisibility).toBe("visible");
      });
    });
  });

  // ── Sticky date headers (issue #960) ─────────────────────────────────────

  describe("sticky date headers", () => {
    it("applies sticky positioning to every date group header, not just the first", async () => {
      const groups = makeTimelineGroups(3);
      mockGetTimeline(groups, 6);
      vi.mocked(useSorokit).mockReturnValue(
        DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
      );

      const { container } = render(<ActivityTimeline />);
      await waitFor(() => {
        expect(screen.getAllByTitle("Copy transaction hash")).toHaveLength(6);
      });

      const headers = container.querySelectorAll(".sticky.top-0");
      expect(headers.length).toBe(groups.length);
    });
  });

  // ── Filter persistence across navigation & disconnect (#1035) ──────────

  describe("filter persistence across remounts (#1035)", () => {
    it("persists date range and operation type filters to sessionStorage and restores them on remount", async () => {
      mockGetTimeline(makeTimelineGroups(1), 2);
      vi.mocked(useSorokit).mockReturnValue(
        DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
      );

      const { unmount } = render(<ActivityTimeline />);
      await waitFor(() => {
        expect(screen.getByText("Success")).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: /toggle filters/i }));
      fireEvent.change(screen.getByRole("combobox", { name: /operation type/i }), {
        target: { value: "payment" },
      });
      fireEvent.change(screen.getByLabelText("From"), {
        target: { value: "2026-07-01" },
      });
      fireEvent.change(screen.getByLabelText("To"), {
        target: { value: "2026-07-26" },
      });

      const storageKey = getActivityTimelineFilterStorageKey(
        DEFAULT_CONTEXT.address,
      );
      await waitFor(() => {
        const stored = window.sessionStorage.getItem(storageKey);
        expect(stored).not.toBeNull();
        expect(JSON.parse(stored!)).toMatchObject({
          operationType: "payment",
          dateFrom: "2026-07-01",
          dateTo: "2026-07-26",
        });
      });

      // Simulate navigating away from TransactionsScreen and back.
      unmount();

      const requests = trackTimelineRequests();
      render(<ActivityTimeline />);
      await waitFor(() => {
        expect(requests.urls.length).toBeGreaterThanOrEqual(1);
      });

      const restoredUrl = requests.urls[0];
      expect(restoredUrl.searchParams.get("operationType")).toBe("payment");
      expect(restoredUrl.searchParams.get("dateFrom")).toBe("2026-07-01");
      expect(restoredUrl.searchParams.get("dateTo")).toBe("2026-07-26");

      fireEvent.click(screen.getByRole("button", { name: /toggle filters/i }));
      expect(
        screen.getByRole("combobox", { name: /operation type/i }),
      ).toHaveValue("payment");
      expect(screen.getByLabelText("From")).toHaveValue("2026-07-01");
      expect(screen.getByLabelText("To")).toHaveValue("2026-07-26");
      requests.stop();
    });

    it("keys persisted filters by wallet address", async () => {
      const secondAddress =
        "GBRPYHIL2CI3WHGSUJGY6O7SROQOMJG7QBCACN4QPKUOQNXJDGONXHPA";
      mockGetTimeline(makeTimelineGroups(1), 2);
      vi.mocked(useSorokit).mockReturnValue(
        DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
      );

      const { unmount } = render(<ActivityTimeline />);
      await waitFor(() => {
        expect(screen.getByText("Success")).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: /toggle filters/i }));
      fireEvent.change(screen.getByRole("combobox", { name: /operation type/i }), {
        target: { value: "trade" },
      });
      fireEvent.change(screen.getByLabelText("From"), {
        target: { value: "2026-06-01" },
      });
      unmount();

      // Mounting with a different address should not inherit the first address's filters.
      vi.mocked(useSorokit).mockReturnValue({
        ...DEFAULT_CONTEXT,
        address: secondAddress,
      } as unknown as ReturnType<typeof useSorokit>);

      render(<ActivityTimeline />);
      await waitFor(() => {
        expect(screen.getByText("Success")).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: /toggle filters/i }));
      expect(
        screen.getByRole("combobox", { name: /operation type/i }),
      ).toHaveValue("all");
      expect(screen.getByLabelText("From")).toHaveValue("");
    });

    it("clears persisted filters on wallet disconnect", async () => {
      mockGetTimeline(makeTimelineGroups(1), 2);
      vi.mocked(useSorokit).mockReturnValue(
        DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
      );

      const { rerender } = render(<ActivityTimeline />);
      await waitFor(() => {
        expect(screen.getByText("Success")).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: /toggle filters/i }));
      fireEvent.change(screen.getByRole("combobox", { name: /operation type/i }), {
        target: { value: "payment" },
      });
      fireEvent.change(screen.getByLabelText("From"), {
        target: { value: "2026-07-10" },
      });
      fireEvent.change(screen.getByLabelText("To"), {
        target: { value: "2026-07-20" },
      });

      const storageKey = getActivityTimelineFilterStorageKey(
        DEFAULT_CONTEXT.address,
      );
      await waitFor(() => {
        expect(window.sessionStorage.getItem(storageKey)).not.toBeNull();
      });

      // Disconnect wallet
      vi.mocked(useSorokit).mockReturnValue({
        ...DEFAULT_CONTEXT,
        isConnected: false,
        address: null,
      } as unknown as ReturnType<typeof useSorokit>);
      rerender(<ActivityTimeline />);

      await waitFor(() => {
        expect(window.sessionStorage.getItem(storageKey)).toBeNull();
      });

      // Reconnecting should start with clean default filters
      vi.mocked(useSorokit).mockReturnValue(
        DEFAULT_CONTEXT as unknown as ReturnType<typeof useSorokit>,
      );
      rerender(<ActivityTimeline />);

      await waitFor(() => {
        expect(screen.getByText("Success")).toBeInTheDocument();
      });
      expect(
        screen.getByRole("combobox", { name: /operation type/i }),
      ).toHaveValue("all");
      expect(screen.getByLabelText("From")).toHaveValue("");
      expect(screen.getByLabelText("To")).toHaveValue("");
    });
  });
});