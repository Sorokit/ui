import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useSorokit } from "@/context/useSorokit";
import type { AllowanceEntry, SorokitClient } from "@/lib/client";
import { getClient } from "@/lib/client";

import {
  AllowanceManager,
  estimateLedgerExpiry,
  formatCurrency,
  isExpired,
  validateSpender,
} from "./AllowanceManager";

vi.mock("@/context/useSorokit", () => ({
  useSorokit: vi.fn(),
}));
vi.mock("@/lib/client", () => ({
  getClient: vi.fn(),
}));

const ADDRESS = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34KZVN";

const MOCK_ALLOWANCE: AllowanceEntry = {
  asset: "USDC",
  spender: "CAIBNITKJZ2P2H3XJ2VW2YOX4X3JQBQ3F6VXZ4X3J2Q3X4X3J2Q3X4",
  spenderName: "DeFi Protocol",
  amount: "500.00",
  expirationDate: "2026-12-31T23:59:59Z",
  tokenCode: "USDC",
  tokenIssuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34KZVN",
};

function mockGetAllowances(allowances: AllowanceEntry[]) {
  vi.mocked(getClient).mockReturnValue({
    allowance: {
      getAllowances: vi.fn().mockResolvedValue({ data: allowances, error: null }),
      approveAllowance: vi.fn(),
      revokeAllowance: vi.fn(),
      estimateAllowanceFee: vi.fn(),
    },
  } as unknown as SorokitClient);
}

function mockApproveAllowance(shouldSucceed = true, allowances: AllowanceEntry[] = [MOCK_ALLOWANCE]) {
  vi.mocked(getClient).mockReturnValue({
    allowance: {
      getAllowances: vi.fn().mockResolvedValue({ data: allowances, error: null }),
      approveAllowance: vi.fn().mockResolvedValue({
        data: { hash: "hash1234567890", ledger: 12345, successful: shouldSucceed },
        error: null,
        status: "success",
      }),
      revokeAllowance: vi.fn(),
      estimateAllowanceFee: vi.fn(),
    },
  } as unknown as SorokitClient);
}

function mockRevokeAllowance(shouldSucceed = true, allowances: AllowanceEntry[] = [MOCK_ALLOWANCE]) {
  vi.mocked(getClient).mockReturnValue({
    allowance: {
      getAllowances: vi.fn().mockResolvedValue({ data: allowances, error: null }),
      approveAllowance: vi.fn(),
      revokeAllowance: vi.fn().mockResolvedValue({
        data: { hash: "hash1234567890", ledger: 12345, successful: shouldSucceed },
        error: null,
        status: "success",
      }),
      estimateAllowanceFee: vi.fn(),
    },
  } as unknown as SorokitClient);
}

