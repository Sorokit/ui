import { act,fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach,describe, expect, it, vi } from "vitest";

import type { ContractEvent,SorokitClient } from "@/lib/client";
import { getClient } from "@/lib/client";

import { ContractEventFeed } from "./ContractEventFeed";

vi.mock("@/lib/client", () => ({
  getClient: vi.fn(),
}));

// Issue #442 / context refactor: the components read their client from
// SorokitContext, so the hook is routed at the same `getClient` mock every test
// below configures. Without this the mocked client never reaches the component.
vi.mock("@/context/useSorokit", async () => {
  const { getClient } = await import("@/lib/client");
  return {
    useSorokit: () => ({
      client: getClient(),
      isConnected: true,
      address: "GTEST",
    }),
  };
});


const CONTRACT_ID = "CAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWNA";
const FROM_LEDGER_STORAGE_PREFIX = "sorokit:contract-event-feed:fromLedger:";

const MOCK_EVENT: ContractEvent = {
  id: "evt-1",
  type: "transfer",
  ledger: 123456,
  topics: ["GA...from", "GB...to"],
  value: { amount: 100 },
  createdAt: new Date("2024-01-01T12:00:00Z").toISOString(),
};

function mockGetEvents(result: { data: ContractEvent[] | null; error: string | null }) {
  vi.mocked(getClient).mockReturnValue({
    soroban: {
      getEvents: vi.fn().mockResolvedValue(result),
    },
  } as unknown as SorokitClient);
}

const mockCreateObjectURL = vi.fn(() => "blob:mock");
const mockRevokeObjectURL = vi.fn();
URL.createObjectURL = mockCreateObjectURL;
URL.revokeObjectURL = mockRevokeObjectURL;

