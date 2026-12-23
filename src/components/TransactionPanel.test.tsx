import { act,fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach,describe, expect, it, vi } from "vitest";

import { useSorokit } from "@/context/useSorokit";
import { getClient } from "@/lib/client";

import { TransactionPanel } from "./TransactionPanel";

const toastMock = vi.hoisted(() => ({ success: vi.fn() }));

vi.mock("@/context/ToastContext", () => ({
  useOptionalToast: () => toastMock,
}));

vi.mock("@/context/useSorokit", () => ({
  useSorokit: vi.fn(),
}));

vi.mock("@/lib/client", () => ({
  getClient: vi.fn(),
}));

const DEFAULT_FEE = { baseFee: "100", recommended: "100" };
const VALID_DEST = "GCEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5CHCGSNFHEYVXM3XOJMDS674JZ";
const MOCK_SOURCE = "GBRPYHIL2CI3WHGSUJGY6O7SROQOMJG7QBCACN4QPKUOQNXJDGONXHPA";

/**
 * Builds a useSorokit() mock return value with `client` wired to the
 * getClient mock. Since #452/#453/#454/#455 the panel reads `client` from
 * the useSorokit() context (via `const { client } = useSorokit()`), so a
 * plain object literal with no `client` key makes submitTransaction short-
 * circuit at `if (!address || !client)` and report "Wallet not connected".
 * Every override in this file must go through this helper.
 */
function mockUseSorokitValue(
  overrides: Record<string, unknown> = {},
): ReturnType<typeof useSorokit> {
  return {
    balances: [{ asset: "XLM", balance: "100" }],
    ...overrides,
    get client() {
      return "client" in overrides ? overrides.client : getClient();
    },
  } as unknown as ReturnType<typeof useSorokit>;
}

function mockGetClient(
  submitImpl: ReturnType<typeof vi.fn>,
  feeImpl: ReturnType<typeof vi.fn> = vi
    .fn()
    .mockResolvedValue({ data: DEFAULT_FEE, error: null }),
) {
  const clientObj = {
    transaction: {
      submit: submitImpl,
      estimateFee: feeImpl,
    },
  } as unknown as ReturnType<typeof getClient>;
  vi.mocked(getClient).mockReturnValue(clientObj);
  vi.mocked(useSorokit).mockReturnValue({
    address: MOCK_SOURCE,
    client: clientObj,
    isConnected: true,
    balances: [{ asset: "XLM", balance: "100" }],
  } as unknown as ReturnType<typeof useSorokit>);
}

/** Clicks the Send button (label varies by selected asset), waits for the confirmation modal, then confirms. */
async function reviewAndConfirm() {
  fireEvent.click(screen.getByTestId("submit-transaction"));
  await screen.findByRole("dialog", { name: /confirm transaction/i });
  // act()-wrapped: submitTransaction's state updates can land before this
  // call returns when the mocked API resolves immediately (no artificial
  // delay), which otherwise trips React's "not wrapped in act(...)" warning.
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /confirm & sign/i }));
  });
}

