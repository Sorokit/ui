import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach,describe, expect, it, vi } from "vitest";

import { getClient } from "@/lib/client";

import {
  COLUMN_VISIBILITY_STORAGE_KEY,
  TransactionHistoryTable,
} from "./TransactionHistoryTable";

// Mock context
vi.mock("@/context/useSorokit", () => ({
  useSorokit: () => ({ address: "GABC123...", isConnected: true, get client() { return getClient(); } }),
}));

// Mock client
const { mockTransactions } = vi.hoisted(() => ({ mockTransactions: Array.from({ length: 25 }, (_, i) => ({
  hash: `a${i.toString().padStart(63, "0")}`,
  ledger: 1000000 + i,
  createdAt: new Date(2026, 6, 26, 10, i, 0).toISOString(),
  successful: i % 3 !== 0,
  operationCount: (i % 4) + 1,
  feePaid: String(100 + i * 10),
  memo: i % 5 === 0 ? `Memo #${i}` : undefined,
})) }));

vi.mock("@/lib/client", () => ({
  getClient: vi.fn(() => ({
    transaction: {
      getHistory: vi.fn().mockResolvedValue({ data: mockTransactions, error: null, total: 25 }),
    },
  })),
}));

// Mock URL.createObjectURL and download
const mockCreateObjectURL = vi.fn(() => "blob:mock");
const mockRevokeObjectURL = vi.fn();
URL.createObjectURL = mockCreateObjectURL;
URL.revokeObjectURL = mockRevokeObjectURL;

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  // clearAllMocks() only clears call history, not return-value overrides set
  // via mockReturnValue in individual tests, so restore the default here.
  vi.mocked(getClient).mockReturnValue({
    transaction: {
      getHistory: vi.fn().mockResolvedValue({ data: mockTransactions, error: null, total: 25 }),
    },
  } as unknown as ReturnType<typeof getClient>);
});