describe("ContractEventFeed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // Issue #732: fromLedger persistence uses sessionStorage, which otherwise
    // leaks the last-seen ledger from one test's CONTRACT_ID into the next.
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows loading skeleton on initial load", () => {
    vi.mocked(getClient).mockReturnValue({
      soroban: {
        getEvents: vi.fn().mockReturnValue(new Promise(() => {})),
      },
    } as unknown as SorokitClient);

    const { container } = render(
      <ContractEventFeed contractId={CONTRACT_ID} />,
    );
    act(() => { vi.advanceTimersByTime(0); });
    expect(container.querySelector(".animate-pulse")).toBeInTheDocument();
  });

  it("renders events after loading", async () => {
    mockGetEvents({ data: [MOCK_EVENT], error: null });

    render(<ContractEventFeed contractId={CONTRACT_ID} />);
    act(() => { vi.advanceTimersByTime(0); });

    await waitFor(() => {
      expect(screen.getByText("transfer")).toBeInTheDocument();
    });
  });

  it("fetches events on mount with the contractId and the default limit", async () => {
    const getEvents = vi.fn().mockResolvedValue({ data: [MOCK_EVENT], error: null });
    vi.mocked(getClient).mockReturnValue({
      soroban: { getEvents },
    } as unknown as SorokitClient);

    render(<ContractEventFeed contractId={CONTRACT_ID} />);
    act(() => { vi.advanceTimersByTime(0); });

    await waitFor(() => {
      expect(getEvents).toHaveBeenCalledWith(CONTRACT_ID, 10, undefined);
    });
    expect(getEvents).toHaveBeenCalledTimes(1);
  });

  it("renders 'No events found' when the events array is empty", async () => {
    mockGetEvents({ data: [], error: null });

    render(<ContractEventFeed contractId={CONTRACT_ID} />);
    act(() => { vi.advanceTimersByTime(0); });

    await waitFor(() => {
      expect(screen.getByText("No events found")).toBeInTheDocument();
    });
  });

  it("renders an error message when getEvents returns an error", async () => {
    mockGetEvents({ data: null, error: "Contract not found" });

    render(<ContractEventFeed contractId={CONTRACT_ID} />);
    act(() => { vi.advanceTimersByTime(0); });

    await waitFor(() => {
      expect(screen.getByText("Contract not found")).toBeInTheDocument();
    });
  });

  it("starts polling when pollInterval > 0 and live is true", async () => {
    const getEvents = vi.fn().mockResolvedValue({ data: [], error: null });
    vi.mocked(getClient).mockReturnValue({
      soroban: { getEvents },
    } as unknown as SorokitClient);

    render(<ContractEventFeed contractId={CONTRACT_ID} pollInterval={500} />);

    // Initial load
    act(() => { vi.advanceTimersByTime(0); });
    await waitFor(() => expect(getEvents).toHaveBeenCalledTimes(1));

    // Advance past one poll interval
    act(() => { vi.advanceTimersByTime(500); });
    await waitFor(() => expect(getEvents).toHaveBeenCalledTimes(2));
  });

  it("stops polling when the Live/Paused toggle is clicked", async () => {
    const getEvents = vi.fn().mockResolvedValue({ data: [], error: null });
    vi.mocked(getClient).mockReturnValue({
      soroban: { getEvents },
    } as unknown as SorokitClient);

    render(<ContractEventFeed contractId={CONTRACT_ID} pollInterval={500} />);
    act(() => { vi.advanceTimersByTime(0); });
    await waitFor(() => expect(getEvents).toHaveBeenCalledTimes(1));

    // Toggle to Paused
    fireEvent.click(screen.getByRole("button", { name: /live/i }));
    const callsAfterPause = getEvents.mock.calls.length;

    // Advance well past interval — no new calls should happen
    act(() => { vi.advanceTimersByTime(1500); });
    expect(getEvents).toHaveBeenCalledTimes(callsAfterPause);
  });

  it("restarts polling when the Live/Paused toggle is turned back on", async () => {
    const getEvents = vi.fn().mockResolvedValue({ data: [], error: null });
    vi.mocked(getClient).mockReturnValue({
      soroban: { getEvents },
    } as unknown as SorokitClient);

    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe = vi.fn();
        disconnect = vi.fn();
        unobserve = vi.fn();
      },
    );

    render(<ContractEventFeed contractId={CONTRACT_ID} pollInterval={500} />);
    act(() => { vi.advanceTimersByTime(0); });
    await waitFor(() => expect(getEvents).toHaveBeenCalledTimes(1));

    // Pause polling.
    fireEvent.click(screen.getByRole("button", { name: /live/i }));
    const callsAfterPause = getEvents.mock.calls.length;

    act(() => { vi.advanceTimersByTime(1500); });
    expect(getEvents).toHaveBeenCalledTimes(callsAfterPause);

    // Resume polling — a fresh interval starts, so one more call fires per
    // poll interval.
    fireEvent.click(screen.getByRole("button", { name: /paused/i }));
    act(() => { vi.advanceTimersByTime(500); });
    expect(getEvents).toHaveBeenCalledTimes(callsAfterPause + 1);

    act(() => { vi.advanceTimersByTime(500); });
    expect(getEvents).toHaveBeenCalledTimes(callsAfterPause + 2);
  });

  it("triggers a new load when contractId changes", async () => {
    const getEvents = vi.fn().mockResolvedValue({ data: [], error: null });
    vi.mocked(getClient).mockReturnValue({
      soroban: { getEvents },
    } as unknown as SorokitClient);

    const { rerender } = render(
      <ContractEventFeed contractId={CONTRACT_ID} />,
    );
    act(() => { vi.advanceTimersByTime(0); });
    await waitFor(() => expect(getEvents).toHaveBeenCalledTimes(1));

    const NEW_ID = "CBBBB4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWNA";
    rerender(<ContractEventFeed contractId={NEW_ID} />);
    act(() => { vi.advanceTimersByTime(0); });

    await waitFor(() => {
      expect(getEvents).toHaveBeenCalledTimes(2);
      expect(getEvents).toHaveBeenLastCalledWith(NEW_ID, 10, undefined);
    });
  });

  // ── Accessibility (#120) ──────────────────────────────────────────────────
  describe("accessibility", () => {
    it("reflects polling state on the Live/Paused toggle via aria-pressed", async () => {
      const getEvents = vi.fn().mockResolvedValue({ data: [], error: null });
      vi.mocked(getClient).mockReturnValue({
        soroban: { getEvents },
      } as unknown as SorokitClient);

      render(<ContractEventFeed contractId={CONTRACT_ID} pollInterval={500} />);
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() => expect(getEvents).toHaveBeenCalledTimes(1));

      const toggle = screen.getByRole("button", { name: /live/i });
      // Live while polling…
      expect(toggle).toHaveAttribute("aria-pressed", "true");

      // …and Paused after toggling off.
      fireEvent.click(toggle);
      expect(
        screen.getByRole("button", { name: /paused/i }),
      ).toHaveAttribute("aria-pressed", "false");
    });

    it("announces new events through a polite live region", async () => {
      const getEvents = vi.fn().mockResolvedValue({ data: [MOCK_EVENT], error: null });
      vi.mocked(getClient).mockReturnValue({
        soroban: { getEvents },
      } as unknown as SorokitClient);

      const { container } = render(
        <ContractEventFeed contractId={CONTRACT_ID} />,
      );
      act(() => { vi.advanceTimersByTime(0); });

      await waitFor(() =>
        expect(container.querySelector('[aria-live="polite"]')).toBeInTheDocument(),
      );
    });
  });

  // ── Event type filtering (#263) ───────────────────────────────────────────
  describe("event type filtering", () => {
    const MULTI_TYPE_EVENTS: ContractEvent[] = [
      { ...MOCK_EVENT, id: "evt-transfer", type: "transfer" },
      { ...MOCK_EVENT, id: "evt-mint", type: "mint" },
      { ...MOCK_EVENT, id: "evt-burn", type: "burn" },
    ];

    it("renders a toggle button per distinct event type present in the feed", async () => {
      mockGetEvents({ data: MULTI_TYPE_EVENTS, error: null });
      render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });

      await waitFor(() => {
        expect(screen.getByRole("button", { name: /transfer \(1\)/i })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /mint \(1\)/i })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /burn \(1\)/i })).toBeInTheDocument();
      });
    });

    it("shows every type as active by default", async () => {
      mockGetEvents({ data: MULTI_TYPE_EVENTS, error: null });
      render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });

      await waitFor(() => {
        expect(screen.getByRole("button", { name: /transfer \(1\)/i })).toHaveAttribute(
          "aria-pressed",
          "true",
        );
      });
    });

    it("filters the displayed events when a type toggle is clicked", async () => {
      mockGetEvents({ data: MULTI_TYPE_EVENTS, error: null });
      render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() => screen.getByRole("button", { name: /transfer \(1\)/i }));

      // Turn off "mint" and "burn", leaving only "transfer" events visible.
      fireEvent.click(screen.getByRole("button", { name: /mint \(1\)/i }));
      fireEvent.click(screen.getByRole("button", { name: /burn \(1\)/i }));

      expect(screen.getAllByText("transfer")).toHaveLength(1);
      expect(screen.queryByText("mint")).not.toBeInTheDocument();
      expect(screen.queryByText("burn")).not.toBeInTheDocument();
    });

    it("re-enables a type when its toggle is clicked again", async () => {
      mockGetEvents({ data: MULTI_TYPE_EVENTS, error: null });
      render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() => screen.getByRole("button", { name: /mint \(1\)/i }));

      const mintToggle = screen.getByRole("button", { name: /mint \(1\)/i });
      fireEvent.click(mintToggle);
      expect(screen.queryByText("mint")).not.toBeInTheDocument();

      fireEvent.click(mintToggle);
      expect(screen.getByText("mint")).toBeInTheDocument();
    });

    it("shows a 'no events match' message when every type is filtered out", async () => {
      mockGetEvents({ data: MULTI_TYPE_EVENTS, error: null });
      render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() => screen.getByRole("button", { name: /transfer \(1\)/i }));

      fireEvent.click(screen.getByRole("button", { name: /transfer \(1\)/i }));
      fireEvent.click(screen.getByRole("button", { name: /mint \(1\)/i }));
      fireEvent.click(screen.getByRole("button", { name: /burn \(1\)/i }));

      expect(
        screen.getByText("No events match the selected filters"),
      ).toBeInTheDocument();
    });

    it("respects the filterTypes prop as the initial active set", async () => {
      mockGetEvents({ data: MULTI_TYPE_EVENTS, error: null });
      render(
        <ContractEventFeed contractId={CONTRACT_ID} filterTypes={["transfer"]} />,
      );
      act(() => { vi.advanceTimersByTime(0); });

      await waitFor(() => {
        expect(screen.getByText("transfer")).toBeInTheDocument();
      });
      expect(screen.queryByText("mint")).not.toBeInTheDocument();
      expect(screen.queryByText("burn")).not.toBeInTheDocument();
    });
  });

  // ── Event value truncation (#263) ─────────────────────────────────────────
  describe("event value truncation", () => {
    function eventWithValue(value: unknown): ContractEvent {
      return { ...MOCK_EVENT, id: "evt-value", value };
    }

    it("renders short values without a Show more toggle", async () => {
      mockGetEvents({ data: [eventWithValue({ a: 1 })], error: null });
      render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });

      await waitFor(() => {
        expect(screen.getByText(/"a": 1/)).toBeInTheDocument();
      });
      expect(screen.queryByRole("button", { name: /show more/i })).not.toBeInTheDocument();
    });

    it("truncates values exceeding maxValueLength and shows a 'Show more' toggle", async () => {
      const longValue = { data: "x".repeat(300) };
      mockGetEvents({ data: [eventWithValue(longValue)], error: null });
      render(<ContractEventFeed contractId={CONTRACT_ID} maxValueLength={50} />);
      act(() => { vi.advanceTimersByTime(0); });

      await waitFor(() => {
        expect(screen.getByRole("button", { name: /show more/i })).toBeInTheDocument();
      });
      const fullJson = JSON.stringify(longValue, null, 2);
      expect(screen.queryByText(fullJson)).not.toBeInTheDocument();
    });

    it("expands to the full value when 'Show more' is clicked, then collapses on 'Show less'", async () => {
      const longValue = { data: "y".repeat(300) };
      mockGetEvents({ data: [eventWithValue(longValue)], error: null });
      render(<ContractEventFeed contractId={CONTRACT_ID} maxValueLength={50} />);
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() => screen.getByRole("button", { name: /show more/i }));

      fireEvent.click(screen.getByRole("button", { name: /show more/i }));
      const pre = document.querySelector("pre");
      expect(pre?.textContent).toBe(JSON.stringify(longValue, null, 2));
      expect(screen.getByRole("button", { name: /show less/i })).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /show less/i }));
      expect(screen.getByRole("button", { name: /show more/i })).toBeInTheDocument();
    });

    it("defaults maxValueLength to 200 characters", async () => {
      const value = { data: "z".repeat(180) };
      mockGetEvents({ data: [eventWithValue(value)], error: null });
      render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });

      // JSON.stringify(value, null, 2) is under 200 chars, so no toggle should appear.
      await waitFor(() => {
        expect(screen.getByText(/"data"/)).toBeInTheDocument();
      });
      expect(screen.queryByRole("button", { name: /show more/i })).not.toBeInTheDocument();
    });
  });

  // ── Last-updated relative timestamp (#263) ────────────────────────────────
  describe("last-updated timestamp", () => {
    it("does not show a timestamp when polling is disabled", async () => {
      mockGetEvents({ data: [], error: null });
      render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });

      await waitFor(() => screen.getByText("No events found"));
      expect(screen.queryByText(/updated/i)).not.toBeInTheDocument();
    });

    it("shows 'Updated just now' immediately after a poll while live", async () => {
      mockGetEvents({ data: [], error: null });
      render(<ContractEventFeed contractId={CONTRACT_ID} pollInterval={5000} />);
      act(() => { vi.advanceTimersByTime(0); });

      await waitFor(() => {
        expect(screen.getByText("Updated just now")).toBeInTheDocument();
      });
    });

    it("updates the relative time string once a second while polling", async () => {
      mockGetEvents({ data: [], error: null });
      render(<ContractEventFeed contractId={CONTRACT_ID} pollInterval={60_000} />);
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() => screen.getByText("Updated just now"));

      act(() => { vi.advanceTimersByTime(12_000); });
      await waitFor(() => {
        expect(screen.getByText("Updated 12s ago")).toBeInTheDocument();
      });

      act(() => { vi.advanceTimersByTime(120_000); });
      await waitFor(() => {
        expect(screen.getByText(/Updated \dm ago/)).toBeInTheDocument();
      });
    });

    it("hides the last-updated timestamp once paused", async () => {
      mockGetEvents({ data: [], error: null });
      render(<ContractEventFeed contractId={CONTRACT_ID} pollInterval={60_000} />);
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() => screen.getByText("Updated just now"));

      fireEvent.click(screen.getByRole("button", { name: /live/i }));
      expect(screen.queryByText(/updated/i)).not.toBeInTheDocument();

      act(() => { vi.advanceTimersByTime(30_000); });
      expect(screen.queryByText(/updated/i)).not.toBeInTheDocument();
    });
  });

  describe("JSON export (#352)", () => {
    it("is disabled when there are no events", async () => {
      mockGetEvents({ data: [], error: null });
      render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });

      await waitFor(() => {
        expect(screen.getByRole("button", { name: /export/i })).toBeDisabled();
      });
    });

    it("exports a blob containing the exact events JSON", async () => {
      mockGetEvents({ data: [MOCK_EVENT], error: null });
      render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() => screen.getByText("transfer"));

      fireEvent.click(screen.getByRole("button", { name: /export/i }));

      expect(mockCreateObjectURL).toHaveBeenCalledTimes(1);
      const blob = mockCreateObjectURL.mock.calls[0]![0] as Blob;
      expect(blob.type).toBe("application/json");
      const text = await blob.text();
      expect(JSON.parse(text)).toEqual([MOCK_EVENT]);
      expect(mockRevokeObjectURL).toHaveBeenCalledWith("blob:mock");
    });

    it("names the downloaded file after the contract ID", async () => {
      mockGetEvents({ data: [MOCK_EVENT], error: null });
      render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() => screen.getByText("transfer"));

      let downloadName: string | null = null;
      const clickSpy = vi
        .spyOn(HTMLAnchorElement.prototype, "click")
        .mockImplementation(function (this: HTMLAnchorElement) {
          downloadName = this.download;
        });

      fireEvent.click(screen.getByRole("button", { name: /export/i }));

      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(downloadName).toBe(`contract-events-${CONTRACT_ID}.json`);
      clickSpy.mockRestore();
    });
  });

  describe("topic copy (#352)", () => {
    beforeEach(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: vi.fn().mockResolvedValue(undefined) },
      });
    });

    it("copies the exact topic value to the clipboard when its copy button is clicked", async () => {
      mockGetEvents({ data: [MOCK_EVENT], error: null });
      render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() => screen.getByText("GA...from"));

      const copyButtons = screen.getAllByTitle("Copy topic");
      await act(async () => {
        fireEvent.click(copyButtons[0]!);
      });

      expect(navigator.clipboard.writeText).toHaveBeenCalledWith("GA...from");
    });

    it("copies each topic independently by its own button", async () => {
      mockGetEvents({ data: [MOCK_EVENT], error: null });
      render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() => screen.getByText("GB...to"));

      const copyButtons = screen.getAllByTitle("Copy topic");
      expect(copyButtons).toHaveLength(2);

      await act(async () => {
        fireEvent.click(copyButtons[1]!);
      });
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith("GB...to");
      expect(navigator.clipboard.writeText).not.toHaveBeenCalledWith("GA...from");
    });

    it("does not toggle event-row interactions when the copy button is clicked", async () => {
      mockGetEvents({ data: [MOCK_EVENT], error: null });
      render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() => screen.getByText("GA...from"));

      // handleCopy calls stopPropagation(); clicking it must not throw or
      // bubble into unrelated row-level click handlers.
      await act(async () => {
        fireEvent.click(screen.getAllByTitle("Copy topic")[0]!);
      });
    });
  });

  describe("fromLedger prop (#352)", () => {
    it("passes fromLedger through to getEvents", async () => {
      const getEvents = vi.fn().mockResolvedValue({ data: [], error: null });
      vi.mocked(getClient).mockReturnValue({
        soroban: { getEvents },
      } as unknown as SorokitClient);

      render(<ContractEventFeed contractId={CONTRACT_ID} fromLedger={987654} />);
      act(() => { vi.advanceTimersByTime(0); });

      await waitFor(() => {
        expect(getEvents).toHaveBeenCalledWith(CONTRACT_ID, 10, 987654);
      });
    });

    it("passes undefined for fromLedger when not provided", async () => {
      const getEvents = vi.fn().mockResolvedValue({ data: [], error: null });
      vi.mocked(getClient).mockReturnValue({
        soroban: { getEvents },
      } as unknown as SorokitClient);

      render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });

      await waitFor(() => {
        expect(getEvents).toHaveBeenCalledWith(CONTRACT_ID, 10, undefined);
      });
    });

    it("re-fetches when fromLedger changes", async () => {
      const getEvents = vi.fn().mockResolvedValue({ data: [], error: null });
      vi.mocked(getClient).mockReturnValue({
        soroban: { getEvents },
      } as unknown as SorokitClient);

      const { rerender } = render(
        <ContractEventFeed contractId={CONTRACT_ID} fromLedger={100} />,
      );
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() => expect(getEvents).toHaveBeenCalledWith(CONTRACT_ID, 10, 100));

      rerender(<ContractEventFeed contractId={CONTRACT_ID} fromLedger={200} />);
      act(() => { vi.advanceTimersByTime(0); });

      await waitFor(() => {
        expect(getEvents).toHaveBeenCalledWith(CONTRACT_ID, 10, 200);
      });
    });
  });

  // ── fromLedger persists across unmount/remount (#732) ─────────────────────
  describe("fromLedger persistence across remount (#732)", () => {
    it("resumes from the last-seen ledger instead of the prop default after an unmount/remount", async () => {
      const getEvents = vi.fn().mockResolvedValue({ data: [MOCK_EVENT], error: null });
      vi.mocked(getClient).mockReturnValue({
        soroban: { getEvents },
      } as unknown as SorokitClient);

      const { unmount } = render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() =>
        expect(getEvents).toHaveBeenCalledWith(CONTRACT_ID, 10, undefined),
      );

      unmount();

      render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });

      await waitFor(() => {
        expect(getEvents).toHaveBeenLastCalledWith(
          CONTRACT_ID,
          10,
          MOCK_EVENT.ledger + 1,
        );
      });
    });

    it("persists the next ledger under the contract-specific sessionStorage key", async () => {
      mockGetEvents({ data: [MOCK_EVENT], error: null });

      render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });

      await waitFor(() =>
        expect(
          window.sessionStorage.getItem(
            `${FROM_LEDGER_STORAGE_PREFIX}${CONTRACT_ID}`,
          ),
        ).toBe(String(MOCK_EVENT.ledger + 1)),
      );
    });

    it("removes the persisted ledger for the previous contract when contractId changes", async () => {
      mockGetEvents({ data: [MOCK_EVENT], error: null });

      const { rerender } = render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() =>
        expect(
          window.sessionStorage.getItem(
            `${FROM_LEDGER_STORAGE_PREFIX}${CONTRACT_ID}`,
          ),
        ).not.toBeNull(),
      );

      const OTHER_ID = "CBBBB4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWNA";
      // Keep the new contract's fetch pending so no state update lands after
      // the assertion below; the assertion only concerns the old key.
      vi.mocked(getClient).mockReturnValue({
        soroban: { getEvents: vi.fn().mockReturnValue(new Promise(() => {})) },
      } as unknown as SorokitClient);
      rerender(<ContractEventFeed contractId={OTHER_ID} />);
      act(() => { vi.advanceTimersByTime(0); });

      expect(
        window.sessionStorage.getItem(
          `${FROM_LEDGER_STORAGE_PREFIX}${CONTRACT_ID}`,
        ),
      ).toBeNull();
    });

    it("ignores a corrupted persisted ledger instead of passing NaN to getEvents", async () => {
      window.sessionStorage.setItem(
        `${FROM_LEDGER_STORAGE_PREFIX}${CONTRACT_ID}`,
        "not-a-number",
      );
      const getEvents = vi.fn().mockResolvedValue({ data: [], error: null });
      vi.mocked(getClient).mockReturnValue({
        soroban: { getEvents },
      } as unknown as SorokitClient);

      render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });

      await waitFor(() => {
        expect(getEvents).toHaveBeenCalledWith(CONTRACT_ID, 10, undefined);
      });
    });

    it("keeps resuming across further remounts as later events raise the persisted ledger", async () => {
      const laterEvent = { ...MOCK_EVENT, id: "evt-2", ledger: MOCK_EVENT.ledger + 50 };
      const getEvents = vi.fn().mockResolvedValue({ data: [laterEvent], error: null });
      vi.mocked(getClient).mockReturnValue({
        soroban: { getEvents },
      } as unknown as SorokitClient);

      const { unmount } = render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() =>
        expect(getEvents).toHaveBeenCalledWith(CONTRACT_ID, 10, undefined),
      );
      unmount();

      const { unmount: unmount2 } = render(
        <ContractEventFeed contractId={CONTRACT_ID} />,
      );
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() =>
        expect(getEvents).toHaveBeenLastCalledWith(
          CONTRACT_ID,
          10,
          laterEvent.ledger + 1,
        ),
      );
      unmount2();
    });

    it("clears the persisted ledger when contractId changes, so a later remount for the original contract starts fresh", async () => {
      const getEvents = vi.fn().mockResolvedValue({ data: [MOCK_EVENT], error: null });
      vi.mocked(getClient).mockReturnValue({
        soroban: { getEvents },
      } as unknown as SorokitClient);

      const { rerender, unmount } = render(
        <ContractEventFeed contractId={CONTRACT_ID} />,
      );
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() =>
        expect(getEvents).toHaveBeenCalledWith(CONTRACT_ID, 10, undefined),
      );

      const OTHER_ID = "CBBBB4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWNA";
      rerender(<ContractEventFeed contractId={OTHER_ID} />);
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() =>
        expect(getEvents).toHaveBeenLastCalledWith(OTHER_ID, 10, undefined),
      );

      unmount();

      render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });

      await waitFor(() => {
        expect(getEvents).toHaveBeenLastCalledWith(CONTRACT_ID, 10, undefined);
      });
    });

    it("an explicit fromLedger prop still overrides a persisted ledger after remount", async () => {
      const getEvents = vi.fn().mockResolvedValue({ data: [MOCK_EVENT], error: null });
      vi.mocked(getClient).mockReturnValue({
        soroban: { getEvents },
      } as unknown as SorokitClient);

      const { unmount } = render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() =>
        expect(getEvents).toHaveBeenCalledWith(CONTRACT_ID, 10, undefined),
      );
      unmount();

      render(<ContractEventFeed contractId={CONTRACT_ID} fromLedger={5} />);
      act(() => { vi.advanceTimersByTime(0); });

      await waitFor(() => {
        expect(getEvents).toHaveBeenLastCalledWith(CONTRACT_ID, 10, 5);
      });
    });
  });

  describe("stale events and loading recovery", () => {
    const OTHER_CONTRACT_ID =
      "CBBZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWNB";

    it("clears the previous contract's events when contractId changes", async () => {
      mockGetEvents({ data: [MOCK_EVENT], error: null });

      const { rerender } = render(
        <ContractEventFeed contractId={CONTRACT_ID} />,
      );
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() => expect(screen.getByText("transfer")).toBeInTheDocument());

      // New contract's fetch never settles, so anything still on screen can
      // only be left over from the previous contract.
      vi.mocked(getClient).mockReturnValue({
        soroban: {
          getEvents: vi.fn().mockReturnValue(new Promise(() => {})),
        },
      } as unknown as SorokitClient);

      rerender(<ContractEventFeed contractId={OTHER_CONTRACT_ID} />);

      expect(screen.queryByText("transfer")).not.toBeInTheDocument();
    });

    it("does not keep stale events when the new contract's fetch errors", async () => {
      mockGetEvents({ data: [MOCK_EVENT], error: null });

      const { rerender } = render(
        <ContractEventFeed contractId={CONTRACT_ID} />,
      );
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() => expect(screen.getByText("transfer")).toBeInTheDocument());

      mockGetEvents({ data: null, error: "RPC unavailable" });
      rerender(<ContractEventFeed contractId={OTHER_CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });

      await waitFor(() =>
        expect(screen.getByText("RPC unavailable")).toBeInTheDocument(),
      );
      expect(screen.queryByText("transfer")).not.toBeInTheDocument();
    });

    it("returns loading to false after getEvents reports an error", async () => {
      mockGetEvents({ data: null, error: "RPC unavailable" });

      const { container } = render(
        <ContractEventFeed contractId={CONTRACT_ID} />,
      );
      act(() => { vi.advanceTimersByTime(0); });

      await waitFor(() =>
        expect(screen.getByText("RPC unavailable")).toBeInTheDocument(),
      );
      // The skeleton is gone, so loading settled rather than sticking on.
      expect(container.querySelector(".animate-pulse")).not.toBeInTheDocument();
    });

    it("returns loading to false after getEvents rejects", async () => {
      vi.mocked(getClient).mockReturnValue({
        soroban: {
          getEvents: vi.fn().mockRejectedValue(new Error("network down")),
        },
      } as unknown as SorokitClient);

      const { container } = render(
        <ContractEventFeed contractId={CONTRACT_ID} />,
      );
      act(() => { vi.advanceTimersByTime(0); });

      await waitFor(() =>
        expect(container.querySelector(".animate-pulse")).not.toBeInTheDocument(),
      );
    });
  });

  // ── Polling stale-closure regression (#582) ──────────────────────────────
  // The polling interval used to close over the `load` instance captured when
  // the effect first ran, so changing the `contractId` prop kept polling the
  // OLD contract. These tests pin the fixed behaviour: the interval restarts
  // with the current contractId.
  describe("polling contractId switching (#582)", () => {
    const NEW_ID =
      "CBBBB4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWNA";

    it("restarts polling for the new contractId after the prop changes", async () => {
      const getEvents = vi.fn().mockResolvedValue({ data: [], error: null });
      vi.mocked(getClient).mockReturnValue({
        soroban: { getEvents },
      } as unknown as SorokitClient);

      const { rerender } = render(
        <ContractEventFeed contractId={CONTRACT_ID} pollInterval={500} />,
      );
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() => expect(getEvents).toHaveBeenCalledTimes(1));
      expect(getEvents).toHaveBeenLastCalledWith(CONTRACT_ID, 10, undefined);

      rerender(<ContractEventFeed contractId={NEW_ID} pollInterval={500} />);
      act(() => { vi.advanceTimersByTime(0); });

      // The restarted effect loads the new contract immediately, then keeps
      // polling it. Capture the call count here so the stale-closure check
      // only examines calls made *after* the switch.
      await waitFor(() => {
        expect(getEvents).toHaveBeenLastCalledWith(NEW_ID, 10, undefined);
      });
      const callsAfterSwitch = getEvents.mock.calls.length;

      // Advance past one full poll interval. The stale-closure bug (#582)
      // would keep calling with the OLD contractId here; the fixed code must
      // use NEW_ID for every poll after the switch.
      act(() => { vi.advanceTimersByTime(500); });
      await waitFor(() => {
        expect(getEvents.mock.calls.length).toBeGreaterThan(callsAfterSwitch);
      });

      const postSwitchIds = getEvents.mock.calls
        .slice(callsAfterSwitch)
        .map(([id]) => id);
      expect(postSwitchIds).not.toContain(CONTRACT_ID);
      expect(postSwitchIds.every((id) => id === NEW_ID)).toBe(true);
    });

    it("resumes polling for the current contract when Live is toggled back on", async () => {
      const getEvents = vi.fn().mockResolvedValue({ data: [], error: null });
      vi.mocked(getClient).mockReturnValue({
        soroban: { getEvents },
      } as unknown as SorokitClient);

      render(<ContractEventFeed contractId={CONTRACT_ID} pollInterval={500} />);
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() => expect(getEvents).toHaveBeenCalledTimes(1));

      fireEvent.click(screen.getByRole("button", { name: /live/i }));
      const pausedCount = getEvents.mock.calls.length;
      act(() => { vi.advanceTimersByTime(1500); });
      expect(getEvents).toHaveBeenCalledTimes(pausedCount);

      fireEvent.click(screen.getByRole("button", { name: /paused/i }));
      act(() => { vi.advanceTimersByTime(500); });

      await waitFor(() => {
        expect(getEvents).toHaveBeenCalledTimes(pausedCount + 1);
      });
      expect(getEvents).toHaveBeenLastCalledWith(CONTRACT_ID, 10, undefined);
    });
  });
});

