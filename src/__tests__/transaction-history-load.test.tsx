import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import React, { type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { TransactionHistory } from "@/components/TransactionHistory";
import { TransactionHistoryTable } from "@/components/TransactionHistoryTable";
import { SorokitContext, type SorokitState } from "@/context/SorokitContext";
import type { NetworkInfo, SorokitClient, Transaction } from "@/lib/client";
import { createMockClient, MOCK_ADDRESS } from "@/lib/mock-client";
import { searchTransactions } from "@/lib/transaction-search";

const LARGE_DATASET_SIZE = 1200;
const BENCHMARK_DATASET_SIZE = 1500;
const BASE_TIMESTAMP_MS = Date.UTC(2026, 0, 1, 0, 0, 0);

/**
 * Generates a deterministic dataset of `count` transactions spanning multiple
 * months, fee tiers, operation counts, and success/failure states.
 */
function generateLargeTransactionHistory(count: number): Transaction[] {
  return Array.from({ length: count }, (_, i) => ({
    hash: `load${String(i).padStart(60, "0")}`,
    ledger: 3_000_000 + i,
    createdAt: new Date(BASE_TIMESTAMP_MS + i * 3_600_000).toISOString(),
    successful: i % 3 !== 0,
    operationCount: (i % 5) + 1,
    feePaid: String(100 + (i % 50) * 20),
    memo:
      i === 950
        ? "Load target needle 950"
        : i % 4 === 0
          ? `Batch payment #${i}`
          : undefined,
  }));
}

const LARGE_TRANSACTIONS = generateLargeTransactionHistory(LARGE_DATASET_SIZE);
const PENDING = () => new Promise<never>(() => {});

function LoadTestProvider({
  client,
  children,
}: {
  client: SorokitClient;
  children: ReactNode;
}) {
  const value: SorokitState = {
    client,
    address: MOCK_ADDRESS,
    walletName: "Freighter",
    isHardware: false,
    isConnected: true,
    isConnecting: false,
    isLoading: false,
    connectWallet: PENDING,
    disconnectWallet: PENDING,
    isDisconnecting: false,
    account: null,
    balances: [],
    isLoadingAccount: false,
    refreshAccount: PENDING,
    network: { name: "testnet" } as NetworkInfo,
    switchNetwork: PENDING,
    error: null,
    errorHistory: [],
    clearError: vi.fn(),
  };

  return (
    <SorokitContext.Provider value={value}>{children}</SorokitContext.Provider>
  );
}

describe("Load testing: large transaction histories (1000+ transactions) (#1268)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  describe("TransactionHistoryTable with 1,200 transactions", () => {
    function createTableLoadClient(): SorokitClient {
      return {
        transaction: {
          getHistory: vi.fn().mockResolvedValue({
            data: LARGE_TRANSACTIONS,
            error: null,
            total: LARGE_DATASET_SIZE,
          }),
        },
      } as unknown as SorokitClient;
    }

    it("loads and renders 1,200 transactions without crashing within performance budget", async () => {
      const client = createTableLoadClient();
      const memBefore = process.memoryUsage().heapUsed;
      const startTime = performance.now();

      const { container } = render(
        <LoadTestProvider client={client}>
          <TransactionHistoryTable pageSize={20} />
        </LoadTestProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText("1200 transactions")).toBeInTheDocument();
      });

      const durationMs = performance.now() - startTime;
      const memDeltaMb =
        (process.memoryUsage().heapUsed - memBefore) / (1024 * 1024);

      // Pagination bounds rendered DOM rows so 1,200 records never bloat the DOM.
      expect(screen.getByText("Page 1 of 60")).toBeInTheDocument();
      expect(container.querySelectorAll("tbody tr")).toHaveLength(20);

      // Performance acceptable: renders cleanly under 2000ms and < 100MB heap delta.
      expect(durationMs).toBeLessThan(2000);
      expect(memDeltaMb).toBeLessThan(100);
    });

    it("paginates smoothly across 60 pages of 1,200 transactions", async () => {
      const client = createTableLoadClient();

      render(
        <LoadTestProvider client={client}>
          <TransactionHistoryTable pageSize={20} />
        </LoadTestProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText("Page 1 of 60")).toBeInTheDocument();
      });

      const startTime = performance.now();
      const nextBtn = screen.getByRole("button", { name: /next/i });
      const prevBtn = screen.getByRole("button", { name: /prev/i });

      fireEvent.click(nextBtn);
      expect(screen.getByText("Page 2 of 60")).toBeInTheDocument();

      fireEvent.click(nextBtn);
      expect(screen.getByText("Page 3 of 60")).toBeInTheDocument();

      fireEvent.click(prevBtn);
      expect(screen.getByText("Page 2 of 60")).toBeInTheDocument();

      const paginationMs = performance.now() - startTime;
      expect(paginationMs).toBeLessThan(1000);
    });

    it("sorts all 1,200 transactions across multiple columns within performance budget", async () => {
      const client = createTableLoadClient();

      render(
        <LoadTestProvider client={client}>
          <TransactionHistoryTable pageSize={20} />
        </LoadTestProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText("1200 transactions")).toBeInTheDocument();
      });

      const startTime = performance.now();

      const ledgerHeader = screen.getByText("Ledger");
      fireEvent.click(ledgerHeader);
      expect(ledgerHeader.closest("th")).toHaveAttribute(
        "aria-sort",
        "descending",
      );

      fireEvent.click(ledgerHeader);
      expect(ledgerHeader.closest("th")).toHaveAttribute(
        "aria-sort",
        "ascending",
      );

      const feeHeader = screen.getByText("Fee");
      fireEvent.click(feeHeader);
      expect(feeHeader.closest("th")).toHaveAttribute(
        "aria-sort",
        "descending",
      );

      const opsHeader = screen.getByText("Ops");
      fireEvent.click(opsHeader);
      expect(opsHeader.closest("th")).toHaveAttribute(
        "aria-sort",
        "descending",
      );

      const sortDurationMs = performance.now() - startTime;
      expect(sortDurationMs).toBeLessThan(1000);
    });

    it("filters 1,200 transactions by status and fee range accurately and quickly", async () => {
      const client = createTableLoadClient();

      render(
        <LoadTestProvider client={client}>
          <TransactionHistoryTable pageSize={20} />
        </LoadTestProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText("1200 transactions")).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole("button", { name: /show filters/i }));

      const startTime = performance.now();
      const statusSelect = screen.getByLabelText("Filter by status");

      // 1/3 of 1,200 transactions (indices divisible by 3) are failed.
      fireEvent.change(statusSelect, { target: { value: "failed" } });
      await waitFor(() => {
        expect(screen.getByText("400 transactions")).toBeInTheDocument();
      });
      expect(screen.getByText("Page 1 of 20")).toBeInTheDocument();

      // 2/3 of 1,200 transactions are successful.
      fireEvent.change(statusSelect, { target: { value: "success" } });
      await waitFor(() => {
        expect(screen.getByText("800 transactions")).toBeInTheDocument();
      });
      expect(screen.getByText("Page 1 of 40")).toBeInTheDocument();

      const minFeeInput = screen.getByPlaceholderText("Min fee");
      fireEvent.change(minFeeInput, { target: { value: "900" } });
      await waitFor(() => {
        expect(screen.queryByText("800 transactions")).not.toBeInTheDocument();
      });

      const filterDurationMs = performance.now() - startTime;
      expect(filterDurationMs).toBeLessThan(1000);
    });

    it("exports all 1,200 transactions to CSV without crashing", async () => {
      const client = createTableLoadClient();
      const onExport = vi.fn();

      render(
        <LoadTestProvider client={client}>
          <TransactionHistoryTable pageSize={20} onExport={onExport} />
        </LoadTestProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText("CSV")).toBeInTheDocument();
      });

      const startTime = performance.now();
      fireEvent.click(screen.getByText("CSV"));
      const exportDurationMs = performance.now() - startTime;

      expect(onExport).toHaveBeenCalledTimes(1);
      const csv = onExport.mock.calls[0][0] as string;
      const lines = csv.trim().split("\n");
      // 1 header row + 1,200 transaction rows.
      expect(lines).toHaveLength(LARGE_DATASET_SIZE + 1);
      expect(exportDurationMs).toBeLessThan(1000);
    });
  });

  describe("TransactionHistory paginated view with 1,200 transactions", () => {
    it("loads 1,200 transactions via mock client and paginates smoothly", async () => {
      const client = createMockClient({ history: LARGE_TRANSACTIONS });
      const startTime = performance.now();

      render(
        <LoadTestProvider client={client}>
          <TransactionHistory />
        </LoadTestProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText("1200 transactions")).toBeInTheDocument();
      });

      expect(screen.getByText("Page 1 of 120")).toBeInTheDocument();
      expect(screen.getAllByRole("article")).toHaveLength(10);

      fireEvent.click(screen.getByRole("button", { name: /next/i }));

      await waitFor(() => {
        expect(screen.getByText("Page 2 of 120")).toBeInTheDocument();
      });
      expect(screen.getAllByRole("article")).toHaveLength(10);

      const durationMs = performance.now() - startTime;
      expect(durationMs).toBeLessThan(2000);
    });

    it("searches across 1,000+ transactions without crashing and finds deep matches", async () => {
      const client = createMockClient({ history: LARGE_TRANSACTIONS });

      render(
        <LoadTestProvider client={client}>
          <TransactionHistory />
        </LoadTestProvider>,
      );

      await waitFor(() => {
        expect(screen.getByText("1200 transactions")).toBeInTheDocument();
      });

      const startTime = performance.now();
      const searchInput = screen.getByLabelText(
        "Search transactions by memo, recipient, amount, hash or status",
      );
      fireEvent.change(searchInput, {
        target: { value: "Load target needle 950" },
      });

      await waitFor(() => {
        expect(screen.getByTestId("search-result-count")).toHaveTextContent(
          /^1 result$/,
        );
      });
      expect(screen.getAllByRole("article")).toHaveLength(1);

      const searchDurationMs = performance.now() - startTime;
      expect(searchDurationMs).toBeLessThan(2000);
    });
  });

  describe("searchTransactions utility benchmark (1,500 transactions)", () => {
    it("filters 1,500 transactions by text and date range within performance budget", () => {
      const dataset = generateLargeTransactionHistory(BENCHMARK_DATASET_SIZE);
      const startTime = performance.now();

      const failedMatches = searchTransactions(dataset, {
        query: "failed",
      });
      const targetedMatches = searchTransactions(dataset, {
        query: "Load target needle 950",
        dateFrom: "2026-01-01",
        dateTo: "2026-12-31",
      });

      const durationMs = performance.now() - startTime;

      expect(failedMatches).toHaveLength(BENCHMARK_DATASET_SIZE / 3);
      expect(targetedMatches).toHaveLength(1);
      expect(targetedMatches[0].memo).toBe("Load target needle 950");
      expect(durationMs).toBeLessThan(500);
    });
  });
});