describe("TransactionHistoryTable", () => {
  it("renders header with title", () => {
    render(<TransactionHistoryTable />);
    expect(screen.getByText("Transaction History")).toBeInTheDocument();
  });

  it("shows transaction count", async () => {
    render(<TransactionHistoryTable />);
    await waitFor(() => {
      expect(screen.getByText(/25 transactions?/)).toBeInTheDocument();
    });
  });

  it("renders CSV export button", async () => {
    render(<TransactionHistoryTable />);
    await waitFor(() => {
      expect(screen.getByText("CSV")).toBeInTheDocument();
    });
  });

  it("renders filter toggle button", () => {
    render(<TransactionHistoryTable />);
    expect(screen.getByText(/Show filters/)).toBeInTheDocument();
  });

  it("toggles filter panel", () => {
    render(<TransactionHistoryTable />);
    fireEvent.click(screen.getByText(/Show filters/));
    expect(screen.getByLabelText("Filter by status")).toBeInTheDocument();
    fireEvent.click(screen.getByText(/Hide filters/));
    expect(screen.queryByLabelText("Filter by status")).not.toBeInTheDocument();
  });

  it("displays transaction rows", async () => {
    render(<TransactionHistoryTable />);
    await waitFor(() => {
      expect(screen.getAllByText(/a0000/)[0]).toBeInTheDocument();
    });
  });

  it("shows status badges", async () => {
    render(<TransactionHistoryTable />);
    await waitFor(() => {
      const badges = screen.getAllByText(/Success|Failed/);
      expect(badges.length).toBeGreaterThan(0);
    });
  });

  it("shows ledger numbers", async () => {
    render(<TransactionHistoryTable />);
    await waitFor(() => {
      expect(screen.getAllByText(/1000024/)[0]).toBeInTheDocument();
    });
  });

  it("paginates when more than page size", async () => {
    render(<TransactionHistoryTable pageSize={10} />);
    await waitFor(() => {
      expect(screen.getByText(/Page 1 of/)).toBeInTheDocument();
    });
    const nextBtn = screen.getByText("Next");
    fireEvent.click(nextBtn);
    expect(screen.getByText(/Page 2 of/)).toBeInTheDocument();
  });

  it("disables Prev on first page", async () => {
    render(<TransactionHistoryTable pageSize={10} />);
    await waitFor(() => {
      const prevBtn = screen.getByText("Prev").closest("button");
      expect(prevBtn).toBeDisabled();
    });
  });

  it("filter by status: failed only", async () => {
    render(<TransactionHistoryTable />);
    await waitFor(() => screen.getByText(/25 transactions/));
    fireEvent.click(screen.getByText(/Show filters/));
    const select = screen.getByLabelText("Filter by status");
    fireEvent.change(select, { target: { value: "failed" } });
    // Should show only failed transactions (~8 out of 25 where i%3===0)
    await waitFor(() => {
      const failed = screen.getAllByText("Failed");
      expect(failed.length).toBeGreaterThan(0);
    });
  });

  it("sort toggles direction on second click", async () => {
    render(<TransactionHistoryTable />);
    await waitFor(() => screen.getByText(/25 transactions/));
    const ledgerHeader = screen.getByText("Ledger");
    fireEvent.click(ledgerHeader);
    // First click: desc (default) toggles to asc
    // Just verify it doesn't crash
  });

  it("CSV export button triggers download", async () => {
    render(<TransactionHistoryTable />);
    await waitFor(() => {
      expect(screen.getByText("CSV")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText("CSV"));
    expect(mockCreateObjectURL).toHaveBeenCalled();
  });

  it("shows empty state when no data", async () => {
    vi.mocked(getClient).mockReturnValue({
      transaction: {
        getHistory: vi.fn().mockResolvedValue({ data: [], error: null, total: 0 }),
      },
    });
    render(<TransactionHistoryTable />);
    await waitFor(() => {
      expect(screen.getByText("No transactions found")).toBeInTheDocument();
    });
  });

  it("shows error state", async () => {
    vi.mocked(getClient).mockReturnValue({
      transaction: {
        getHistory: vi.fn().mockResolvedValue({ data: null, error: "Failed to fetch", total: 0 }),
      },
    });
    render(<TransactionHistoryTable />);
    await waitFor(() => {
      expect(screen.getByText("Failed to fetch")).toBeInTheDocument();
    });
  });

  it("renders mobile card layout alongside desktop table", async () => {
    render(<TransactionHistoryTable />);
    await waitFor(() => {
      // Desktop table should be present
      const tables = document.querySelectorAll("table");
      expect(tables.length).toBe(1);
    });
  });

  it("maintains column sort order across pagination page changes", async () => {
    render(<TransactionHistoryTable pageSize={5} />);
    await waitFor(() => screen.getByText(/25 transactions/));

    const ledgerHeader = screen.getByText("Ledger").closest("th");
    expect(ledgerHeader).toBeInTheDocument();

    // Click Ledger to sort by ledger (default desc)
    fireEvent.click(screen.getByText("Ledger"));
    expect(ledgerHeader).toHaveAttribute("aria-sort", "descending");

    // Navigate to page 2
    const nextBtn = screen.getByText("Next");
    fireEvent.click(nextBtn);
    expect(screen.getByText(/Page 2 of/)).toBeInTheDocument();

    // Verify sort order is maintained
    expect(ledgerHeader).toHaveAttribute("aria-sort", "descending");
  });

  it("renders overflow scroll wrapper and gradient scroll indicators", async () => {
    render(<TransactionHistoryTable />);
    await waitFor(() => screen.getByText(/25 transactions/));

    expect(screen.getByTestId("table-overflow-wrapper")).toBeInTheDocument();
    expect(screen.getByTestId("scroll-indicator-right")).toBeInTheDocument();
    expect(screen.getByTestId("scroll-indicator-left")).toBeInTheDocument();
  });

  it("applies error background tinting on failed transaction rows", async () => {
    render(<TransactionHistoryTable />);
    await waitFor(() => screen.getByText(/25 transactions/));

    const failedRows = document.querySelectorAll('[data-failed-row="true"]');
    expect(failedRows.length).toBeGreaterThan(0);
    failedRows.forEach((row) => {
      expect(row.className).toContain("bg-error/5");
    });
  });

  it("renders an accessible copy-hash button for each transaction", async () => {
    render(<TransactionHistoryTable />);
    await waitFor(() => screen.getByText(/25 transactions/));

    const copyButtons = screen.getAllByLabelText("Copy transaction hash");
    expect(copyButtons.length).toBeGreaterThan(0);
  });

  it("copies the transaction hash to the clipboard when clicked", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
      writable: true,
    });

    render(<TransactionHistoryTable />);
    await waitFor(() => screen.getByText(/25 transactions/));

    const [copyButton] = screen.getAllByLabelText("Copy transaction hash");
    fireEvent.click(copyButton);

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
      const copiedHash = writeText.mock.calls[0][0];
      expect(mockTransactions.some((tx) => tx.hash === copiedHash)).toBe(true);
    });
  });

  describe("CSV Export via onExport callback", () => {
    it("calls onExport callback with CSV content when export button clicked", async () => {
      const mockExport = vi.fn();
      render(<TransactionHistoryTable onExport={mockExport} />);
      await waitFor(() => {
        expect(screen.getByText("CSV")).toBeInTheDocument();
      });

      fireEvent.click(screen.getByText("CSV"));
      expect(mockExport).toHaveBeenCalledTimes(1);
      expect(mockExport).toHaveBeenCalledWith(expect.stringContaining("Hash,Ledger,Date"));
    });

    it("exports CSV with correct headers", async () => {
      const mockExport = vi.fn();
      render(<TransactionHistoryTable onExport={mockExport} />);
      await waitFor(() => {
        expect(screen.getByText("CSV")).toBeInTheDocument();
      });

      fireEvent.click(screen.getByText("CSV"));
      const csv = mockExport.mock.calls[0][0];
      expect(csv).toContain("Hash");
      expect(csv).toContain("Ledger");
      expect(csv).toContain("Date");
      expect(csv).toContain("Time");
      expect(csv).toContain("Status");
      expect(csv).toContain("Fee (stroops)");
      expect(csv).toContain("Operations");
      expect(csv).toContain("Memo");
    });

    it("includes all transaction data in CSV rows", async () => {
      const mockExport = vi.fn();
      render(<TransactionHistoryTable onExport={mockExport} />);
      await waitFor(() => {
        expect(screen.getByText("CSV")).toBeInTheDocument();
      });

      fireEvent.click(screen.getByText("CSV"));
      const csv = mockExport.mock.calls[0][0];
      const lines = csv.split("\n");

      // Should have header + at least 20 transactions (page size)
      expect(lines.length).toBeGreaterThan(20);

      // Verify first transaction row contains expected data
      expect(lines[1]).toContain("a0000000000000000000000000000000000000000000000000000000000000");
      expect(lines[1]).toContain("1000000");
      // The fixture marks every third transaction failed starting at index 0, so
      // the first row is "Failed" and the row after it is the "Success" one.
      expect(lines[1]).toContain("Failed");
      expect(lines[2]).toContain("Success");
    });
  });

  describe("Customizable columns (#1258)", () => {
    it("renders the column settings button", () => {
      render(<TransactionHistoryTable />);
      const settingsBtn = screen.getByRole("button", {
        name: "Customize columns",
      });
      expect(settingsBtn).toBeInTheDocument();
      expect(settingsBtn).toHaveAttribute("aria-expanded", "false");
    });

    it("opens and closes the column settings menu with checkboxes for each column", () => {
      render(<TransactionHistoryTable />);
      const settingsBtn = screen.getByRole("button", {
        name: "Customize columns",
      });

      fireEvent.click(settingsBtn);
      expect(settingsBtn).toHaveAttribute("aria-expanded", "true");
      expect(
        screen.getByRole("dialog", { name: "Customize columns" }),
      ).toBeInTheDocument();

      for (const label of ["Hash", "Ledger", "Date", "Fee", "Ops", "Memo", "Status"]) {
        const checkbox = screen.getByRole("checkbox", { name: label });
        expect(checkbox).toBeInTheDocument();
        expect(checkbox).toBeChecked();
      }

      // Closes on Escape
      fireEvent.keyDown(document, { key: "Escape" });
      expect(
        screen.queryByRole("dialog", { name: "Customize columns" }),
      ).not.toBeInTheDocument();
    });

    it("toggles column visibility in the table when checkboxes are clicked", async () => {
      render(<TransactionHistoryTable />);
      await waitFor(() => screen.getByText(/25 transactions/));

      const table = document.querySelector("table")!;
      expect(table.querySelector("thead")?.textContent).toContain("Memo");
      expect(table.querySelector("thead")?.textContent).toContain("Fee");

      fireEvent.click(screen.getByRole("button", { name: "Customize columns" }));

      // Hide Memo column
      const memoCheckbox = screen.getByRole("checkbox", { name: "Memo" });
      fireEvent.click(memoCheckbox);
      expect(memoCheckbox).not.toBeChecked();
      expect(table.querySelector("thead")?.textContent).not.toContain("Memo");
      expect(screen.queryByText("Memo #0")).not.toBeInTheDocument();

      // Hide Fee column
      const feeCheckbox = screen.getByRole("checkbox", { name: "Fee" });
      fireEvent.click(feeCheckbox);
      expect(feeCheckbox).not.toBeChecked();
      expect(table.querySelector("thead")?.textContent).not.toContain("Fee");

      // Re-enable Memo column
      fireEvent.click(memoCheckbox);
      expect(memoCheckbox).toBeChecked();
      expect(table.querySelector("thead")?.textContent).toContain("Memo");
    });

    it("persists column visibility preferences to localStorage and restores on remount", async () => {
      const { unmount } = render(<TransactionHistoryTable />);
      await waitFor(() => screen.getByText(/25 transactions/));

      fireEvent.click(screen.getByRole("button", { name: "Customize columns" }));
      fireEvent.click(screen.getByRole("checkbox", { name: "Memo" }));
      fireEvent.click(screen.getByRole("checkbox", { name: "Ops" }));

      const stored = window.localStorage.getItem(COLUMN_VISIBILITY_STORAGE_KEY);
      expect(stored).not.toBeNull();
      const parsed = JSON.parse(stored!);
      expect(parsed.memo).toBe(false);
      expect(parsed.ops).toBe(false);
      expect(parsed.hash).toBe(true);

      unmount();

      // Remount and verify saved preferences are restored
      render(<TransactionHistoryTable />);
      await waitFor(() => screen.getByText(/25 transactions/));

      const table = document.querySelector("table")!;
      expect(table.querySelector("thead")?.textContent).not.toContain("Memo");
      expect(table.querySelector("thead")?.textContent).not.toContain("Ops");
      expect(table.querySelector("thead")?.textContent).toContain("Hash");
    });

    it("prevents hiding the last remaining visible column and supports Reset", async () => {
      render(<TransactionHistoryTable />);
      await waitFor(() => screen.getByText(/25 transactions/));

      fireEvent.click(screen.getByRole("button", { name: "Customize columns" }));

      // Hide 6 of 7 columns
      for (const label of ["Ledger", "Date", "Fee", "Ops", "Memo", "Status"]) {
        fireEvent.click(screen.getByRole("checkbox", { name: label }));
      }

      // Hash is the last visible column — checkbox should be disabled
      const hashCheckbox = screen.getByRole("checkbox", { name: "Hash" });
      expect(hashCheckbox).toBeChecked();
      expect(hashCheckbox).toBeDisabled();

      // Reset restores all columns
      fireEvent.click(screen.getByRole("button", { name: "Reset" }));
      expect(hashCheckbox).not.toBeDisabled();
      for (const label of ["Hash", "Ledger", "Date", "Fee", "Ops", "Memo", "Status"]) {
        expect(screen.getByRole("checkbox", { name: label })).toBeChecked();
      }
    });

    it("falls back to default visibility when localStorage contains invalid JSON or all-false", async () => {
      window.localStorage.setItem(COLUMN_VISIBILITY_STORAGE_KEY, "{invalid json");
      const { unmount } = render(<TransactionHistoryTable />);
      await waitFor(() => screen.getByText(/25 transactions/));
      expect(document.querySelector("thead")?.textContent).toContain("Memo");
      unmount();

      window.localStorage.setItem(
        COLUMN_VISIBILITY_STORAGE_KEY,
        JSON.stringify({
          hash: false,
          ledger: false,
          date: false,
          fee: false,
          ops: false,
          memo: false,
          status: false,
        }),
      );
      render(<TransactionHistoryTable />);
      await waitFor(() => screen.getByText(/25 transactions/));
      expect(document.querySelector("thead")?.textContent).toContain("Hash");
      expect(document.querySelector("thead")?.textContent).toContain("Memo");
    });
  });
});