// ── Issue #442: stale closures, single mount fetch, runtime poll changes ─────
describe("ContractEventFeed — issue #442", () => {
  const OTHER_ID = "CBBBB4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWNA";

  function mockEvents(getEvents: ReturnType<typeof vi.fn>) {
    vi.mocked(getClient).mockReturnValue({
      soroban: { getEvents },
    } as unknown as SorokitClient);
  }

  function evt(id: string, topic: string): ContractEvent {
    return { ...MOCK_EVENT, id, topics: [topic] };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // Issue #732: fromLedger persistence uses sessionStorage, which otherwise
    // leaks the last-seen ledger from one test's CONTRACT_ID into the next.
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("fires exactly one request on mount, even with polling enabled", async () => {
    const getEvents = vi.fn().mockResolvedValue({ data: [], error: null });
    mockEvents(getEvents);

    render(<ContractEventFeed contractId={CONTRACT_ID} pollInterval={1000} />);
    act(() => {
      vi.advanceTimersByTime(0);
    });

    await waitFor(() => expect(getEvents).toHaveBeenCalledTimes(1));

    // Well short of the first poll — the polling effect must not have fetched.
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(getEvents).toHaveBeenCalledTimes(1);
  });

  it("starts polling when pollInterval goes from 0 to a positive value at runtime", async () => {
    const getEvents = vi.fn().mockResolvedValue({ data: [], error: null });
    mockEvents(getEvents);

    const { rerender } = render(
      <ContractEventFeed contractId={CONTRACT_ID} pollInterval={0} />,
    );
    act(() => {
      vi.advanceTimersByTime(0);
    });
    await waitFor(() => expect(getEvents).toHaveBeenCalledTimes(1));

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(getEvents).toHaveBeenCalledTimes(1);

    rerender(<ContractEventFeed contractId={CONTRACT_ID} pollInterval={1000} />);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    await waitFor(() => expect(getEvents).toHaveBeenCalledTimes(2));
  });

  it("re-arms the timer at the new period when pollInterval changes", async () => {
    const getEvents = vi.fn().mockResolvedValue({ data: [], error: null });
    mockEvents(getEvents);

    const { rerender } = render(
      <ContractEventFeed contractId={CONTRACT_ID} pollInterval={1000} />,
    );
    act(() => {
      vi.advanceTimersByTime(0);
    });
    await waitFor(() => expect(getEvents).toHaveBeenCalledTimes(1));

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    await waitFor(() => expect(getEvents).toHaveBeenCalledTimes(2));

    rerender(<ContractEventFeed contractId={CONTRACT_ID} pollInterval={5000} />);

    // The old 1s timer must be gone…
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(getEvents).toHaveBeenCalledTimes(2);

    // …and the new 5s one armed.
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    await waitFor(() => expect(getEvents).toHaveBeenCalledTimes(3));
  });

  it("discards an in-flight response belonging to the previous contractId", async () => {
    let resolveOld!: (value: {
      data: ContractEvent[] | null;
      error: string | null;
    }) => void;
    const oldPending = new Promise<{
      data: ContractEvent[] | null;
      error: string | null;
    }>((resolve) => {
      resolveOld = resolve;
    });

    const getEvents = vi
      .fn()
      .mockReturnValueOnce(oldPending)
      .mockResolvedValue({ data: [evt("evt-new", "NEW-EVT")], error: null });
    mockEvents(getEvents);

    const { rerender } = render(<ContractEventFeed contractId={CONTRACT_ID} />);
    act(() => {
      vi.advanceTimersByTime(0);
    });
    await waitFor(() => expect(getEvents).toHaveBeenCalledTimes(1));

    // Switch contracts while the first request is still in flight.
    rerender(<ContractEventFeed contractId={OTHER_ID} />);
    act(() => {
      vi.advanceTimersByTime(0);
    });
    await waitFor(() => expect(getEvents).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("NEW-EVT")).toBeInTheDocument();

    // The stale response lands late and must be dropped.
    await act(async () => {
      resolveOld({ data: [evt("evt-old", "OLD-EVT")], error: null });
    });

    expect(screen.queryByText("OLD-EVT")).not.toBeInTheDocument();
    expect(screen.getByText("NEW-EVT")).toBeInTheDocument();
  });
});

// ── Issue #911: topic filtering, reconnect recovery, ledger cursor paging ────
describe("ContractEventFeed — issue #911", () => {
  function mockEvents(getEvents: ReturnType<typeof vi.fn>) {
    vi.mocked(getClient).mockReturnValue({
      soroban: { getEvents },
    } as unknown as SorokitClient);
  }

  function evt(
    id: string,
    overrides: Partial<ContractEvent> = {},
  ): ContractEvent {
    return { ...MOCK_EVENT, id, ...overrides };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("topic filtering", () => {
    // A topic-filtered stream fixture: two events share the "swap" topic,
    // one only carries "deposit".
    const TOPIC_STREAM: ContractEvent[] = [
      evt("t-1", { type: "transfer", topics: ["swap", "pool-a"] }),
      evt("t-2", { type: "mint", topics: ["deposit", "pool-b"] }),
      evt("t-3", { type: "burn", topics: ["pool-c", "swap"] }),
    ];

    it("only renders events carrying a matching topic name", async () => {
      mockEvents(vi.fn().mockResolvedValue({ data: TOPIC_STREAM, error: null }));

      render(<ContractEventFeed contractId={CONTRACT_ID} filterTopics={["swap"]} />);
      act(() => { vi.advanceTimersByTime(0); });

      expect(await screen.findByText("pool-a")).toBeInTheDocument();
      expect(screen.getByText("pool-c")).toBeInTheDocument();
      expect(screen.queryByText("pool-b")).not.toBeInTheDocument();
      expect(screen.queryByText("deposit")).not.toBeInTheDocument();
    });

    it("matches any of several topic names", async () => {
      mockEvents(vi.fn().mockResolvedValue({ data: TOPIC_STREAM, error: null }));

      render(
        <ContractEventFeed
          contractId={CONTRACT_ID}
          filterTopics={["deposit", "pool-c"]}
        />,
      );
      act(() => { vi.advanceTimersByTime(0); });

      expect(await screen.findByText("pool-b")).toBeInTheDocument();
      expect(screen.getByText("pool-c")).toBeInTheDocument();
      expect(screen.queryByText("pool-a")).not.toBeInTheDocument();
    });

    it("counts type toggles over the topic-filtered events only", async () => {
      mockEvents(vi.fn().mockResolvedValue({ data: TOPIC_STREAM, error: null }));

      render(<ContractEventFeed contractId={CONTRACT_ID} filterTopics={["swap"]} />);
      act(() => { vi.advanceTimersByTime(0); });

      expect(await screen.findByRole("button", { name: "transfer (1)" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "burn (1)" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^mint/ })).not.toBeInTheDocument();
    });

    it("shows the no-match message when no event carries the topic", async () => {
      mockEvents(vi.fn().mockResolvedValue({ data: TOPIC_STREAM, error: null }));

      render(<ContractEventFeed contractId={CONTRACT_ID} filterTopics={["withdraw"]} />);
      act(() => { vi.advanceTimersByTime(0); });

      expect(
        await screen.findByText("No events match the selected filters"),
      ).toBeInTheDocument();
    });

    it("shows every event when filterTopics is empty", async () => {
      mockEvents(vi.fn().mockResolvedValue({ data: TOPIC_STREAM, error: null }));

      render(<ContractEventFeed contractId={CONTRACT_ID} filterTopics={[]} />);
      act(() => { vi.advanceTimersByTime(0); });

      expect(await screen.findByText("pool-a")).toBeInTheDocument();
      expect(screen.getByText("pool-b")).toBeInTheDocument();
      expect(screen.getByText("pool-c")).toBeInTheDocument();
    });
  });

  describe("disconnect and reconnect", () => {
    it("shows a Reconnecting badge when a poll fails and clears it once the stream recovers", async () => {
      const getEvents = vi
        .fn()
        .mockResolvedValueOnce({ data: [MOCK_EVENT], error: null })
        .mockResolvedValueOnce({ data: null, error: "RPC disconnected" })
        .mockResolvedValue({ data: [MOCK_EVENT], error: null });
      mockEvents(getEvents);

      render(<ContractEventFeed contractId={CONTRACT_ID} pollInterval={500} />);
      act(() => { vi.advanceTimersByTime(0); });
      expect(await screen.findByText("transfer")).toBeInTheDocument();
      expect(screen.queryByText("Reconnecting…")).not.toBeInTheDocument();

      // Poll #2 — the stream drops.
      act(() => { vi.advanceTimersByTime(500); });
      expect(await screen.findByText("Reconnecting…")).toBeInTheDocument();
      // The last good events stay visible instead of the hard error state.
      expect(screen.getByText("transfer")).toBeInTheDocument();
      expect(screen.queryByText("RPC disconnected")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();

      // Poll #3 — the stream recovers on its own.
      act(() => { vi.advanceTimersByTime(500); });
      await waitFor(() =>
        expect(screen.queryByText("Reconnecting…")).not.toBeInTheDocument(),
      );
      expect(getEvents).toHaveBeenCalledTimes(3);
      expect(screen.getByText("transfer")).toBeInTheDocument();
    });

    it("treats a rejected poll (network drop) as a reconnect, not a hard error", async () => {
      const getEvents = vi
        .fn()
        .mockResolvedValueOnce({ data: [MOCK_EVENT], error: null })
        .mockRejectedValueOnce(new Error("socket closed"))
        .mockResolvedValue({ data: [MOCK_EVENT], error: null });
      mockEvents(getEvents);

      render(<ContractEventFeed contractId={CONTRACT_ID} pollInterval={500} />);
      act(() => { vi.advanceTimersByTime(0); });
      expect(await screen.findByText("transfer")).toBeInTheDocument();

      act(() => { vi.advanceTimersByTime(500); });
      expect(await screen.findByText("Reconnecting…")).toBeInTheDocument();
      expect(screen.queryByText("socket closed")).not.toBeInTheDocument();

      act(() => { vi.advanceTimersByTime(500); });
      await waitFor(() =>
        expect(screen.queryByText("Reconnecting…")).not.toBeInTheDocument(),
      );
    });

    it("keeps the badge up across consecutive failed polls", async () => {
      const getEvents = vi
        .fn()
        .mockResolvedValueOnce({ data: [MOCK_EVENT], error: null })
        .mockResolvedValue({ data: null, error: "RPC disconnected" });
      mockEvents(getEvents);

      render(<ContractEventFeed contractId={CONTRACT_ID} pollInterval={500} />);
      act(() => { vi.advanceTimersByTime(0); });
      expect(await screen.findByText("transfer")).toBeInTheDocument();

      act(() => { vi.advanceTimersByTime(500); });
      expect(await screen.findByText("Reconnecting…")).toBeInTheDocument();

      act(() => { vi.advanceTimersByTime(500); });
      await waitFor(() => expect(getEvents).toHaveBeenCalledTimes(3));
      expect(screen.getByText("Reconnecting…")).toBeInTheDocument();
      expect(screen.getByText("transfer")).toBeInTheDocument();
    });

    it("shows the error state, not the badge, when the very first load fails", async () => {
      mockEvents(vi.fn().mockResolvedValue({ data: null, error: "RPC disconnected" }));

      render(<ContractEventFeed contractId={CONTRACT_ID} pollInterval={500} />);
      act(() => { vi.advanceTimersByTime(0); });

      expect(await screen.findByText("RPC disconnected")).toBeInTheDocument();
      expect(screen.queryByText("Reconnecting…")).not.toBeInTheDocument();
    });

    it("shows the error state, not the badge, when polling is off", async () => {
      const getEvents = vi
        .fn()
        .mockResolvedValueOnce({ data: [MOCK_EVENT], error: null })
        .mockResolvedValue({ data: null, error: "RPC disconnected" });
      mockEvents(getEvents);

      render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });
      expect(await screen.findByText("transfer")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
      expect(await screen.findByText("RPC disconnected")).toBeInTheDocument();
      expect(screen.queryByText("Reconnecting…")).not.toBeInTheDocument();
    });
  });

  describe("ledger cursor pagination", () => {
    it("advances the cursor past each page across consecutive ledgers", async () => {
      const getEvents = vi
        .fn()
        .mockResolvedValueOnce({
          data: [evt("p1-a", { ledger: 100 }), evt("p1-b", { ledger: 101 })],
          error: null,
        })
        .mockResolvedValueOnce({
          data: [evt("p2-a", { ledger: 102 }), evt("p2-b", { ledger: 103 })],
          error: null,
        })
        .mockResolvedValueOnce({
          data: [evt("p3-a", { ledger: 104 })],
          error: null,
        });
      mockEvents(getEvents);

      const first = render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() =>
        expect(getEvents).toHaveBeenNthCalledWith(1, CONTRACT_ID, 10, undefined),
      );
      expect(await screen.findByText("101")).toBeInTheDocument();
      first.unmount();

      const second = render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() =>
        expect(getEvents).toHaveBeenNthCalledWith(2, CONTRACT_ID, 10, 102),
      );
      expect(await screen.findByText("103")).toBeInTheDocument();
      second.unmount();

      render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() =>
        expect(getEvents).toHaveBeenNthCalledWith(3, CONTRACT_ID, 10, 104),
      );
      expect(await screen.findByText("104")).toBeInTheDocument();
    });

    it("advances to the highest ledger in a page even when events arrive out of order", async () => {
      const getEvents = vi
        .fn()
        .mockResolvedValueOnce({
          data: [
            evt("o-a", { ledger: 205 }),
            evt("o-b", { ledger: 200 }),
            evt("o-c", { ledger: 203 }),
          ],
          error: null,
        })
        .mockResolvedValue({ data: [], error: null });
      mockEvents(getEvents);

      const first = render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() => expect(getEvents).toHaveBeenCalledTimes(1));
      await screen.findByText("205");
      first.unmount();

      render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() =>
        expect(getEvents).toHaveBeenLastCalledWith(CONTRACT_ID, 10, 206),
      );
    });

    it("does not move the cursor when a page comes back empty", async () => {
      const getEvents = vi
        .fn()
        .mockResolvedValueOnce({ data: [evt("e-a", { ledger: 300 })], error: null })
        .mockResolvedValue({ data: [], error: null });
      mockEvents(getEvents);

      const first = render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });
      await screen.findByText("300");
      first.unmount();

      const second = render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() =>
        expect(getEvents).toHaveBeenNthCalledWith(2, CONTRACT_ID, 10, 301),
      );
      await screen.findByText("No events found");
      second.unmount();

      render(<ContractEventFeed contractId={CONTRACT_ID} />);
      act(() => { vi.advanceTimersByTime(0); });
      await waitFor(() =>
        expect(getEvents).toHaveBeenNthCalledWith(3, CONTRACT_ID, 10, 301),
      );
    });
  });
});