describe("TransactionPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useSorokit).mockReturnValue(
      mockUseSorokitValue({ address: "GABC", isConnected: true }),
    );
  });

  it("opens a confirmation modal before submitting, showing the operation, fee, and source account", async () => {
    mockGetClient(vi.fn().mockResolvedValue({ data: { hash: "h1", ledger: 1 }, error: null }));
    render(<TransactionPanel />);

    fireEvent.change(screen.getByLabelText("Destination Address"), { target: { value: VALID_DEST } });
    fireEvent.change(screen.getByLabelText("Amount (XLM)"), { target: { value: "10" } });
    fireEvent.click(screen.getByTestId("submit-transaction"));

    const dialog = await screen.findByRole("dialog", { name: /confirm transaction/i });
    expect(dialog).toHaveTextContent("Payment — 1 operation");
    expect(dialog).toHaveTextContent("Send 10 XLM to");
    expect(dialog).toHaveTextContent("100 stroops");
    expect(dialog).toHaveTextContent("GBRPYHIL...ONXHPA");
  });

  // Issue #581 — the Send Payment button submits the form natively
  // (type="submit"), linked to the form via its `form` attribute, instead of
  // re-dispatching a FormEvent handler through an unsafe `as unknown as`
  // onClick cast.
  it("renders the Send Payment button as a type=submit button tied to the form", () => {
    render(<TransactionPanel />);

    const form = document.querySelector("form");
    expect(form).not.toBeNull();
    const sendButton = screen.getByTestId("submit-transaction");
    expect(sendButton).toHaveAttribute("type", "submit");
    expect(sendButton).toHaveAttribute("form", form!.id);
  });

  it("does not submit until Confirm & Sign is clicked in the modal", async () => {
    const mockSubmit = vi.fn().mockResolvedValue({ data: { hash: "h1", ledger: 1 }, error: null });
    mockGetClient(mockSubmit);
    render(<TransactionPanel />);

    fireEvent.change(screen.getByLabelText("Destination Address"), { target: { value: VALID_DEST } });
    fireEvent.change(screen.getByLabelText("Amount (XLM)"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send (XLM|USDC)/ }));

    await screen.findByRole("dialog", { name: /confirm transaction/i });
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it("cancelling the modal does not submit and returns to the form", async () => {
    const mockSubmit = vi.fn().mockResolvedValue({ data: { hash: "h1", ledger: 1 }, error: null });
    mockGetClient(mockSubmit);
    render(<TransactionPanel />);

    fireEvent.change(screen.getByLabelText("Destination Address"), { target: { value: VALID_DEST } });
    fireEvent.change(screen.getByLabelText("Amount (XLM)"), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send (XLM|USDC)/ }));

    await screen.findByRole("dialog", { name: /confirm transaction/i });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mockSubmit).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Destination Address")).toHaveValue(VALID_DEST);
  });

  it("shows a success toast with the transaction hash after submit (#1060)", async () => {
    mockGetClient(
      vi.fn().mockResolvedValue({ data: { hash: "toasthash1", ledger: 7 }, error: null }),
    );
    render(<TransactionPanel />);

    fireEvent.change(screen.getByLabelText("Destination Address"), { target: { value: VALID_DEST } });
    fireEvent.change(screen.getByLabelText("Amount (XLM)"), { target: { value: "10" } });
    await reviewAndConfirm();

    await waitFor(() => {
      expect(toastMock.success).toHaveBeenCalledWith(
        "Transaction sent",
        expect.objectContaining({
          message: expect.stringContaining("toasthash1"),
          duration: 5000,
        }),
      );
    });
  });

  it("handles loading, success, and error states", async () => {
    const mockSubmit = vi.fn().mockImplementation(() => {
      return new Promise(resolve => {
        setTimeout(() => resolve({ data: { hash: "txhash123", ledger: 100 }, error: null }), 50);
      });
    });
    mockGetClient(mockSubmit);

    render(<TransactionPanel />);

    const destInput = screen.getByLabelText("Destination Address");
    const amountInput = screen.getByLabelText("Amount (XLM)");

    fireEvent.change(destInput, { target: { value: VALID_DEST } });
    fireEvent.change(amountInput, { target: { value: "10" } });

    await reviewAndConfirm();

    // Check success state
    expect(await screen.findByText(/Transaction submitted/i)).toBeInTheDocument();
    expect(screen.getByText("Ledger #100")).toBeInTheDocument();
    expect(screen.getByText("txhash123")).toBeInTheDocument();

    // Test "New Transaction" button resets state
    const newTxBtn = screen.getByRole("button", { name: /New Transaction/i });
    fireEvent.click(newTxBtn);

    expect(screen.getByLabelText("Destination Address")).toHaveValue("");
    expect(screen.getByLabelText("Amount (XLM)")).toHaveValue(null);
  });

  it("handles error state", async () => {
    const mockSubmit = vi.fn().mockResolvedValue({ data: null, error: "Submission rejected by network" });
    mockGetClient(mockSubmit);

    render(<TransactionPanel />);

    fireEvent.change(screen.getByLabelText("Destination Address"), { target: { value: VALID_DEST } });
    fireEvent.change(screen.getByLabelText("Amount (XLM)"), { target: { value: "10" } });

    await reviewAndConfirm();

    expect(await screen.findByText("Transaction failed")).toBeInTheDocument();
    expect(screen.getByText("Something went wrong while invoking the contract. Please try again.")).toBeInTheDocument();
  });

  it("shows a friendly message for tx_bad_seq instead of the raw result code", async () => {
    mockGetClient(
      vi.fn().mockResolvedValue({
        data: null,
        error: "Horizon submit failed: tx_bad_seq (bad sequence)",
      }),
    );
    render(<TransactionPanel />);

    fireEvent.change(screen.getByLabelText("Destination Address"), {
      target: { value: VALID_DEST },
    });
    fireEvent.change(screen.getByLabelText("Amount (XLM)"), {
      target: { value: "10" },
    });
    await reviewAndConfirm();

    expect(
      await screen.findByText("Your account sequence is out of date. Refresh and try again."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/tx_bad_seq/)).not.toBeInTheDocument();
  });

  it("shows a friendly trustline message for op_no_trust instead of the raw result code", async () => {
    mockGetClient(
      vi.fn().mockResolvedValue({
        data: null,
        error: "Horizon error: op_no_trust — account has no trustline",
      }),
    );
    render(<TransactionPanel />);

    fireEvent.change(screen.getByLabelText("Destination Address"), {
      target: { value: VALID_DEST },
    });
    fireEvent.change(screen.getByLabelText("Amount (XLM)"), {
      target: { value: "10" },
    });
    await reviewAndConfirm();

    expect(
      await screen.findByText(
        "The destination account does not trust this asset. Ask them to add a trustline, then try again.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/op_no_trust/)).not.toBeInTheDocument();
  });

  it("shows validation error for invalid destination address", async () => {
    render(<TransactionPanel />);

    const destInput = screen.getByLabelText("Destination Address");
    const amountInput = screen.getByLabelText("Amount (XLM)");
    const submitBtn = screen.getByRole("button", { name: /^Send (XLM|USDC)/ });

    // Initially no error should be visible
    expect(screen.queryByText("Stellar address must be 56 characters")).not.toBeInTheDocument();

    // Type invalid address
    fireEvent.change(destInput, { target: { value: "GDEF" } });
    fireEvent.change(amountInput, { target: { value: "10" } });

    // Validation error should show up because field is dirty and invalid
    expect(screen.getByText("Stellar address must be 56 characters")).toBeInTheDocument();
    // Submit button should be disabled because canSubmit is false
    expect(submitBtn).toBeDisabled();

    // Type valid address
    fireEvent.change(destInput, { target: { value: VALID_DEST } });
    expect(screen.queryByText("Stellar address must be 56 characters")).not.toBeInTheDocument();
    expect(submitBtn).not.toBeDisabled();
  });

  it("shows error if address is null at submit time", async () => {
    vi.mocked(useSorokit).mockReturnValue(
      mockUseSorokitValue({ address: null, isConnected: true }),
    );

    render(<TransactionPanel />);

    const destInput = screen.getByLabelText("Destination Address");
    const amountInput = screen.getByLabelText("Amount (XLM)");
    const submitBtn = screen.getByRole("button", { name: /^Send (XLM|USDC)/ });

    fireEvent.change(destInput, { target: { value: VALID_DEST } });
    fireEvent.change(amountInput, { target: { value: "10" } });

    // With no address, canSubmit is false (isConnected relies on address in
    // the real provider, but this mock sets isConnected independently) — the
    // panel should not even attempt to open the review modal.
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("shows self-payment warning when destination equals source address", async () => {
    vi.mocked(useSorokit).mockReturnValue(
      mockUseSorokitValue({
        address: VALID_DEST,
        isConnected: true,
      }),
    );

    render(<TransactionPanel />);

    const destInput = screen.getByLabelText("Destination Address");
    const amountInput = screen.getByLabelText("Amount (XLM)");
    const submitBtn = screen.getByRole("button", { name: /^Send (XLM|USDC)/ });

    fireEvent.change(destInput, {
      target: { value: VALID_DEST },
    });
    fireEvent.change(amountInput, { target: { value: "10" } });

    expect(
      screen.getByText("Destination is the same as your wallet address"),
    ).toBeInTheDocument();
    expect(submitBtn).not.toBeDisabled();
  });

  // ── Submit guard and keyboard submission (#555) ───────────────────────────
  describe("submit guard (#555)", () => {
    const validDest = VALID_DEST;

    it("disables the Send button when the destination is empty", () => {
      render(<TransactionPanel />);

      const submitBtn = screen.getByRole("button", { name: /^Send (XLM|USDC)/ });
      expect(submitBtn).toBeDisabled();

      // Even a valid amount is not enough — destination must be filled in.
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), {
        target: { value: "10" },
      });
      expect(submitBtn).toBeDisabled();

      fireEvent.change(screen.getByLabelText("Destination Address"), {
        target: { value: validDest },
      });
      expect(submitBtn).not.toBeDisabled();
    });

    it("disables the Send button when the amount is zero", () => {
      render(<TransactionPanel />);

      const submitBtn = screen.getByRole("button", { name: /^Send (XLM|USDC)/ });
      fireEvent.change(screen.getByLabelText("Destination Address"), {
        target: { value: validDest },
      });

      // Zero is below the 0.0000001 minimum, so the guard rejects it.
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), {
        target: { value: "0" },
      });
      expect(screen.getByText("Amount must be greater than 0")).toBeInTheDocument();
      expect(submitBtn).toBeDisabled();

      fireEvent.change(screen.getByLabelText("Amount (XLM)"), {
        target: { value: "0.0000001" },
      });
      expect(submitBtn).not.toBeDisabled();
    });

    it("opens the confirmation modal when Enter is pressed on the submit button", async () => {
      // jsdom does not implement implicit form submission (Enter inside a
      // text field), so the keyboard path is exercised the way a browser's
      // implicit submission lands: Enter on the focused submit button.
      const user = userEvent.setup();
      mockGetClient(
        vi.fn().mockResolvedValue({ data: { hash: "h1", ledger: 1 }, error: null }),
      );
      render(<TransactionPanel />);

      fireEvent.change(screen.getByLabelText("Destination Address"), {
        target: { value: validDest },
      });
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), {
        target: { value: "10" },
      });

      screen.getByRole("button", { name: /^Send (XLM|USDC)/ }).focus();
      await user.keyboard("{Enter}");

      expect(
        await screen.findByRole("dialog", { name: /confirm transaction/i }),
      ).toBeInTheDocument();
    });

    it("submits directly without a modal when Enter is pressed in previewMode=false", async () => {
      const user = userEvent.setup();
      const mockSubmit = vi
        .fn()
        .mockResolvedValue({ data: { hash: "h1", ledger: 1 }, error: null });
      mockGetClient(mockSubmit);
      render(<TransactionPanel previewMode={false} />);

      fireEvent.change(screen.getByLabelText("Destination Address"), {
        target: { value: validDest },
      });
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), {
        target: { value: "10" },
      });

      screen.getByRole("button", { name: /^Send (XLM|USDC)/ }).focus();
      await user.keyboard("{Enter}");

      await screen.findByText("Transaction submitted");
      expect(mockSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ destination: validDest, amount: "10" }),
      );
    });
  });

  it("shows error for amount below minimum threshold", async () => {
    render(<TransactionPanel />);

    const destInput = screen.getByLabelText("Destination Address");
    const amountInput = screen.getByLabelText("Amount (XLM)");
    const submitBtn = screen.getByRole("button", { name: /^Send (XLM|USDC)/ });

    fireEvent.change(destInput, { target: { value: VALID_DEST } });

    // Type amount below 0.0000001
    fireEvent.change(amountInput, { target: { value: "0.00000005" } });

    expect(screen.getByText("Minimum amount is 0.0000001 XLM")).toBeInTheDocument();
    expect(submitBtn).toBeDisabled();

    // Type valid amount
    fireEvent.change(amountInput, { target: { value: "0.0000001" } });
    expect(screen.queryByText("Minimum amount is 0.0000001 XLM")).not.toBeInTheDocument();
    expect(submitBtn).not.toBeDisabled();
  });

  it("shows insufficient balance error when amount exceeds XLM balance", async () => {
    vi.mocked(useSorokit).mockReturnValue({
      address: MOCK_SOURCE,
      isConnected: true,
      balances: [{ asset: "XLM", balance: "10" }],
    } as unknown as ReturnType<typeof useSorokit>);

    render(<TransactionPanel />);

    const destInput = screen.getByLabelText("Destination Address");
    const amountInput = screen.getByLabelText("Amount (XLM)");
    const submitBtn = screen.getByRole("button", { name: /^Send (XLM|USDC)/ });

    fireEvent.change(destInput, { target: { value: VALID_DEST } });

    // Type amount exceeding balance (10 XLM)
    fireEvent.change(amountInput, { target: { value: "15" } });

    expect(screen.getByText("Insufficient balance")).toBeInTheDocument();
    expect(submitBtn).toBeDisabled();

    // Type amount within balance
    fireEvent.change(amountInput, { target: { value: "5" } });
    expect(screen.queryByText("Insufficient balance")).not.toBeInTheDocument();
    expect(submitBtn).not.toBeDisabled();
  });

  describe("live balance warning badge (#686)", () => {
    it("shows a live warning badge once the amount exceeds the spendable balance", async () => {
      const mockSubmit = vi.fn();
      const feeImpl = vi
        .fn()
        .mockResolvedValue({ data: { baseFee: "100", recommended: "100" }, error: null });
      mockGetClient(mockSubmit, feeImpl);
      vi.mocked(useSorokit).mockReturnValue({
        address: MOCK_SOURCE,
        client: vi.mocked(getClient)(),
        isConnected: true,
        balances: [{ asset: "XLM", balance: "10" }],
      } as unknown as ReturnType<typeof useSorokit>);

      render(<TransactionPanel />);
      await waitFor(() => expect(feeImpl).toHaveBeenCalled());

      const amountInput = screen.getByLabelText("Amount (XLM)");
      fireEvent.change(amountInput, { target: { value: "15" } });

      expect(
        await screen.findByTestId("balance-warning-badge"),
      ).toBeInTheDocument();
    });

    it("does not show the warning badge when the amount is within the spendable balance", async () => {
      const mockSubmit = vi.fn();
      const feeImpl = vi
        .fn()
        .mockResolvedValue({ data: { baseFee: "100", recommended: "100" }, error: null });
      mockGetClient(mockSubmit, feeImpl);

      render(<TransactionPanel />);
      await waitFor(() => expect(feeImpl).toHaveBeenCalled());

      const amountInput = screen.getByLabelText("Amount (XLM)");
      fireEvent.change(amountInput, { target: { value: "5" } });

      expect(screen.queryByTestId("balance-warning-badge")).not.toBeInTheDocument();
    });

    it("does not show the warning badge before the amount field has been touched", async () => {
      const mockSubmit = vi.fn();
      const feeImpl = vi
        .fn()
        .mockResolvedValue({ data: { baseFee: "100", recommended: "100" }, error: null });
      mockGetClient(mockSubmit, feeImpl);
      vi.mocked(useSorokit).mockReturnValue({
        address: MOCK_SOURCE,
        client: vi.mocked(getClient)(),
        isConnected: true,
        balances: [{ asset: "XLM", balance: "10" }],
      } as unknown as ReturnType<typeof useSorokit>);

      render(<TransactionPanel defaultAmount="15" />);
      await waitFor(() => expect(feeImpl).toHaveBeenCalled());

      expect(screen.queryByTestId("balance-warning-badge")).not.toBeInTheDocument();
    });
  });

  it("treats an amount that leaves no room for the network fee as insufficient (#686)", async () => {
    const mockSubmit = vi.fn();
    const feeImpl = vi
      .fn()
      .mockResolvedValue({ data: { baseFee: "10000000", recommended: "10000000" }, error: null }); // 1 XLM fee
    mockGetClient(mockSubmit, feeImpl);
    vi.mocked(useSorokit).mockReturnValue({
      address: MOCK_SOURCE,
      client: vi.mocked(getClient)(),
      isConnected: true,
      balances: [{ asset: "XLM", balance: "10" }],
    } as unknown as ReturnType<typeof useSorokit>);

    render(<TransactionPanel />);
    await waitFor(() => expect(feeImpl).toHaveBeenCalled());

    const amountInput = screen.getByLabelText("Amount (XLM)");
    const submitBtn = screen.getByRole("button", { name: /^Send (XLM|USDC)/ });

    // 10 XLM balance minus a 1 XLM fee leaves 9 XLM spendable; requesting
    // all 10 must be rejected even though it's within the raw balance.
    fireEvent.change(amountInput, { target: { value: "10" } });

    await waitFor(() => {
      expect(
        screen.getByText(/amount \+ network fee exceeds available balance/i),
      ).toBeInTheDocument();
    });
    expect(submitBtn).toBeDisabled();
  });

  it("allows submission when amount is within XLM balance", async () => {
    const mockSubmit = vi.fn().mockResolvedValue({ data: { hash: "txhash123", ledger: 100 }, error: null });
    mockGetClient(mockSubmit);

    render(<TransactionPanel previewMode={false} />);

    const destInput = screen.getByLabelText("Destination Address");
    const amountInput = screen.getByLabelText("Amount (XLM)");
    const submitBtn = screen.getByRole("button", { name: /^Send (XLM|USDC)/ });

    fireEvent.change(destInput, { target: { value: VALID_DEST } });
    fireEvent.change(amountInput, { target: { value: "50" } });

    expect(submitBtn).not.toBeDisabled();
    fireEvent.click(submitBtn);

    expect(await screen.findByText("Transaction submitted")).toBeInTheDocument();
  });

  // ── Asset selector (#178) ─────────────────────────────────────────────────
  describe("asset selector", () => {
    const balances = [
      { asset: "XLM", balance: "100.0000000", assetType: "native" as const },
      {
        asset: "USDC",
        balance: "50.0000000",
        assetType: "credit_alphanum4" as const,
        assetCode: "USDC",
        assetIssuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
      },
    ];

    it("populates the asset selector with the correct asset codes from context balances", () => {
      vi.mocked(useSorokit).mockReturnValue({
        address: "GABC",
        isConnected: true, get client() { return getClient(); },
        balances,
      } as unknown as ReturnType<typeof useSorokit>);

      render(<TransactionPanel />);

      const select = screen.getByLabelText("Asset") as HTMLSelectElement;
      const optionValues = Array.from(select.options).map((o) => o.value);
      expect(optionValues).toEqual(["XLM", "USDC"]);
    });

    it("updates the submitted asset when USDC is selected", async () => {
      const mockSubmit = vi
        .fn()
        .mockResolvedValue({ data: { hash: "h1", ledger: 1 }, error: null });
      mockGetClient(mockSubmit);
      vi.mocked(useSorokit).mockReturnValue({
        address: "GABC",
        isConnected: true, get client() { return getClient(); },
        balances,
      } as unknown as ReturnType<typeof useSorokit>);

      render(<TransactionPanel />);

      const select = screen.getByLabelText("Asset");
      fireEvent.change(select, { target: { value: "USDC" } });
      expect(select).toHaveValue("USDC");
      expect(screen.getByLabelText("Amount (USDC)")).toBeInTheDocument();

      const validDest = VALID_DEST;
      fireEvent.change(screen.getByLabelText("Destination Address"), {
        target: { value: validDest },
      });
      fireEvent.change(screen.getByLabelText("Amount (USDC)"), {
        target: { value: "10" },
      });

      await reviewAndConfirm();

      await screen.findByText(/Transaction submitted/i);
      expect(mockSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ asset: "USDC" }),
      );
    });

    it("disables the asset selector when no balances are loaded", () => {
      vi.mocked(useSorokit).mockReturnValue({
        address: "GABC",
        isConnected: true, get client() { return getClient(); },
        balances: [],
      } as unknown as ReturnType<typeof useSorokit>);

      render(<TransactionPanel />);

      const select = screen.getByLabelText("Asset");
      expect(select).toBeDisabled();
      expect(select).toHaveTextContent("Loading assets…");
    });

    it("includes the asset's issuer in the submitted payload for a non-native asset (#565)", async () => {
      const mockSubmit = vi
        .fn()
        .mockResolvedValue({ data: { hash: "h1", ledger: 1 }, error: null });
      mockGetClient(mockSubmit);
      vi.mocked(useSorokit).mockReturnValue({
        address: "GABC",
        isConnected: true,
        balances,
        // getClient() here returns the object mockGetClient() just wired up
        // above; TransactionPanel reads `client` from context, not from a
        // direct getClient() call, so the mocked client has to be threaded
        // through explicitly for the submission to actually run.
        client: getClient(),
      } as unknown as ReturnType<typeof useSorokit>);

      render(<TransactionPanel />);

      fireEvent.change(screen.getByLabelText("Asset"), {
        target: { value: "USDC" },
      });
      const validDest = VALID_DEST;
      fireEvent.change(screen.getByLabelText("Destination Address"), {
        target: { value: validDest },
      });
      fireEvent.change(screen.getByLabelText("Amount (USDC)"), {
        target: { value: "10" },
      });

      await reviewAndConfirm();

      await screen.findByText("Transaction submitted");
      expect(mockSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          asset: "USDC",
          assetIssuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
        }),
      );
    });

    it("omits assetIssuer for the native XLM asset (#565)", async () => {
      const mockSubmit = vi
        .fn()
        .mockResolvedValue({ data: { hash: "h1", ledger: 1 }, error: null });
      mockGetClient(mockSubmit);
      vi.mocked(useSorokit).mockReturnValue({
        address: "GABC",
        isConnected: true,
        balances,
        client: getClient(),
      } as unknown as ReturnType<typeof useSorokit>);

      render(<TransactionPanel />);

      const validDest = VALID_DEST;
      fireEvent.change(screen.getByLabelText("Destination Address"), {
        target: { value: validDest },
      });
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), {
        target: { value: "10" },
      });

      await reviewAndConfirm();

      await screen.findByText("Transaction submitted");
      expect(mockSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ asset: "XLM", assetIssuer: undefined }),
      );
    });

    it("shows the selected asset's balance as a hint near the amount input (#565)", () => {
      vi.mocked(useSorokit).mockReturnValue({
        address: "GABC",
        isConnected: true,
        balances,
      } as unknown as ReturnType<typeof useSorokit>);

      render(<TransactionPanel />);

      expect(screen.getByText("Balance: 100.0000000 XLM")).toBeInTheDocument();

      fireEvent.change(screen.getByLabelText("Asset"), {
        target: { value: "USDC" },
      });
      expect(screen.getByText("Balance: 50.0000000 USDC")).toBeInTheDocument();
    });
  });

  // ── Acceptance criteria ────────────────────────────────────────────────────
  describe("acceptance criteria", () => {
    it("AC1: Send button is disabled when destination field is empty", () => {
      render(<TransactionPanel />);

      const sendBtn = screen.getByRole("button", { name: /^Send (XLM|USDC)/ });
      // destination is empty by default — button must be disabled
      expect(sendBtn).toBeDisabled();

      // filling the destination (and a valid amount) re-enables it
      fireEvent.change(screen.getByLabelText("Destination Address"), {
        target: { value: VALID_DEST },
      });
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), {
        target: { value: "1" },
      });
      expect(sendBtn).not.toBeDisabled();
    });

    it("AC2: Send button is disabled when amount is 0", () => {
      render(<TransactionPanel />);

      const sendBtn = screen.getByRole("button", { name: /^Send (XLM|USDC)/ });
      fireEvent.change(screen.getByLabelText("Destination Address"), {
        target: { value: VALID_DEST },
      });

      // amount = 0 → below the 0.0000001 minimum → canSubmit is false
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), {
        target: { value: "0" },
      });
      expect(sendBtn).toBeDisabled();
    });

    it("AC2: Send button is disabled when amount is negative", () => {
      render(<TransactionPanel />);

      const sendBtn = screen.getByRole("button", { name: /^Send (XLM|USDC)/ });
      fireEvent.change(screen.getByLabelText("Destination Address"), {
        target: { value: VALID_DEST },
      });

      // negative amount → isAmountValid is false → canSubmit is false
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), {
        target: { value: "-5" },
      });
      expect(sendBtn).toBeDisabled();
    });

    it("accepts 7 decimal places and rejects 8 decimal places", () => {
      render(<TransactionPanel />);

      const sendBtn = screen.getByTestId("submit-transaction");
      fireEvent.change(screen.getByLabelText("Destination Address"), {
        target: { value: VALID_DEST },
      });

      // 7 decimals accepted
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), {
        target: { value: "1.1234567" },
      });
      expect(screen.queryByText(/Amount cannot exceed 7 decimal places/i)).not.toBeInTheDocument();
      expect(sendBtn).not.toBeDisabled();

      // 8 decimals rejected
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), {
        target: { value: "1.12345678" },
      });
      expect(screen.getByText(/Amount cannot exceed 7 decimal places/i)).toBeInTheDocument();
      expect(sendBtn).toBeDisabled();
    });

    it("AC3: Successful submit renders the transaction hash in the success panel", async () => {
      const TX_HASH = "abc123def456abc123def456abc123def456abc123def456abc123def456";
      const mockSubmit = vi
        .fn()
        .mockResolvedValue({ data: { hash: TX_HASH, ledger: 42 }, error: null });
      mockGetClient(mockSubmit);

      render(<TransactionPanel />);

      fireEvent.change(screen.getByLabelText("Destination Address"), {
        target: { value: VALID_DEST },
      });
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), {
        target: { value: "5" },
      });

      await reviewAndConfirm();

      // Success panel must display the transaction hash
      expect(await screen.findByText("Transaction submitted")).toBeInTheDocument();
      expect(screen.getByText(TX_HASH)).toBeInTheDocument();
    });

    it("AC4: Failed submit renders the error message in the error panel", async () => {
      const ERROR_MSG = "op_underfunded";
      const mockSubmit = vi
        .fn()
        .mockResolvedValue({ data: null, error: ERROR_MSG });
      mockGetClient(mockSubmit);

      render(<TransactionPanel />);

      fireEvent.change(screen.getByLabelText("Destination Address"), {
        target: { value: VALID_DEST },
      });
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), {
        target: { value: "5" },
      });

      await reviewAndConfirm();

      expect(await screen.findByText("Transaction failed")).toBeInTheDocument();
      expect(screen.getByText("Insufficient balance to submit this transaction. Add more XLM and try again.")).toBeInTheDocument();
    });

    it("AC5: clicking 'New Transaction' after success resets the form back to idle state", async () => {
      const mockSubmit = vi
        .fn()
        .mockResolvedValue({ data: { hash: "somehash", ledger: 1 }, error: null });
      mockGetClient(mockSubmit);

      render(<TransactionPanel />);

      fireEvent.change(screen.getByLabelText("Destination Address"), {
        target: { value: VALID_DEST },
      });
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), {
        target: { value: "5" },
      });

      await reviewAndConfirm();
      await screen.findByText("Transaction submitted");

      // The idle form (destination input) should NOT be present yet
      expect(screen.queryByLabelText("Destination Address")).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "New Transaction" }));

      // After reset the idle form is shown again
      expect(screen.getByLabelText("Destination Address")).toBeInTheDocument();
      // Success panel is gone
      expect(screen.queryByText("Transaction submitted")).not.toBeInTheDocument();
      // Send button is disabled because fields are empty
      expect(screen.getByRole("button", { name: /^Send (XLM|USDC)/ })).toBeDisabled();
    });

    it("AC5: clicking 'New Transaction' after error resets the form back to idle state", async () => {
      const mockSubmit = vi
        .fn()
        .mockResolvedValue({ data: null, error: "Insufficient balance" });
      mockGetClient(mockSubmit);

      render(<TransactionPanel />);

      fireEvent.change(screen.getByLabelText("Destination Address"), {
        target: { value: VALID_DEST },
      });
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), {
        target: { value: "5" },
      });

      await reviewAndConfirm();
      await screen.findByText("Transaction failed");

      fireEvent.click(screen.getByRole("button", { name: "New Transaction" }));

      // Error panel is gone, idle form is shown
      expect(screen.queryByText("Transaction failed")).not.toBeInTheDocument();
      expect(screen.getByLabelText("Destination Address")).toBeInTheDocument();
    });

    it("AC6: pressing Enter inside the destination field submits the form (opens review modal)", async () => {
      mockGetClient(
        vi.fn().mockResolvedValue({ data: { hash: "h1", ledger: 1 }, error: null }),
      );

      render(<TransactionPanel />);

      fireEvent.change(screen.getByLabelText("Destination Address"), {
        target: { value: VALID_DEST },
      });
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), {
        target: { value: "5" },
      });

      // Enter key on the destination field should trigger form onSubmit → handleReview
      fireEvent.submit(screen.getByLabelText("Destination Address").closest("form")!);

      expect(
        await screen.findByRole("dialog", { name: /confirm transaction/i }),
      ).toBeInTheDocument();
    });

    it("AC6: pressing Enter inside the amount field submits the form (opens review modal)", async () => {
      mockGetClient(
        vi.fn().mockResolvedValue({ data: { hash: "h1", ledger: 1 }, error: null }),
      );

      render(<TransactionPanel />);

      fireEvent.change(screen.getByLabelText("Destination Address"), {
        target: { value: VALID_DEST },
      });
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), {
        target: { value: "5" },
      });

      // Enter key on the amount field triggers form onSubmit → handleReview
      fireEvent.submit(screen.getByLabelText("Amount (XLM)").closest("form")!);

      expect(
        await screen.findByRole("dialog", { name: /confirm transaction/i }),
      ).toBeInTheDocument();
    });
  });

  describe("success state details", () => {
    it("shows a Successful badge and an explorer link on a known network", async () => {
      const mockSubmit = vi
        .fn()
        .mockResolvedValue({ data: { hash: "txhash123", ledger: 100 }, error: null });
      mockGetClient(mockSubmit);
      vi.mocked(useSorokit).mockReturnValue({
        address: "GABC",
        isConnected: true,
        client: getClient(),
        balances: [{ asset: "XLM", balance: "100" }],
        network: {
          name: "testnet",
          passphrase: "Test SDF Network ; September 2015",
          rpcUrl: "https://soroban-testnet.stellar.org",
          horizonUrl: "https://horizon-testnet.stellar.org",
        },
      } as unknown as ReturnType<typeof useSorokit>);

      render(<TransactionPanel />);

      const validDest = VALID_DEST;
      fireEvent.change(screen.getByLabelText("Destination Address"), { target: { value: validDest } });
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), { target: { value: "10" } });

      await reviewAndConfirm();
      await screen.findByText(/Transaction submitted/i);

      expect(screen.getByText("Successful")).toBeInTheDocument();
      const link = screen.getByRole("link", { name: /view on stellar expert/i });
      expect(link).toHaveAttribute(
        "href",
        "https://testnet.stellar.expert/explorer/public/tx/txhash123",
      );
    });
  });

  describe("default prop pre-fill (#351)", () => {
    it("pre-fills the destination input from defaultDestination", () => {
      const validDest = VALID_DEST;
      render(<TransactionPanel defaultDestination={validDest} />);
      expect(screen.getByLabelText("Destination Address")).toHaveValue(validDest);
    });

    it("pre-fills the amount input from defaultAmount", () => {
      render(<TransactionPanel defaultAmount="42.5" />);
      expect(screen.getByLabelText("Amount (XLM)")).toHaveValue(42.5);
    });

    it("pre-fills the memo input from defaultMemo", () => {
      render(<TransactionPanel defaultMemo="Invoice #1001" />);
      expect(screen.getByLabelText("Memo (optional)")).toHaveValue("Invoice #1001");
    });

    it("leaves all fields empty when no defaults are provided", () => {
      render(<TransactionPanel />);
      expect(screen.getByLabelText("Destination Address")).toHaveValue("");
      expect(screen.getByLabelText("Amount (XLM)")).toHaveValue(null);
      expect(screen.getByLabelText("Memo (optional)")).toHaveValue("");
    });
  });

  describe("onSuccess / onError callbacks (#351)", () => {
    it("calls onSuccess with the transaction result after a successful submit", async () => {
      const txResult = { hash: "txhash123", ledger: 100 };
      const mockSubmit = vi.fn().mockResolvedValue({ data: txResult, error: null });
      mockGetClient(mockSubmit);
      const onSuccess = vi.fn();
      const onError = vi.fn();

      render(<TransactionPanel onSuccess={onSuccess} onError={onError} />);

      const validDest = VALID_DEST;
      fireEvent.change(screen.getByLabelText("Destination Address"), { target: { value: validDest } });
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), { target: { value: "10" } });

      await reviewAndConfirm();
      await screen.findByText(/Transaction submitted/i);

      expect(onSuccess).toHaveBeenCalledWith(txResult);
      expect(onError).not.toHaveBeenCalled();
    });

    it("calls onError with the error message when the API returns an error", async () => {
      const mockSubmit = vi.fn().mockResolvedValue({ data: null, error: "Insufficient balance" });
      mockGetClient(mockSubmit);
      const onSuccess = vi.fn();
      const onError = vi.fn();

      render(<TransactionPanel onSuccess={onSuccess} onError={onError} />);

      const validDest = VALID_DEST;
      fireEvent.change(screen.getByLabelText("Destination Address"), { target: { value: validDest } });
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), { target: { value: "10" } });

      await reviewAndConfirm();
      await screen.findByText("Transaction failed");

      await waitFor(() => { expect(onError).toHaveBeenCalledWith("Insufficient balance to submit this transaction. Add more XLM and try again."); });
      expect(onSuccess).not.toHaveBeenCalled();
    });

    it("calls onError with the thrown error's message when submit rejects", async () => {
      const mockSubmit = vi.fn().mockRejectedValue(new Error("Network unreachable"));
      mockGetClient(mockSubmit);
      const onSuccess = vi.fn();
      const onError = vi.fn();

      render(<TransactionPanel onSuccess={onSuccess} onError={onError} />);

      const validDest = VALID_DEST;
      fireEvent.change(screen.getByLabelText("Destination Address"), { target: { value: validDest } });
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), { target: { value: "10" } });

      await reviewAndConfirm();
      await screen.findByText("Transaction failed");

      await waitFor(() => { expect(onError).toHaveBeenCalledWith("Something went wrong while invoking the contract. Please try again."); });
      expect(onSuccess).not.toHaveBeenCalled();
    });

    it("does not throw when onSuccess/onError are not provided", async () => {
      const mockSubmit = vi.fn().mockResolvedValue({ data: { hash: "h1", ledger: 1 }, error: null });
      mockGetClient(mockSubmit);

      render(<TransactionPanel />);

      const validDest = VALID_DEST;
      fireEvent.change(screen.getByLabelText("Destination Address"), { target: { value: validDest } });
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), { target: { value: "10" } });

      await reviewAndConfirm();
      expect(await screen.findByText(/Transaction submitted/i)).toBeInTheDocument();
    });
  });

  describe("memo character counter (#351)", () => {
    it("shows the counter in the default (non-red) color under 28 bytes", () => {
      render(<TransactionPanel />);
      const memoInput = screen.getByLabelText("Memo (optional)");
      fireEvent.change(memoInput, { target: { value: "a".repeat(27) } });

      const counter = screen.getByText("27/28 bytes");
      expect(counter.className).toContain("text-ink-3");
      expect(counter.className).not.toContain("text-red");
    });

    it("turns the counter red at exactly 28 bytes", () => {
      render(<TransactionPanel />);
      const memoInput = screen.getByLabelText("Memo (optional)");
      fireEvent.change(memoInput, { target: { value: "a".repeat(28) } });

      const counter = screen.getByText("28/28 bytes");
      expect(counter.className).toContain("text-red");
    });

    it("does not render a counter for memo type ID or None", () => {
      render(<TransactionPanel />);
      fireEvent.change(screen.getByLabelText("Memo type"), { target: { value: "none" } });
      expect(screen.queryByText(/^\d+\/28 bytes$/)).not.toBeInTheDocument();
    });
  });

  describe("28-byte memo enforcement (#686)", () => {
    it("prevents typing more than 28 bytes for a text memo", () => {
      render(<TransactionPanel />);
      const memoInput = screen.getByLabelText("Memo (optional)") as HTMLInputElement;
      fireEvent.change(memoInput, { target: { value: "a".repeat(40) } });

      expect(memoInput.value).toHaveLength(28);
      expect(screen.getByText("28/28 bytes")).toBeInTheDocument();
    });

    it("truncates by UTF-8 byte count, not character count, for multi-byte memos", () => {
      render(<TransactionPanel />);
      const memoInput = screen.getByLabelText("Memo (optional)") as HTMLInputElement;
      // Each "é" is 2 bytes, so 20 of them (40 bytes) must truncate to 14
      // characters (28 bytes) — not 28 characters (56 bytes).
      fireEvent.change(memoInput, { target: { value: "é".repeat(20) } });

      expect(memoInput.value).toBe("é".repeat(14));
      expect(screen.getByText("28/28 bytes")).toBeInTheDocument();
    });

    it("does not truncate an ID memo, only text memos", () => {
      render(<TransactionPanel />);
      fireEvent.change(screen.getByLabelText("Memo type"), { target: { value: "id" } });
      const memoInput = screen.getByLabelText("Memo ID") as HTMLInputElement;
      fireEvent.change(memoInput, { target: { value: "123456789012345678901234567890" } });

      expect(memoInput.value).toBe("123456789012345678901234567890");
    });
  });

  // ── previewMode (#315) ──────────────────────────────────────────────────────
  describe("previewMode", () => {
    it("submits directly without a confirmation modal when previewMode is false", async () => {
      const mockSubmit = vi
        .fn()
        .mockResolvedValue({ data: { hash: "txhash123", ledger: 100 }, error: null });
      mockGetClient(mockSubmit);
      vi.mocked(useSorokit).mockReturnValue({
        address: "GABC",
        isConnected: true,
        network: { name: "testnet", passphrase: "x", rpcUrl: "x", horizonUrl: "x" },
        balances: [{ asset: "XLM", balance: "100" }],
        client: getClient(),
      } as unknown as ReturnType<typeof useSorokit>);

      render(<TransactionPanel previewMode={false} />);

      const validDest = VALID_DEST;
      fireEvent.change(screen.getByLabelText("Destination Address"), { target: { value: validDest } });
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), { target: { value: "10" } });

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /^Send (XLM|USDC)/ }));
      });

      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      await screen.findByText(/Transaction submitted/i);
      expect(mockSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ destination: validDest, amount: "10" }),
      );
    });

    it("shows a confirmation modal by default (previewMode omitted)", async () => {
      mockGetClient(vi.fn().mockResolvedValue({ data: { hash: "h1", ledger: 1 }, error: null }));
      render(<TransactionPanel />);

      const validDest = VALID_DEST;
      fireEvent.change(screen.getByLabelText("Destination Address"), { target: { value: validDest } });
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), { target: { value: "10" } });
      fireEvent.click(screen.getByRole("button", { name: /^Send (XLM|USDC)/ }));

      expect(await screen.findByRole("dialog", { name: /confirm transaction/i })).toBeInTheDocument();
    });
  });

  // ── Asset-specific Send button label (#343) ────────────────────────────────
  describe("send button label is asset-specific (#343)", () => {
    const balances = [
      { asset: "XLM", balance: "100.0000000", assetType: "native" as const },
      {
        asset: "USDC",
        balance: "50.0000000",
        assetType: "credit_alphanum4" as const,
        assetCode: "USDC",
        assetIssuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
      },
    ];

    it("renders 'Send XLM' when only XLM is available", () => {
      render(<TransactionPanel />);
      expect(
        screen.getByRole("button", { name: "Send XLM" }),
      ).toBeInTheDocument();
    });

    it("renders 'Send XLM' while XLM is the selected asset (multi-balance wallet)", () => {
      vi.mocked(useSorokit).mockReturnValue({
        address: "GABC",
        isConnected: true, get client() { return getClient(); },
        balances,
      } as unknown as ReturnType<typeof useSorokit>);

      render(<TransactionPanel />);
      expect(
        screen.getByRole("button", { name: "Send XLM" }),
      ).toBeInTheDocument();
    });

    it("renders 'Send USDC' once the user switches the asset select to USDC", () => {
      vi.mocked(useSorokit).mockReturnValue({
        address: "GABC",
        isConnected: true, get client() { return getClient(); },
        balances,
      } as unknown as ReturnType<typeof useSorokit>);

      render(<TransactionPanel />);
      fireEvent.change(screen.getByLabelText("Asset"), {
        target: { value: "USDC" },
      });
      expect(screen.getByRole("button", { name: "Send USDC" })).toBeInTheDocument();
    });
  });

  describe("success state details (#563)", () => {
    it("gives both explorer links an accessible aria-label (#563)", async () => {
      const mockSubmit = vi
        .fn()
        .mockResolvedValue({ data: { hash: "txhash123", ledger: 100 }, error: null });
      mockGetClient(mockSubmit);
      vi.mocked(useSorokit).mockReturnValue({
        address: "GABC",
        isConnected: true,
        network: { name: "testnet", passphrase: "x", rpcUrl: "x", horizonUrl: "x" },
        balances: [{ asset: "XLM", balance: "100" }],
        client: getClient(),
      } as unknown as ReturnType<typeof useSorokit>);

      render(<TransactionPanel />);

      const validDest = VALID_DEST;
      fireEvent.change(screen.getByLabelText("Destination Address"), { target: { value: validDest } });
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), { target: { value: "10" } });

      await reviewAndConfirm();
      await screen.findByText("Transaction submitted");

      // Scoped to the two links this change touches — TransactionStatusTracker
      // renders its own separate explorer link lower in the panel.
      const hashLink = screen.getByText("txhash123").closest("a")!;
      const badgeLink = screen.getByRole("link", {
        name: /view on stellar expert/i,
      });
      for (const link of [hashLink, badgeLink]) {
        expect(link).toHaveAccessibleName(expect.stringContaining("txhash123"));
        expect(link).toHaveAccessibleName(expect.stringMatching(/opens in a new tab/i));
      }
    });
  });

  // ── double-submit protection (#895) ────────────────────────────────────────
  // Rapid clicks on Send can both fire before React re-renders the button into
  // its loading/disabled visual state, since that state update only takes
  // effect on the next render. A synchronous ref guard (isSubmittingRef) must
  // block the second click immediately, independent of any state update.
  //
  // Dispatching the two clicks via separate fireEvent.click() calls does NOT
  // reproduce this race: each fireEvent.click() is individually wrapped in
  // act(), which flushes React's state update (and the resulting `disabled`
  // DOM attribute) before the call returns, so the second fireEvent.click()
  // lands on an already-disabled native button and never reaches the handler
  // regardless of isSubmittingRef. To faithfully simulate two physical clicks
  // landing before React commits, both native click events are dispatched
  // inside a single act() call so React only flushes once both handlers have
  // already run synchronously.
  describe("double-submit protection (#895)", () => {
    function clickTwiceBeforeReactFlushes(button: HTMLElement) {
      act(() => {
        button.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
        button.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      });
    }

    it("only triggers one fee simulation when Send is clicked twice in rapid succession (previewMode)", async () => {
      const feeImpl = vi.fn().mockResolvedValue({ data: DEFAULT_FEE, error: null });
      mockGetClient(
        vi.fn().mockResolvedValue({ data: { hash: "h1", ledger: 1 }, error: null }),
        feeImpl,
      );
      render(<TransactionPanel />);

      fireEvent.change(screen.getByLabelText("Destination Address"), { target: { value: VALID_DEST } });
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), { target: { value: "10" } });

      // Both clicks are dispatched before React has a chance to flush the
      // first buildPreview() call's state update and re-render the button.
      // Without the synchronous ref guard, both clicks would each call
      // estimateFee() once (the initial on-mount call plus one per
      // buildPreview), i.e. 3 total instead of 2.
      const sendButton = screen.getByRole("button", { name: /^Send (XLM|USDC)/ });
      clickTwiceBeforeReactFlushes(sendButton);

      await screen.findByRole("dialog", { name: /confirm transaction/i });

      // One call on mount (balance-warning fee fetch) + exactly one from
      // buildPreview(), never two, despite the double click.
      expect(feeImpl).toHaveBeenCalledTimes(2);
    });

    it("only submits once when Send is double-clicked in rapid succession (previewMode=false)", async () => {
      const mockSubmit = vi.fn().mockImplementation(
        () =>
          new Promise((resolve) =>
            setTimeout(
              () => resolve({ data: { hash: "txhash123", ledger: 100 }, error: null }),
              20,
            ),
          ),
      );
      mockGetClient(mockSubmit);
      vi.mocked(useSorokit).mockReturnValue({
        address: "GABC",
        isConnected: true,
        network: { name: "testnet", passphrase: "x", rpcUrl: "x", horizonUrl: "x" },
        balances: [{ asset: "XLM", balance: "100" }],
        client: getClient(),
      } as unknown as ReturnType<typeof useSorokit>);

      render(<TransactionPanel previewMode={false} />);

      fireEvent.change(screen.getByLabelText("Destination Address"), { target: { value: VALID_DEST } });
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), { target: { value: "10" } });

      const sendButton = screen.getByRole("button", { name: /^Send (XLM|USDC)/ });
      // Both clicks dispatched before React has rendered the button into its
      // disabled/loading state.
      clickTwiceBeforeReactFlushes(sendButton);

      await screen.findByText(/Transaction submitted/i);

      expect(mockSubmit).toHaveBeenCalledTimes(1);
    });
  });

  // ── Multi-Send feature (#1147) ──────────────────────────────────────────
  describe("Multi-Send feature (#1147)", () => {
    it("switches to Multi-Send mode when the tab is clicked", () => {
      render(<TransactionPanel />);
      expect(screen.queryByTestId("multi-send-table")).not.toBeInTheDocument();

      fireEvent.click(screen.getByTestId("tab-multi-send"));
      expect(screen.getByTestId("multi-send-table")).toBeInTheDocument();
      expect(screen.getByText("Multi-Recipient Payments")).toBeInTheDocument();
    });

    it("allows adding and removing recipient rows", () => {
      render(<TransactionPanel defaultMode="multi" />);
      expect(screen.getAllByPlaceholderText("G...").length).toBe(2);

      fireEvent.click(screen.getByTestId("add-recipient-row"));
      expect(screen.getAllByPlaceholderText("G...").length).toBe(3);

      fireEvent.click(screen.getByTestId("multi-send-remove-2"));
      expect(screen.getAllByPlaceholderText("G...").length).toBe(2);
    });

    it("executes batch submit and tracks progress across multiple recipients", async () => {
      const mockSubmit = vi.fn().mockResolvedValue({
        data: { hash: "batch-tx-hash", ledger: 101, successful: true },
        error: null,
      });
      mockGetClient(mockSubmit);

      render(<TransactionPanel defaultMode="multi" />);

      const destInputs = screen.getAllByPlaceholderText("G...");
      const amountInputs = screen.getAllByPlaceholderText("0.00");

      fireEvent.change(destInputs[0], { target: { value: VALID_DEST } });
      fireEvent.change(amountInputs[0], { target: { value: "10" } });

      const secondDest = "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ";
      fireEvent.change(destInputs[1], { target: { value: secondDest } });
      fireEvent.change(amountInputs[1], { target: { value: "20" } });

      const submitBtn = screen.getByTestId("submit-batch");
      expect(submitBtn).not.toBeDisabled();

      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(mockSubmit).toHaveBeenCalledTimes(2);
      });

      await waitFor(() => {
        expect(screen.getByTestId("batch-all-success-alert")).toBeInTheDocument();
        expect(screen.getAllByText("Sent").length).toBe(2);
      });
    });

    it("handles partial failure gracefully and allows retrying failed rows", async () => {
      let callCount = 0;
      const mockSubmit = vi.fn().mockImplementation(() => {
        callCount++;
        if (callCount === 2) {
          return Promise.resolve({
            data: null,
            error: "Destination account does not exist",
          });
        }
        return Promise.resolve({
          data: { hash: `batch-tx-${callCount}`, ledger: 102, successful: true },
          error: null,
        });
      });
      mockGetClient(mockSubmit);

      render(<TransactionPanel defaultMode="multi" />);

      const destInputs = screen.getAllByPlaceholderText("G...");
      const amountInputs = screen.getAllByPlaceholderText("0.00");

      fireEvent.change(destInputs[0], { target: { value: VALID_DEST } });
      fireEvent.change(amountInputs[0], { target: { value: "5" } });

      const secondDest = "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ";
      fireEvent.change(destInputs[1], { target: { value: secondDest } });
      fireEvent.change(amountInputs[1], { target: { value: "15" } });

      fireEvent.click(screen.getByTestId("submit-batch"));

      await waitFor(() => {
        expect(screen.getByTestId("batch-partial-failure-alert")).toBeInTheDocument();
      });

      expect(screen.getByText("Sent")).toBeInTheDocument();
      expect(screen.getByText("Failed")).toBeInTheDocument();

      // Retry failed batch button appears
      const retryBtn = screen.getByTestId("retry-failed-batch");
      expect(retryBtn).toBeInTheDocument();

      // Now make second submission succeed on retry
      mockSubmit.mockResolvedValueOnce({
        data: { hash: "batch-tx-retry", ledger: 103, successful: true },
        error: null,
      });

      fireEvent.click(retryBtn);

      await waitFor(() => {
        expect(mockSubmit).toHaveBeenCalledTimes(3);
      });
    });
  });

  // ── Network switch mid-transaction (#1166) ──────────────────────────────
  describe("network switch mid-transaction (#1166)", () => {
    it("cancels and resets in-flight transaction when network switches", async () => {
      let resolveSubmit: (val: unknown) => void;
      const pendingSubmit = new Promise((resolve) => {
        resolveSubmit = resolve;
      });
      const mockSubmit = vi.fn().mockReturnValue(pendingSubmit);
      mockGetClient(mockSubmit);

      const sorokitMock = {
        address: "GABC",
        isConnected: true,
        network: { name: "testnet", passphrase: "test", rpcUrl: "x", horizonUrl: "x" },
        balances: [{ asset: "XLM", balance: "100" }],
        client: getClient(),
      };
      vi.mocked(useSorokit).mockReturnValue(sorokitMock as unknown as ReturnType<typeof useSorokit>);

      const { rerender } = render(<TransactionPanel previewMode={false} />);

      fireEvent.change(screen.getByLabelText("Destination Address"), { target: { value: VALID_DEST } });
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), { target: { value: "10" } });

      fireEvent.click(screen.getByTestId("submit-transaction"));

      expect(screen.getByText("Submitting…")).toBeInTheDocument();

      // Mid-transaction, network switches to mainnet
      vi.mocked(useSorokit).mockReturnValue({
        ...sorokitMock,
        network: { name: "mainnet", passphrase: "pub", rpcUrl: "y", horizonUrl: "y" },
      } as unknown as ReturnType<typeof useSorokit>);

      rerender(<TransactionPanel previewMode={false} />);

      await waitFor(() => {
        expect(screen.getByText(/Transaction cancelled due to network switch/i)).toBeInTheDocument();
      });

      // Transaction state reset: submit button is back and no longer in Submitting... state
      expect(screen.queryByText("Submitting…")).not.toBeInTheDocument();
      await act(async () => {
        resolveSubmit!({ data: { hash: "late-hash" }, error: null });
      });
      expect(screen.queryByText("late-hash")).not.toBeInTheDocument();
      resolveSubmit!({ data: { hash: "late-hash" }, error: null });
    });
  });

  describe("Transaction Templates (#1146)", () => {
    beforeEach(() => {
      localStorage.clear();
    });

    it("saves a template to localStorage when 'Save as Template' is clicked", async () => {
      render(<TransactionPanel />);
      fireEvent.change(screen.getByLabelText("Destination Address"), { target: { value: VALID_DEST } });
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), { target: { value: "15" } });

      const saveBtn = screen.getByTestId("save-template-button");
      expect(saveBtn).not.toBeDisabled();
      fireEvent.click(saveBtn);

      const nameInput = screen.getByLabelText("Template Name");
      fireEvent.change(nameInput, { target: { value: "Donation" } });
      fireEvent.click(screen.getByTestId("confirm-save-template-button"));

      const raw = localStorage.getItem("sorokit:transaction-templates");
      expect(raw).toBeTruthy();
      const templates = JSON.parse(raw!);
      expect(templates).toHaveLength(1);
      expect(templates[0].name).toBe("Donation");
      expect(templates[0].destination).toBe(VALID_DEST);
      expect(templates[0].amount).toBe("15");
    });

    it("displays templates in a dropdown and populates form upon selection", async () => {
      localStorage.setItem(
        "sorokit:transaction-templates",
        JSON.stringify([
          {
            id: "tpl-1",
            name: "Office Rent",
            destination: VALID_DEST,
            amount: "42",
            asset: "XLM",
            memoType: "text",
            memo: "Rent Nov",
            createdAt: Date.now(),
          },
        ]),
      );

      render(<TransactionPanel />);
      const select = screen.getByTestId("templates-dropdown");
      expect(select).toBeInTheDocument();

      fireEvent.change(select, { target: { value: "tpl-1" } });

      expect(screen.getByLabelText("Destination Address")).toHaveValue(VALID_DEST);
      expect(screen.getByLabelText("Amount (XLM)")).toHaveValue(42);
      expect(screen.getByLabelText("Memo (optional)")).toHaveValue("Rent Nov");
    });

    it("allows deleting a template from localStorage", async () => {
      localStorage.setItem(
        "sorokit:transaction-templates",
        JSON.stringify([
          {
            id: "tpl-del",
            name: "To Delete",
            destination: VALID_DEST,
            amount: "10",
            asset: "XLM",
            createdAt: Date.now(),
          },
        ]),
      );

      render(<TransactionPanel />);
      const select = screen.getByTestId("templates-dropdown");
      fireEvent.change(select, { target: { value: "tpl-del" } });

      const deleteBtn = screen.getByTestId("delete-template-btn");
      expect(deleteBtn).toBeInTheDocument();
      fireEvent.click(deleteBtn);

      const raw = localStorage.getItem("sorokit:transaction-templates");
      expect(JSON.parse(raw!)).toEqual([]);
    });
  });

  describe("Scheduled Transactions (#1145)", () => {
    beforeEach(() => {
      localStorage.clear();
      vi.useRealTimers();
    });

    it("has a date/time picker and saves a scheduled transaction to localStorage", async () => {
      render(<TransactionPanel />);
      const picker = screen.getByTestId("schedule-datetime-picker");
      expect(picker).toBeInTheDocument();

      fireEvent.change(screen.getByLabelText("Destination Address"), { target: { value: VALID_DEST } });
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), { target: { value: "25" } });
      fireEvent.change(picker, { target: { value: "2026-12-01T10:00" } });

      const submitBtn = screen.getByTestId("submit-transaction");
      expect(submitBtn).toHaveTextContent("Schedule XLM");
      fireEvent.click(submitBtn);

      const raw = localStorage.getItem("sorokit:scheduled-transactions");
      expect(raw).toBeTruthy();
      const scheduled = JSON.parse(raw!);
      expect(scheduled).toHaveLength(1);
      expect(scheduled[0].amount).toBe("25");
      expect(scheduled[0].destination).toBe(VALID_DEST);
      expect(scheduled[0].status).toBe("pending");
      expect(scheduled[0].scheduledTime).toBe("2026-12-01T10:00");
    });

    it("renders the scheduled transactions list", async () => {
      localStorage.setItem(
        "sorokit:scheduled-transactions",
        JSON.stringify([
          {
            id: "sched-1",
            destination: VALID_DEST,
            amount: "50",
            asset: "XLM",
            scheduledTime: "2026-12-01T12:00",
            status: "pending",
            createdAt: Date.now(),
          },
        ]),
      );

      render(<TransactionPanel />);
      const list = screen.getByTestId("scheduled-transactions-list");
      expect(list).toBeInTheDocument();
      expect(screen.getByText("50 XLM")).toBeInTheDocument();
      expect(screen.getByText("pending")).toBeInTheDocument();
    });

    it("allows cancelling a scheduled transaction", async () => {
      localStorage.setItem(
        "sorokit:scheduled-transactions",
        JSON.stringify([
          {
            id: "sched-cancel",
            destination: VALID_DEST,
            amount: "30",
            asset: "XLM",
            scheduledTime: "2026-12-05T09:00",
            status: "pending",
            createdAt: Date.now(),
          },
        ]),
      );

      render(<TransactionPanel />);
      const cancelBtn = screen.getByTestId("cancel-scheduled-tx-sched-cancel");
      fireEvent.click(cancelBtn);

      const raw = localStorage.getItem("sorokit:scheduled-transactions");
      const scheduled = JSON.parse(raw!);
      expect(scheduled[0].status).toBe("cancelled");
    });

    it("automatically executes due scheduled transactions", async () => {
      const mockSubmit = vi
        .fn()
        .mockResolvedValue({ data: { hash: "sched-hash-1", ledger: 200 }, error: null });
      mockGetClient(mockSubmit);

      // A transaction scheduled in the past
      localStorage.setItem(
        "sorokit:scheduled-transactions",
        JSON.stringify([
          {
            id: "sched-due",
            destination: VALID_DEST,
            amount: "10",
            asset: "XLM",
            scheduledTime: new Date(Date.now() - 1000).toISOString(),
            status: "pending",
            createdAt: Date.now() - 5000,
          },
        ]),
      );

      render(<TransactionPanel />);

      await waitFor(() => {
        expect(mockSubmit).toHaveBeenCalled();
      });

      const raw = localStorage.getItem("sorokit:scheduled-transactions");
      const scheduled = JSON.parse(raw!);
      expect(scheduled[0].status).toBe("executed");
      expect(scheduled[0].txHash).toBe("sched-hash-1");
    });
  });

  it("shows saved payment favorites on focus and supports removing them", () => {
    const destination = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
    localStorage.setItem("sorokit.favorite-recipients", JSON.stringify([destination]));
    try {
      render(<TransactionPanel />);
      const field = screen.getByLabelText("Destination Address");
      fireEvent.focus(field);
      fireEvent.click(screen.getByRole("button", { name: destination }));
      expect(field).toHaveValue(destination);
      fireEvent.focus(field);
      fireEvent.click(screen.getByRole("button", { name: `Remove favorite ${destination}` }));
      expect(localStorage.getItem("sorokit.favorite-recipients")).toBe("[]");
    } finally {
      localStorage.removeItem("sorokit.favorite-recipients");
    }
  });
});