describe("AllowanceManager", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(useSorokit).mockReturnValue({ address: ADDRESS, isConnected: true, get client() { return getClient(); },  } as unknown as ReturnType<typeof useSorokit>);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ["Asset", ["AAA", "BBB", "CCC", "DDD"]],
    ["Spender", ["CCC", "AAA", "DDD", "BBB"]],
    ["Amount", ["BBB", "CCC", "AAA", "DDD"]],
    ["Expiry", ["CCC", "BBB", "AAA", "DDD"]],
  ] as const)("sorts by %s in both directions", async (column, ascending) => {
    mockGetAllowances([
      { ...MOCK_ALLOWANCE, tokenCode: "AAA", spender: "spender-2", spenderName: undefined,
        amount: "9007199254740992.01", expirationDate: "2026-12-30" },
      { ...MOCK_ALLOWANCE, tokenCode: "BBB", spender: "spender-4", spenderName: undefined,
        amount: "2", expirationDate: "2026-12-01" },
      { ...MOCK_ALLOWANCE, tokenCode: "CCC", spender: "spender-1", spenderName: undefined,
        amount: "9007199254740992.00", expirationLedger: 100, expirationDate: undefined },
      { ...MOCK_ALLOWANCE, tokenCode: "DDD", spender: "spender-3", spenderName: undefined,
        amount: "9007199254740992.02", expirationDate: undefined },
    ]);
    vi.setSystemTime(new Date("2026-11-01T00:00:00Z"));
    render(<AllowanceManager currentLedger={99} />);
    act(() => { vi.advanceTimersByTime(0); });

    const controls = await screen.findByRole("group", { name: "Sort allowances" });
    const assetCodes = () => screen.getAllByText(/^(AAA|BBB|CCC|DDD)$/).map((node) => node.textContent);
    fireEvent.click(within(controls).getByRole("button", { name: column }));
    expect(assetCodes()).toEqual(ascending);

    fireEvent.click(within(controls).getByRole("button", { name: `${column}, ascending` }));
    expect(within(controls).getByRole("button", { name: `${column}, descending` })).toHaveAttribute("aria-pressed", "true");
    expect(assetCodes()).toEqual(column === "Expiry" ? ["AAA", "BBB", "CCC", "DDD"] : [...ascending].reverse());
  });

  it("renders 'Connect your wallet' when not connected", () => {
    vi.mocked(useSorokit).mockReturnValue({
      address: null,
      isConnected: false,
    } as unknown as ReturnType<typeof useSorokit>);
    vi.mocked(getClient).mockReturnValue({
      allowance: {
        getAllowances: vi.fn().mockResolvedValue({ data: [], error: null }),
        approveAllowance: vi.fn(),
        revokeAllowance: vi.fn(),
        estimateAllowanceFee: vi.fn(),
      },
    } as unknown as SorokitClient);

    render(<AllowanceManager />);
    expect(screen.getByText("Connect your wallet")).toBeInTheDocument();
  });

  it("renders 'No allowances found' when the list is empty", async () => {
    mockGetAllowances([]);
    render(<AllowanceManager />);
    act(() => { vi.advanceTimersByTime(0); });

    await waitFor(() => {
      expect(screen.getByText("No allowances found")).toBeInTheDocument();
    });
  });

  it("renders allowance entries", async () => {
    mockGetAllowances([MOCK_ALLOWANCE]);
    render(<AllowanceManager />);
    act(() => { vi.advanceTimersByTime(0); });

    await waitFor(() => {
      expect(screen.getByText(/USDC/)).toBeInTheDocument();
      expect(screen.getByText(/DeFi Protocol/)).toBeInTheDocument();
      expect(screen.getByText(/500\.00/)).toBeInTheDocument();
    });
  });

  it("handles error state", async () => {
    vi.mocked(getClient).mockReturnValue({
      allowance: {
        getAllowances: vi.fn().mockResolvedValue({
          data: null,
          error: "Failed to fetch allowances",
        }),
        approveAllowance: vi.fn(),
        revokeAllowance: vi.fn(),
        estimateAllowanceFee: vi.fn(),
      },
    } as unknown as SorokitClient);

    render(<AllowanceManager />);
    act(() => { vi.advanceTimersByTime(0); });

    await waitFor(() => {
      expect(screen.getByText(/Failed to load allowances/)).toBeInTheDocument();
      expect(screen.getByText(/Failed to fetch allowances/)).toBeInTheDocument();
      expect(screen.getByText(/Try again/)).toBeInTheDocument();
    });
  });

  it("expands and collapses allowance card", async () => {
    mockGetAllowances([MOCK_ALLOWANCE]);
    render(<AllowanceManager />);
    act(() => { vi.advanceTimersByTime(0); });

    await waitFor(() => {
      expect(screen.getByText(/USDC/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText(/USDC/));
    await waitFor(() => {
      expect(screen.getByText(/Token Code/)).toBeInTheDocument();
      expect(screen.getByText(MOCK_ALLOWANCE.spender)).toBeInTheDocument();
    });

    fireEvent.click(screen.getAllByText(/USDC/)[0]);
    await waitFor(() => {
      expect(screen.queryByText(/Token Code/)).not.toBeInTheDocument();
    });
  });

  it("increases allowance", async () => {
    mockApproveAllowance(true);
    render(<AllowanceManager />);
    act(() => { vi.advanceTimersByTime(0); });

    await waitFor(() => {
      expect(screen.getByText(/USDC/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText(/USDC/));
    await waitFor(() => {
      expect(screen.getByText(/Increase/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText(/Increase/));
    await waitFor(() => {
      expect(getClient().allowance.approveAllowance).toHaveBeenCalled();
      expect(vi.mocked(getClient().allowance.approveAllowance)).toHaveBeenCalledWith({
        sourceAccount: ADDRESS,
        asset: "USDC",
        spender: MOCK_ALLOWANCE.spender,
        amount: "100.00",
      });
    });
  });

  it("handles increase failure", async () => {
    mockApproveAllowance(false);
    vi.mocked(getClient).mockReturnValue({
      allowance: {
        getAllowances: vi.fn().mockResolvedValue({ data: [MOCK_ALLOWANCE], error: null }),
        approveAllowance: vi.fn().mockResolvedValue({
          data: null,
          error: "Insufficient funds",
        }),
        revokeAllowance: vi.fn(),
        estimateAllowanceFee: vi.fn(),
      },
    } as unknown as SorokitClient);

    render(<AllowanceManager />);
    act(() => { vi.advanceTimersByTime(0); });

    await waitFor(() => {
      expect(screen.getByText(/USDC/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText(/USDC/));
    await waitFor(() => {
      expect(screen.getByText(/Increase/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText(/Increase/));
    await waitFor(() => {
      expect(vi.mocked(getClient().allowance.approveAllowance)).toHaveBeenCalled();
    });
  });

  it("decreases allowance", async () => {
    mockApproveAllowance(true);
    render(<AllowanceManager />);
    act(() => { vi.advanceTimersByTime(0); });

    await waitFor(() => {
      expect(screen.getByText(/USDC/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText(/USDC/));
    await waitFor(() => {
      expect(screen.getByText(/Decrease/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText(/Decrease/));
    fireEvent.change(screen.getByPlaceholderText(/0\.00/), { target: { value: "200.00" } });

    await waitFor(() => {
      expect(screen.getByText(/Decrease Allowance/)).toBeInTheDocument();
    });

    const decreaseButtons = screen.getAllByRole("button", { name: /decrease/i });
    fireEvent.click(decreaseButtons[decreaseButtons.length - 1]);
    await waitFor(() => {
      expect(vi.mocked(getClient().allowance.approveAllowance)).toHaveBeenCalled();
    });
  });

  it("revokes allowance", async () => {
    mockRevokeAllowance(true);
    render(<AllowanceManager />);
    act(() => { vi.advanceTimersByTime(0); });

    await waitFor(() => {
      expect(screen.getByText(/USDC/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText(/USDC/));
    await waitFor(() => {
      expect(screen.getByText(/Revoke/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText(/Revoke/));
    await waitFor(() => {
      expect(screen.getByText(/Confirm Revoke/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText(/Cancel/));
    await waitFor(() => {
      expect(screen.queryByText(/Confirm Revoke/)).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByText(/Revoke/));
    await waitFor(() => {
      expect(screen.getByText(/Confirm Revoke/)).toBeInTheDocument();
    });

    const revokeButtons = screen.getAllByRole("button", { name: /revoke/i });
    fireEvent.click(revokeButtons[revokeButtons.length - 1]);
    await waitFor(() => {
      expect(vi.mocked(getClient().allowance.revokeAllowance)).toHaveBeenCalled();
      expect(vi.mocked(getClient().allowance.revokeAllowance)).toHaveBeenCalledWith({
        sourceAccount: ADDRESS,
        asset: "USDC",
        spender: MOCK_ALLOWANCE.spender,
      });
    });
  });

  it("removes the revoked allowance from the list without a manual refresh", async () => {
    const getAllowances = vi
      .fn()
      .mockResolvedValueOnce({ data: [MOCK_ALLOWANCE], error: null })
      .mockResolvedValue({ data: [], error: null });
    vi.mocked(getClient).mockReturnValue({
      allowance: {
        getAllowances,
        approveAllowance: vi.fn(),
        revokeAllowance: vi.fn().mockResolvedValue({
          data: { hash: "hash1234567890", ledger: 12345, successful: true },
          error: null,
          status: "success",
        }),
        estimateAllowanceFee: vi.fn(),
      },
    } as unknown as SorokitClient);

    render(<AllowanceManager />);
    act(() => { vi.advanceTimersByTime(0); });

    fireEvent.click(await screen.findByText(/USDC/));
    fireEvent.click(await screen.findByTestId("revoke-allowance-0"));
    fireEvent.click(screen.getByTestId("confirm-revoke"));

    await waitFor(() => {
      expect(vi.mocked(getClient().allowance.revokeAllowance)).toHaveBeenCalledWith({
        sourceAccount: ADDRESS,
        asset: "USDC",
        spender: MOCK_ALLOWANCE.spender,
      });
      expect(getAllowances).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      expect(screen.queryByText(/DeFi Protocol/)).not.toBeInTheDocument();
    });
    expect(screen.getByText("No allowances found")).toBeInTheDocument();
  });

  it("refreshes on retry", async () => {
    mockGetAllowances([]);
    render(<AllowanceManager />);
    act(() => { vi.advanceTimersByTime(0); });

    await waitFor(() => {
      expect(screen.getByText("No allowances found")).toBeInTheDocument();
    });

    const refreshButton = screen.getByTitle(/refresh/i);
    fireEvent.click(refreshButton);
    await waitFor(() => {
      expect(getClient().allowance.getAllowances).toHaveBeenCalledTimes(2);
    });
  });

  it("marks a ledger-expired allowance as EXPIRED", async () => {
    mockGetAllowances([
      { ...MOCK_ALLOWANCE, expirationDate: undefined, expirationLedger: 500 },
    ]);
    render(<AllowanceManager currentLedger={500} />);
    act(() => { vi.advanceTimersByTime(0); });

    await waitFor(() => {
      expect(screen.getByText("EXPIRED")).toBeInTheDocument();
    });
  });

  it("marks an allowance expiring today as EXPIRED", async () => {
    vi.setSystemTime(new Date("2026-01-15T12:00:00Z"));
    mockGetAllowances([
      { ...MOCK_ALLOWANCE, expirationDate: "2026-01-15T00:00:00Z" },
    ]);
    render(<AllowanceManager />);
    act(() => { vi.advanceTimersByTime(0); });

    await waitFor(() => {
      expect(screen.getByText("EXPIRED")).toBeInTheDocument();
    });
  });

  it("does not mark an allowance expiring tomorrow as EXPIRED", async () => {
    vi.setSystemTime(new Date("2026-01-15T12:00:00Z"));
    mockGetAllowances([
      { ...MOCK_ALLOWANCE, expirationDate: "2026-01-16T00:00:00Z" },
    ]);
    render(<AllowanceManager />);
    act(() => { vi.advanceTimersByTime(0); });

    await waitFor(() => {
      expect(screen.getByText(/DeFi Protocol/)).toBeInTheDocument();
    });
    expect(screen.queryByText("EXPIRED")).not.toBeInTheDocument();
  });
});

describe("AllowanceManager helpers", () => {
  it("formats long token amounts without floating-point truncation", () => {
    expect(formatCurrency("12345678901234567890.123456789", "USDC")).toBe(
      "12,345,678,901,234,567,890.1234567",
    );
  });

  it("detects timestamp-based expiry", () => {
    expect(isExpired("2000-01-01T00:00:00Z")).toBe(true);
    expect(isExpired("2999-01-01T00:00:00Z")).toBe(false);
  });

  it("detects ledger-based expiry", () => {
    expect(isExpired(undefined, 1000, 1000)).toBe(true);
    expect(isExpired(undefined, 1000, 999)).toBe(false);
  });
});

// ── Issue #917: self-approval, ledger expiry estimates, revoke confirmation ──
describe("AllowanceManager — issue #917", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(useSorokit).mockReturnValue({ address: ADDRESS, isConnected: true, get client() { return getClient(); } } as unknown as ReturnType<typeof useSorokit>);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function renderLoaded(props: Parameters<typeof AllowanceManager>[0] = {}) {
    render(<AllowanceManager {...props} />);
    act(() => { vi.advanceTimersByTime(0); });
    await waitFor(() => {
      expect(screen.getByText(/DeFi Protocol/)).toBeInTheDocument();
    });
  }

  function openNewAllowanceForm() {
    fireEvent.click(screen.getByRole("button", { name: "New allowance" }));
    return screen.getByRole("form", { name: "New allowance" });
  }

  function fillForm(values: { asset?: string; spender?: string; amount?: string }) {
    const form = within(screen.getByRole("form", { name: "New allowance" }));
    if (values.asset !== undefined) {
      fireEvent.change(form.getByLabelText("Token"), { target: { value: values.asset } });
    }
    if (values.spender !== undefined) {
      fireEvent.change(form.getByLabelText("Spender address"), {
        target: { value: values.spender },
      });
    }
    if (values.amount !== undefined) {
      fireEvent.change(form.getByLabelText("Amount"), { target: { value: values.amount } });
    }
  }

  describe("self-approval validation", () => {
    it("blocks approving the active address with an inline error", async () => {
      mockApproveAllowance(true);
      await renderLoaded();
      const form = openNewAllowanceForm();

      fillForm({ asset: "XLM", spender: ADDRESS, amount: "10" });

      expect(screen.getByRole("alert")).toHaveTextContent(
        "You can't approve your own address as a spender",
      );
      const spenderInput = screen.getByLabelText("Spender address");
      expect(spenderInput).toHaveAttribute("aria-invalid", "true");
      expect(spenderInput).toHaveAttribute(
        "aria-describedby",
        screen.getByRole("alert").id,
      );
      expect(screen.getByRole("button", { name: "Approve" })).toBeDisabled();

      // Even a forced submit must not reach the client.
      fireEvent.submit(form);
      expect(getClient().allowance.approveAllowance).not.toHaveBeenCalled();
    });

    it("blocks the active address regardless of letter case or surrounding whitespace", async () => {
      mockApproveAllowance(true);
      await renderLoaded();
      openNewAllowanceForm();

      fillForm({ asset: "XLM", spender: `  ${ADDRESS.toLowerCase()} `, amount: "10" });

      expect(screen.getByRole("alert")).toHaveTextContent(/own address/i);
      expect(screen.getByRole("button", { name: "Approve" })).toBeDisabled();
    });

    it("approves a different spender address", async () => {
      mockApproveAllowance(true);
      await renderLoaded();
      openNewAllowanceForm();

      fillForm({ asset: "XLM", spender: MOCK_ALLOWANCE.spender, amount: "10" });
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();

      const approve = screen.getByRole("button", { name: "Approve" });
      expect(approve).toBeEnabled();
      fireEvent.click(approve);

      await waitFor(() => {
        expect(getClient().allowance.approveAllowance).toHaveBeenCalledWith({
          sourceAccount: ADDRESS,
          asset: "XLM",
          spender: MOCK_ALLOWANCE.spender,
          amount: "10",
        });
      });
    });

    it("clears the error once the spender is corrected", async () => {
      mockApproveAllowance(true);
      await renderLoaded();
      openNewAllowanceForm();

      fillForm({ spender: ADDRESS });
      expect(screen.getByRole("alert")).toBeInTheDocument();

      fillForm({ spender: MOCK_ALLOWANCE.spender });
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.getByLabelText("Spender address")).not.toHaveAttribute("aria-invalid");
    });
  });

  describe("ledger expiry estimate", () => {
    it("shows an estimated date and relative time for a ledger-based expiry", async () => {
      vi.setSystemTime(new Date("2026-01-15T12:00:00Z"));
      // 86,400 ledgers × 5s = 432,000s = 5 days.
      mockGetAllowances([
        { ...MOCK_ALLOWANCE, expirationDate: undefined, expirationLedger: 1000 + 86_400 },
      ]);
      await renderLoaded({ currentLedger: 1000 });

      fireEvent.click(screen.getByText(/DeFi Protocol/));

      const expiry = await screen.findByTestId("ledger-expiry");
      expect(expiry).toHaveTextContent("Expires at ledger 87400");
      expect(expiry).toHaveTextContent("~5 days from now");
      expect(expiry).toHaveTextContent(
        // Normalise ICU's narrow no-break spaces the way toHaveTextContent does.
        new Date("2026-01-20T12:00:00Z").toLocaleString().replace(/\s+/g, " "),
      );
    });

    it("shows only the ledger number when the current ledger is unknown", async () => {
      mockGetAllowances([
        { ...MOCK_ALLOWANCE, expirationDate: undefined, expirationLedger: 500 },
      ]);
      await renderLoaded();

      fireEvent.click(screen.getByText(/DeFi Protocol/));

      expect(await screen.findByText("Expires at ledger 500")).toBeInTheDocument();
      expect(screen.queryByTestId("ledger-expiry")).not.toBeInTheDocument();
      expect(screen.queryByText(/from now/)).not.toBeInTheDocument();
    });
  });

  describe("revoke confirmation", () => {
    async function openRevokeDialog() {
      mockRevokeAllowance(true);
      await renderLoaded();
      fireEvent.click(screen.getByText(/DeFi Protocol/));
      fireEvent.click(await screen.findByTestId("revoke-allowance-0"));
      return screen.getByRole("dialog", { name: "Confirm Revoke" });
    }

    it("opens a confirmation modal instead of revoking immediately", async () => {
      const dialog = await openRevokeDialog();

      expect(dialog).toHaveAttribute("aria-modal", "true");
      expect(dialog).toHaveTextContent(/cannot be undone/i);
      expect(getClient().allowance.revokeAllowance).not.toHaveBeenCalled();
    });

    it("does not revoke when the modal is cancelled", async () => {
      await openRevokeDialog();

      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(getClient().allowance.revokeAllowance).not.toHaveBeenCalled();
    });

    it("does not revoke when the backdrop is clicked", async () => {
      const dialog = await openRevokeDialog();

      fireEvent.click(dialog.parentElement!);

      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(getClient().allowance.revokeAllowance).not.toHaveBeenCalled();
    });

    it("revokes exactly once after explicit confirmation", async () => {
      await openRevokeDialog();

      fireEvent.click(screen.getByTestId("confirm-revoke"));

      await waitFor(() => {
        expect(getClient().allowance.revokeAllowance).toHaveBeenCalledTimes(1);
      });
      expect(getClient().allowance.revokeAllowance).toHaveBeenCalledWith({
        sourceAccount: ADDRESS,
        asset: "USDC",
        spender: MOCK_ALLOWANCE.spender,
      });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  describe("helpers", () => {
    it("validateSpender rejects empty and self addresses", () => {
      expect(validateSpender("", ADDRESS)).toMatch(/required/i);
      expect(validateSpender(ADDRESS, ADDRESS)).toMatch(/own address/i);
      expect(validateSpender(MOCK_ALLOWANCE.spender, ADDRESS)).toBeNull();
    });

    it("estimateLedgerExpiry converts ledgers using 5-second close times", () => {
      const now = Date.UTC(2026, 0, 1);
      const { date, relative } = estimateLedgerExpiry(1720, 1000, now);
      expect(relative).toBe("~1 hour from now");
      expect(date.getTime()).toBe(now + 3600 * 1000);

      expect(estimateLedgerExpiry(1012, 1000, now).relative).toBe("~1 minute from now");
      expect(estimateLedgerExpiry(1006, 1000, now).relative).toBe("~30 seconds from now");
      expect(estimateLedgerExpiry(0, 17_280, now).relative).toBe("~1 day ago");
    });
  });
});

// ─── Issue #1294: approval edge cases & tx sequencing ─────────────────────────
describe("AllowanceManager — approval edge cases (issue #1294)", () => {
  /** Largest Soroban i128 allowance amount — "max approval". */
  const MAX_I128 = "170141183460469231731687303715884105727";
  const ZERO_ALLOWANCE: AllowanceEntry = { ...MOCK_ALLOWANCE, amount: "0" };
  const OTHER_ALLOWANCE: AllowanceEntry = {
    ...MOCK_ALLOWANCE,
    asset: "EURC",
    tokenCode: "EURC",
    spender: "CBOTHERSPENDERXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX",
    spenderName: "Other Protocol",
  };
  const OK = { data: { hash: "h", ledger: 1, successful: true }, error: null, status: "success" };

  type Allowance = SorokitClient["allowance"];
  let api: {
    getAllowances: ReturnType<typeof vi.fn>;
    approveAllowance: ReturnType<typeof vi.fn>;
    revokeAllowance: ReturnType<typeof vi.fn>;
    estimateAllowanceFee: ReturnType<typeof vi.fn>;
  };

  /** A promise whose settlement the test controls, to hold a tx "in flight". */
  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  /** Each getAllowances call returns the next list; the last one repeats. */
  function mockClient(...lists: AllowanceEntry[][]) {
    const getAllowances = vi.fn();
    lists.forEach((list) => getAllowances.mockResolvedValueOnce({ data: list, error: null }));
    getAllowances.mockResolvedValue({ data: lists.at(-1) ?? [], error: null });
    api = {
      getAllowances,
      approveAllowance: vi.fn().mockResolvedValue(OK),
      revokeAllowance: vi.fn().mockResolvedValue(OK),
      estimateAllowanceFee: vi.fn(),
    };
    vi.mocked(getClient).mockReturnValue({
      allowance: api as unknown as Allowance,
    } as unknown as SorokitClient);
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(useSorokit).mockReturnValue({
      address: ADDRESS,
      isConnected: true,
      get client() {
        return getClient();
      },
    } as unknown as ReturnType<typeof useSorokit>);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function renderAndExpand(label = "DeFi Protocol") {
    render(<AllowanceManager />);
    act(() => { vi.advanceTimersByTime(0); });
    fireEvent.click(await screen.findByText(new RegExp(label)));
  }

  const increaseButton = () => screen.getByTitle("Increase allowance");
  const decreaseTrigger = () => screen.getByTitle("Decrease allowance");
  const revokeTrigger = () => screen.getByTestId("revoke-allowance-0");

  describe("approval from 0 to max", () => {
    it("approves the full i128 max for a spender with a zero allowance, without precision loss", async () => {
      mockClient([ZERO_ALLOWANCE], [{ ...ZERO_ALLOWANCE, amount: MAX_I128 }]);
      render(<AllowanceManager />);
      act(() => { vi.advanceTimersByTime(0); });
      await screen.findByText(/DeFi Protocol/);

      fireEvent.click(screen.getByRole("button", { name: "New allowance" }));
      const form = within(screen.getByRole("form", { name: "New allowance" }));
      fireEvent.change(form.getByLabelText("Token"), { target: { value: "USDC" } });
      fireEvent.change(form.getByLabelText("Spender address"), {
        target: { value: MOCK_ALLOWANCE.spender },
      });
      fireEvent.change(form.getByLabelText("Amount"), { target: { value: MAX_I128 } });
      fireEvent.click(form.getByRole("button", { name: "Approve" }));

      await waitFor(() => expect(api.approveAllowance).toHaveBeenCalledTimes(1));
      expect(api.approveAllowance).toHaveBeenCalledWith({
        sourceAccount: ADDRESS,
        asset: "USDC",
        spender: MOCK_ALLOWANCE.spender,
        amount: MAX_I128, // passed through as a string, never via parseFloat
      });
      // The list is refreshed and the max amount renders with every digit.
      expect(
        await screen.findByText("170,141,183,460,469,231,731,687,303,715,884,105,727"),
      ).toBeInTheDocument();
      expect(api.getAllowances).toHaveBeenCalledTimes(2);
    });

    it("increases a zero allowance via the Increase action", async () => {
      mockClient([ZERO_ALLOWANCE], [{ ...ZERO_ALLOWANCE, amount: "100.00" }]);
      await renderAndExpand();

      fireEvent.click(increaseButton());

      await waitFor(() =>
        expect(api.approveAllowance).toHaveBeenCalledWith({
          sourceAccount: ADDRESS,
          asset: "USDC",
          spender: MOCK_ALLOWANCE.spender,
          amount: "100.00",
        }),
      );
      expect(await screen.findByText("100.00")).toBeInTheDocument();
    });

    it("does not allow decreasing an allowance that is already zero", async () => {
      mockClient([ZERO_ALLOWANCE]);
      await renderAndExpand();

      fireEvent.click(decreaseTrigger());
      for (const value of ["0", "0.01", "5"]) {
        fireEvent.change(screen.getByLabelText("New Amount"), { target: { value } });
        const buttons = screen.getAllByRole("button", { name: "Decrease" });
        expect(buttons[buttons.length - 1]).toBeDisabled();
      }
      expect(api.approveAllowance).not.toHaveBeenCalled();
    });

    it("rejects a zero amount when creating an approval", async () => {
      mockClient([MOCK_ALLOWANCE]);
      render(<AllowanceManager />);
      act(() => { vi.advanceTimersByTime(0); });
      await screen.findByText(/DeFi Protocol/);

      fireEvent.click(screen.getByRole("button", { name: "New allowance" }));
      const form = within(screen.getByRole("form", { name: "New allowance" }));
      fireEvent.change(form.getByLabelText("Token"), { target: { value: "USDC" } });
      fireEvent.change(form.getByLabelText("Spender address"), {
        target: { value: MOCK_ALLOWANCE.spender },
      });
      fireEvent.change(form.getByLabelText("Amount"), { target: { value: "0" } });

      expect(form.getByRole("button", { name: "Approve" })).toBeDisabled();
      fireEvent.submit(screen.getByRole("form", { name: "New allowance" }));
      expect(api.approveAllowance).not.toHaveBeenCalled();
    });
  });

  describe("approval from non-zero to zero", () => {
    it("does not send a decrease to 0 — revoke is the only path to zero", async () => {
      mockClient([MOCK_ALLOWANCE]);
      await renderAndExpand();

      fireEvent.click(decreaseTrigger());
      fireEvent.change(screen.getByLabelText("New Amount"), { target: { value: "0" } });
      const buttons = screen.getAllByRole("button", { name: "Decrease" });
      const confirm = buttons[buttons.length - 1];
      expect(confirm).toBeDisabled();
      fireEvent.click(confirm);
      expect(api.approveAllowance).not.toHaveBeenCalled();
    });

    it("revokes a non-zero allowance and removes it from the refreshed list", async () => {
      mockClient([MOCK_ALLOWANCE], []);
      await renderAndExpand();

      fireEvent.click(revokeTrigger());
      fireEvent.click(screen.getByTestId("confirm-revoke"));

      await waitFor(() => expect(api.revokeAllowance).toHaveBeenCalledTimes(1));
      expect(api.revokeAllowance).toHaveBeenCalledWith({
        sourceAccount: ADDRESS,
        asset: "USDC",
        spender: MOCK_ALLOWANCE.spender,
      });
      expect(await screen.findByText(/No allowances found/i)).toBeInTheDocument();
      expect(screen.queryByText(/DeFi Protocol/)).not.toBeInTheDocument();
      expect(api.approveAllowance).not.toHaveBeenCalled();
    });

    it("decreases to the smallest non-zero amount", async () => {
      mockClient([MOCK_ALLOWANCE], [{ ...MOCK_ALLOWANCE, amount: "0.01" }]);
      await renderAndExpand();

      fireEvent.click(decreaseTrigger());
      fireEvent.change(screen.getByLabelText("New Amount"), { target: { value: "0.01" } });
      const buttons = screen.getAllByRole("button", { name: "Decrease" });
      fireEvent.click(buttons[buttons.length - 1]);

      await waitFor(() =>
        expect(api.approveAllowance).toHaveBeenCalledWith(
          expect.objectContaining({ amount: "0.01" }),
        ),
      );
      expect(await screen.findByText("0.01")).toBeInTheDocument();
    });

    it("keeps the allowance and shows the error when the revoke fails", async () => {
      mockClient([MOCK_ALLOWANCE]);
      api.revokeAllowance.mockResolvedValue({ data: null, error: "tx_bad_seq" });
      await renderAndExpand();

      fireEvent.click(revokeTrigger());
      fireEvent.click(screen.getByTestId("confirm-revoke"));

      expect(await screen.findByText(/tx_bad_seq/)).toBeInTheDocument();
      // No reload after a failed tx.
      expect(api.getAllowances).toHaveBeenCalledTimes(1);
    });
  });

  describe("concurrent approval attempts", () => {
    it("sends only one approve when Increase is double-clicked", async () => {
      mockClient([MOCK_ALLOWANCE]);
      const tx = deferred<typeof OK>();
      api.approveAllowance.mockReturnValue(tx.promise);
      await renderAndExpand();

      const button = increaseButton();
      fireEvent.click(button);
      fireEvent.click(button);
      fireEvent.click(button);

      expect(api.approveAllowance).toHaveBeenCalledTimes(1);
      expect(increaseButton()).toHaveTextContent("Processing...");
      expect(increaseButton()).toBeDisabled();

      await act(async () => {
        tx.resolve(OK);
      });
      await waitFor(() => expect(increaseButton()).toBeEnabled());
      expect(api.approveAllowance).toHaveBeenCalledTimes(1);
    });

    it("locks Decrease and Revoke on the same allowance while an approve is in flight", async () => {
      mockClient([MOCK_ALLOWANCE]);
      const tx = deferred<typeof OK>();
      api.approveAllowance.mockReturnValue(tx.promise);
      await renderAndExpand();

      fireEvent.click(increaseButton());

      expect(decreaseTrigger()).toBeDisabled();
      expect(revokeTrigger()).toBeDisabled();
      fireEvent.click(revokeTrigger());
      expect(screen.queryByTestId("confirm-revoke")).not.toBeInTheDocument();
      expect(api.revokeAllowance).not.toHaveBeenCalled();

      await act(async () => {
        tx.resolve(OK);
      });
      await waitFor(() => expect(revokeTrigger()).toBeEnabled());
      expect(decreaseTrigger()).toBeEnabled();
    });

    it("locks Increase and Decrease while a revoke is in flight", async () => {
      mockClient([MOCK_ALLOWANCE]);
      const tx = deferred<typeof OK>();
      api.revokeAllowance.mockReturnValue(tx.promise);
      await renderAndExpand();

      fireEvent.click(revokeTrigger());
      fireEvent.click(screen.getByTestId("confirm-revoke"));

      expect(increaseButton()).toBeDisabled();
      expect(decreaseTrigger()).toBeDisabled();
      fireEvent.click(increaseButton());
      expect(api.approveAllowance).not.toHaveBeenCalled();

      await act(async () => {
        tx.resolve(OK);
      });
    });

    it("sequences back-to-back approvals: each tx and its refresh finish before the next is sent", async () => {
      mockClient([MOCK_ALLOWANCE]);
      const first = deferred<typeof OK>();
      const second = deferred<typeof OK>();
      api.approveAllowance.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
      await renderAndExpand();

      fireEvent.click(increaseButton());
      fireEvent.click(increaseButton()); // ignored: first still pending
      expect(api.approveAllowance).toHaveBeenCalledTimes(1);

      await act(async () => {
        first.resolve(OK);
      });
      await waitFor(() => expect(increaseButton()).toBeEnabled());

      fireEvent.click(increaseButton());
      expect(api.approveAllowance).toHaveBeenCalledTimes(2);
      await act(async () => {
        second.resolve(OK);
      });
      await waitFor(() => expect(api.getAllowances).toHaveBeenCalledTimes(3));

      // Order: approve #1 → refresh → approve #2 → refresh.
      const [approve1, approve2] = api.approveAllowance.mock.invocationCallOrder;
      const [, refresh1, refresh2] = api.getAllowances.mock.invocationCallOrder;
      expect(approve1).toBeLessThan(refresh1);
      expect(refresh1).toBeLessThan(approve2);
      expect(approve2).toBeLessThan(refresh2);
    });

    it("releases the lock after a failed approval so the user can retry", async () => {
      mockClient([MOCK_ALLOWANCE]);
      api.approveAllowance
        .mockRejectedValueOnce(new Error("Network timeout"))
        .mockResolvedValueOnce(OK);
      await renderAndExpand();

      fireEvent.click(increaseButton());
      expect(await screen.findByText(/Network timeout/)).toBeInTheDocument();

      // The error view replaces the list; "Try again" reloads it, and the card
      // comes back still expanded.
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(increaseButton()).toBeEnabled());
      fireEvent.click(increaseButton());
      await waitFor(() => expect(api.approveAllowance).toHaveBeenCalledTimes(2));
    });

    it("lets different allowances process independently", async () => {
      mockClient([MOCK_ALLOWANCE, OTHER_ALLOWANCE]);
      const tx = deferred<typeof OK>();
      api.approveAllowance.mockReturnValueOnce(tx.promise);
      await renderAndExpand("DeFi Protocol");

      fireEvent.click(increaseButton());
      expect(api.approveAllowance).toHaveBeenCalledTimes(1);

      // Expanding the other allowance shows enabled actions despite the pending tx.
      fireEvent.click(screen.getByText(/Other Protocol/));
      expect(increaseButton()).toBeEnabled();
      fireEvent.click(increaseButton());

      await waitFor(() => expect(api.approveAllowance).toHaveBeenCalledTimes(2));
      expect(api.approveAllowance.mock.calls[1][0]).toMatchObject({
        asset: "EURC",
        spender: OTHER_ALLOWANCE.spender,
      });

      await act(async () => {
        tx.resolve(OK);
      });
    });

    it("submits a new approval only once when the form is submitted twice", async () => {
      mockClient([MOCK_ALLOWANCE]);
      const tx = deferred<typeof OK>();
      api.approveAllowance.mockReturnValue(tx.promise);
      render(<AllowanceManager />);
      act(() => { vi.advanceTimersByTime(0); });
      await screen.findByText(/DeFi Protocol/);

      fireEvent.click(screen.getByRole("button", { name: "New allowance" }));
      const formEl = screen.getByRole("form", { name: "New allowance" });
      const form = within(formEl);
      fireEvent.change(form.getByLabelText("Token"), { target: { value: "XLM" } });
      fireEvent.change(form.getByLabelText("Spender address"), {
        target: { value: MOCK_ALLOWANCE.spender },
      });
      fireEvent.change(form.getByLabelText("Amount"), { target: { value: "10" } });

      fireEvent.submit(formEl);
      fireEvent.submit(formEl);

      expect(api.approveAllowance).toHaveBeenCalledTimes(1);
      expect(form.getByRole("button", { name: "Approving..." })).toBeDisabled();

      await act(async () => {
        tx.resolve(OK);
      });
      await waitFor(() =>
        expect(screen.queryByRole("form", { name: "New allowance" })).not.toBeInTheDocument(),
      );
      expect(api.approveAllowance).toHaveBeenCalledTimes(1);
    });
  });
});