// ── Issue #1096: error handling (malformed contract ID, network errors) ──────
describe("ContractEventFeed — error handling (#1096)", () => {
  function mockEvents(getEvents: ReturnType<typeof vi.fn>) {
    vi.mocked(getClient).mockReturnValue({
      soroban: { getEvents },
    } as unknown as SorokitClient);
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ["arbitrary text", "not-a-valid-contract-id"],
    ["too short", "C123"],
    ["account G-address instead of C-contract", "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWNA"],
    ["lowercase contract ID", "caazi4tcr3ty5ojhctjc2a4qsy6cjwjh5iajtgkin2er7lbnvkoccwna"],
    ["non-base32 digits", "C0000000000000000000000000000000000000000000000000000000"],
    ["55-character truncated ID", "CAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN"],
  ])(
    "shows a readable error and stops polling for malformed contract ID (%s)",
    async (_label, malformedId) => {
      const getEvents = vi.fn().mockResolvedValue({ data: [], error: null });
      mockEvents(getEvents);

      render(<ContractEventFeed contractId={malformedId} pollInterval={500} />);
      act(() => {
        vi.advanceTimersByTime(0);
      });

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(
        'Invalid contract ID — expected a 56-character Soroban address starting with "C"',
      );
      expect(screen.getByRole("button", { name: /paused/i })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
      expect(getEvents).not.toHaveBeenCalled();

      // Advance well past multiple poll intervals — polling must remain stopped.
      act(() => {
        vi.advanceTimersByTime(2500);
      });
      expect(getEvents).not.toHaveBeenCalled();
    },
  );

  it.each([
    {
      label: "HTTP 500 error response",
      setup: () =>
        vi.fn().mockResolvedValue({ data: null, error: "500 Internal Server Error" }),
      expectedMessage: "500 Internal Server Error",
    },
    {
      label: "HTTP 503 service unavailable response",
      setup: () =>
        vi.fn().mockResolvedValue({ data: null, error: "503 Service Unavailable" }),
      expectedMessage: "503 Service Unavailable",
    },
    {
      label: "RPC malformed contract ID error response",
      setup: () =>
        vi.fn().mockResolvedValue({ data: null, error: "Malformed contract ID" }),
      expectedMessage: "Malformed contract ID",
    },
    {
      label: "request timeout rejection",
      setup: () => vi.fn().mockRejectedValue(new Error("Request timeout")),
      expectedMessage: "Request timeout",
    },
    {
      label: "network failure rejection",
      setup: () =>
        vi.fn().mockRejectedValue(new Error("Network error: connection refused")),
      expectedMessage: "Network error: connection refused",
    },
    {
      label: "blank Error rejection falls back to readable message",
      setup: () => vi.fn().mockRejectedValue(new Error("")),
      expectedMessage: "Failed to load events",
    },
  ])(
    "sets error state, displays readable message, and stops polling on $label",
    async ({ setup, expectedMessage }) => {
      const getEvents = setup();
      mockEvents(getEvents);

      const { container } = render(
        <ContractEventFeed contractId={CONTRACT_ID} pollInterval={500} />,
      );
      act(() => {
        vi.advanceTimersByTime(0);
      });

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(expectedMessage);
      expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /paused/i })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
      expect(container.querySelector(".h-12.animate-pulse")).not.toBeInTheDocument();
      expect(getEvents).toHaveBeenCalledTimes(1);

      // Advance across multiple poll intervals — polling must stop on error.
      act(() => {
        vi.advanceTimersByTime(2500);
      });
      expect(getEvents).toHaveBeenCalledTimes(1);
    },
  );

  it("stops polling and displays an error when contractId changes to a malformed ID", async () => {
    const getEvents = vi.fn().mockResolvedValue({ data: [MOCK_EVENT], error: null });
    mockEvents(getEvents);

    const { rerender } = render(
      <ContractEventFeed contractId={CONTRACT_ID} pollInterval={500} />,
    );
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(await screen.findByText("transfer")).toBeInTheDocument();
    expect(getEvents).toHaveBeenCalledTimes(1);

    rerender(<ContractEventFeed contractId="bad-contract-id" pollInterval={500} />);
    act(() => {
      vi.advanceTimersByTime(0);
    });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/Invalid contract ID/i);
    expect(screen.queryByText("transfer")).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(getEvents).toHaveBeenCalledTimes(1);
  });

  it("resumes polling after Retry recovers from a network error", async () => {
    const getEvents = vi
      .fn()
      .mockResolvedValueOnce({ data: null, error: "500 Internal Server Error" })
      .mockResolvedValue({ data: [MOCK_EVENT], error: null });
    mockEvents(getEvents);

    render(<ContractEventFeed contractId={CONTRACT_ID} pollInterval={500} />);
    act(() => {
      vi.advanceTimersByTime(0);
    });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "500 Internal Server Error",
    );
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(getEvents).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("transfer")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(getEvents).toHaveBeenCalledTimes(2);

    act(() => {
      vi.advanceTimersByTime(500);
    });
    await waitFor(() => expect(getEvents).toHaveBeenCalledTimes(3));
  });
});