// ─── Issue #1255: low balance warning ─────────────────────────────────────────
describe("TransactionPanel — low balance warning (#1255)", () => {
  /** 100-stroop fee = 0.00001 XLM. */
  function setup(
    balances: { asset: string; balance: string; assetIssuer?: string }[] = [
      { asset: "XLM", balance: "100" },
    ],
    feeImpl: ReturnType<typeof vi.fn> = vi
      .fn()
      .mockResolvedValue({ data: DEFAULT_FEE, error: null }),
  ) {
    const mockSubmit = vi.fn().mockResolvedValue({ data: { hash: "h1", ledger: 1 }, error: null });
    mockGetClient(mockSubmit, feeImpl);
    vi.mocked(useSorokit).mockReturnValue({
      address: MOCK_SOURCE,
      client: vi.mocked(getClient)(),
      isConnected: true,
      balances,
    } as unknown as ReturnType<typeof useSorokit>);
    return { mockSubmit, feeImpl };
  }

  async function renderPanel(props: Parameters<typeof TransactionPanel>[0] = {}, feeImpl?: ReturnType<typeof vi.fn>) {
    render(<TransactionPanel {...props} />);
    if (feeImpl) {
      await waitFor(() => expect(feeImpl).toHaveBeenCalled());
      // Let the fee estimate settle into state.
      await act(async () => {});
    }
  }

  function typeAmount(value: string, label = "Amount (XLM)") {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("warns with the remaining balance and the default 5 XLM threshold", async () => {
    const { feeImpl } = setup();
    await renderPanel({}, feeImpl);

    typeAmount("95");

    const warning = screen.getByTestId("low-balance-warning");
    // 100 − 95 − 0.00001 fee
    expect(warning).toHaveTextContent(
      "Your remaining balance will be 4.99999 XLM (below 5 XLM)",
    );
    expect(warning).toHaveAttribute("role", "status");
  });

  it("does not warn when the remaining balance stays above the threshold", async () => {
    const { feeImpl } = setup();
    await renderPanel({}, feeImpl);

    typeAmount("90");

    expect(screen.queryByTestId("low-balance-warning")).not.toBeInTheDocument();
  });

  it("does not warn when the remaining balance equals the threshold exactly", async () => {
    // Fee estimation unavailable → fee treated as 0, so 100 − 95 = 5 exactly.
    setup(undefined, vi.fn().mockRejectedValue(new Error("offline")));
    await renderPanel();

    typeAmount("95");

    expect(screen.queryByTestId("low-balance-warning")).not.toBeInTheDocument();
  });

  it("uses a custom lowBalanceThreshold", async () => {
    const { feeImpl } = setup();
    await renderPanel({ lowBalanceThreshold: 20 }, feeImpl);

    typeAmount("85");
    expect(screen.getByTestId("low-balance-warning")).toHaveTextContent(
      "Your remaining balance will be 14.99999 XLM (below 20 XLM)",
    );

    typeAmount("70");
    expect(screen.queryByTestId("low-balance-warning")).not.toBeInTheDocument();
  });

  it("supports fractional thresholds", async () => {
    const { feeImpl } = setup();
    await renderPanel({ lowBalanceThreshold: 1.5 }, feeImpl);

    typeAmount("99");
    expect(screen.getByTestId("low-balance-warning")).toHaveTextContent(
      "Your remaining balance will be 0.99999 XLM (below 1.5 XLM)",
    );
  });

  it("can be disabled with a threshold of 0", async () => {
    const { feeImpl } = setup();
    await renderPanel({ lowBalanceThreshold: 0 }, feeImpl);

    typeAmount("99.9");

    expect(screen.queryByTestId("low-balance-warning")).not.toBeInTheDocument();
  });

  it("warns when draining the account to exactly 0", async () => {
    setup(undefined, vi.fn().mockRejectedValue(new Error("offline")));
    await renderPanel();

    typeAmount("100");

    expect(screen.getByTestId("low-balance-warning")).toHaveTextContent(
      "Your remaining balance will be 0 XLM (below 5 XLM)",
    );
  });

  it("is a warning only and does not block submitting", async () => {
    const { feeImpl, mockSubmit } = setup();
    await renderPanel({}, feeImpl);

    fireEvent.change(screen.getByLabelText("Destination Address"), {
      target: { value: VALID_DEST },
    });
    typeAmount("97");

    expect(screen.getByTestId("low-balance-warning")).toBeInTheDocument();
    expect(screen.getByTestId("submit-transaction")).toBeEnabled();

    await reviewAndConfirm();
    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
  });

  it("shows the insufficient-balance error instead when the amount can't be covered", async () => {
    const { feeImpl } = setup();
    await renderPanel({}, feeImpl);

    typeAmount("150");

    expect(screen.queryByTestId("low-balance-warning")).not.toBeInTheDocument();
    expect(screen.getByTestId("balance-warning-badge")).toBeInTheDocument();
  });

  it("does not warn before the amount field has been touched", async () => {
    const { feeImpl } = setup();
    await renderPanel({ defaultAmount: "99" }, feeImpl);

    expect(screen.queryByTestId("low-balance-warning")).not.toBeInTheDocument();
  });

  it("does not warn for an invalid amount", async () => {
    const { feeImpl } = setup();
    await renderPanel({}, feeImpl);

    typeAmount("99.123456789"); // too many decimals

    expect(screen.queryByTestId("low-balance-warning")).not.toBeInTheDocument();
  });

  it("does not warn when sending a non-XLM asset", async () => {
    const { feeImpl } = setup([
      { asset: "XLM", balance: "3" },
      { asset: "USDC", balance: "100", assetIssuer: VALID_DEST },
    ]);
    await renderPanel({}, feeImpl);

    fireEvent.change(screen.getByLabelText("Asset"), { target: { value: "USDC" } });
    typeAmount("99", "Amount (USDC)");

    expect(screen.queryByTestId("low-balance-warning")).not.toBeInTheDocument();
  });

  it("updates the warning as the amount changes", async () => {
    const { feeImpl } = setup();
    await renderPanel({}, feeImpl);

    typeAmount("96");
    expect(screen.getByTestId("low-balance-warning")).toHaveTextContent("3.99999 XLM");

    typeAmount("98");
    expect(screen.getByTestId("low-balance-warning")).toHaveTextContent("1.99999 XLM");

    typeAmount("10");
    expect(screen.queryByTestId("low-balance-warning")).not.toBeInTheDocument();
  });

  describe("memo UTF-8 validation (#1215)", () => {
    it("rejects an invalid UTF-8 text memo inline and blocks submit", () => {
      const mockSubmit = vi
        .fn()
        .mockResolvedValue({ data: { hash: "h1", ledger: 1 }, error: null });
      mockGetClient(mockSubmit);
      render(<TransactionPanel />);

      fireEvent.change(screen.getByLabelText("Destination Address"), {
        target: { value: VALID_DEST },
      });
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), {
        target: { value: "10" },
      });
      // A lone surrogate cannot be encoded as valid UTF-8 (as when a pasted
      // invalid byte sequence is decoded by the browser).
      fireEvent.change(screen.getByLabelText("Memo (optional)"), {
        target: { value: "bad\uD800memo" },
      });

      expect(
        screen.getByText(/memo contains invalid utf-8 characters/i),
      ).toBeInTheDocument();
      expect(screen.getByTestId("submit-transaction")).toBeDisabled();
      const form = document.querySelector("form");
      expect(form).not.toBeNull();
      fireEvent.submit(form!);
      expect(mockSubmit).not.toHaveBeenCalled();
    });

    it("accepts valid emoji and non-ASCII text memos", () => {
      mockGetClient(vi.fn());
      render(<TransactionPanel />);

      fireEvent.change(screen.getByLabelText("Destination Address"), {
        target: { value: VALID_DEST },
      });
      fireEvent.change(screen.getByLabelText("Amount (XLM)"), {
        target: { value: "10" },
      });
      fireEvent.change(screen.getByLabelText("Memo (optional)"), {
        target: { value: "Hello 🩺🎉 é" },
      });

      expect(
        screen.queryByText(/memo contains invalid utf-8 characters/i),
      ).not.toBeInTheDocument();
      expect(screen.getByTestId("submit-transaction")).toBeEnabled();
    });
  });
});