describe("ContractEventFeed — page navigation (#1300)", () => {
  const makeEvents = (count: number, firstLedger = 1001): ContractEvent[] =>
    Array.from({ length: count }, (_, i) => ({
      ...MOCK_EVENT,
      id: `evt-${firstLedger + i}`,
      type: i % 2 === 0 ? "transfer" : "mint",
      ledger: firstLedger + i,
    }));

  const ledgers = () => screen.queryAllByText(/^\d{4}$/).map((el) => Number(el.textContent));
  const next = () => screen.getByRole("button", { name: "Next" });
  const prev = () => screen.getByRole("button", { name: "Prev" });

  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
  });

  it("shows the first page and the page number on load", async () => {
    mockGetEvents({ data: makeEvents(5), error: null });
    render(<ContractEventFeed contractId={CONTRACT_ID} pageSize={2} />);

    expect(await screen.findByText("Page 1 of 3")).toBeInTheDocument();
    expect(
      screen.getByRole("navigation", { name: "Contract events pagination" }),
    ).toBeInTheDocument();
    expect(ledgers()).toEqual([1001, 1002]);
    expect(prev()).toBeDisabled();
    expect(next()).toBeEnabled();
  });

  it("moves through every page with Next, ending on a partial last page", async () => {
    mockGetEvents({ data: makeEvents(5), error: null });
    render(<ContractEventFeed contractId={CONTRACT_ID} pageSize={2} />);
    await screen.findByText("Page 1 of 3");

    fireEvent.click(next());
    expect(screen.getByText("Page 2 of 3")).toBeInTheDocument();
    expect(ledgers()).toEqual([1003, 1004]);
    expect(prev()).toBeEnabled();
    expect(next()).toBeEnabled();

    fireEvent.click(next());
    expect(screen.getByText("Page 3 of 3")).toBeInTheDocument();
    expect(ledgers()).toEqual([1005]);
    expect(next()).toBeDisabled();

    fireEvent.click(next());
    expect(screen.getByText("Page 3 of 3")).toBeInTheDocument();
    expect(ledgers()).toEqual([1005]);
  });

  it("moves back to the first page with Prev", async () => {
    mockGetEvents({ data: makeEvents(5), error: null });
    render(<ContractEventFeed contractId={CONTRACT_ID} pageSize={2} />);
    await screen.findByText("Page 1 of 3");
    fireEvent.click(next());
    fireEvent.click(next());

    fireEvent.click(prev());
    expect(screen.getByText("Page 2 of 3")).toBeInTheDocument();
    expect(ledgers()).toEqual([1003, 1004]);

    fireEvent.click(prev());
    expect(screen.getByText("Page 1 of 3")).toBeInTheDocument();
    expect(ledgers()).toEqual([1001, 1002]);
    expect(prev()).toBeDisabled();
  });

  it("adds no empty page when the events exactly fill the last one", async () => {
    mockGetEvents({ data: makeEvents(4), error: null });
    render(<ContractEventFeed contractId={CONTRACT_ID} pageSize={2} />);
    await screen.findByText("Page 1 of 2");

    fireEvent.click(next());
    expect(ledgers()).toEqual([1003, 1004]);
    expect(next()).toBeDisabled();
  });

  it.each([
    ["the events fit on one page", 2],
    ["pageSize is omitted", undefined],
  ])("shows every event and no page controls when %s", async (_, pageSize) => {
    mockGetEvents({ data: makeEvents(2), error: null });
    render(<ContractEventFeed contractId={CONTRACT_ID} pageSize={pageSize} />);

    await screen.findByText("1001");
    expect(ledgers()).toEqual([1001, 1002]);
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
  });

  it("returns to the first page and recounts pages when a type filter changes", async () => {
    mockGetEvents({ data: makeEvents(6), error: null });
    render(<ContractEventFeed contractId={CONTRACT_ID} pageSize={2} />);
    await screen.findByText("Page 1 of 3");
    fireEvent.click(next());

    fireEvent.click(screen.getByRole("button", { name: "mint (3)" }));
    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
    expect(ledgers()).toEqual([1001, 1003]);
  });

  it("falls back to the new last page when a refresh returns fewer events", async () => {
    const getEvents = vi
      .fn()
      .mockResolvedValueOnce({ data: makeEvents(6), error: null })
      .mockResolvedValue({ data: makeEvents(3), error: null });
    vi.mocked(getClient).mockReturnValue({
      soroban: { getEvents },
    } as unknown as SorokitClient);
    render(<ContractEventFeed contractId={CONTRACT_ID} pageSize={2} />);
    await screen.findByText("Page 1 of 3");
    fireEvent.click(next());
    fireEvent.click(next());

    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("Page 2 of 2")).toBeInTheDocument();
    expect(ledgers()).toEqual([1003]);

    // Prev moves from the page on screen, not the page that no longer exists.
    fireEvent.click(prev());
    expect(screen.getByText("Page 1 of 2")).toBeInTheDocument();
  });

  it("starts from the first page when contractId changes", async () => {
    mockGetEvents({ data: makeEvents(4), error: null });
    const { rerender } = render(
      <ContractEventFeed contractId={CONTRACT_ID} pageSize={2} />,
    );
    await screen.findByText("Page 1 of 2");
    fireEvent.click(next());

    mockGetEvents({ data: makeEvents(4, 2001), error: null });
    rerender(<ContractEventFeed contractId={`C${"A".repeat(55)}`} pageSize={2} />);
    expect(await screen.findByText("Page 1 of 2")).toBeInTheDocument();
    expect(ledgers()).toEqual([2001, 2002]);
  });
});
