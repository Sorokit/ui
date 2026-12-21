import { act,fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useSorokit } from "@/context/useSorokit";
import { RECOVERY_CODE_STORAGE_KEY } from "@/lib/recovery-code";

import { RecoveryScreen } from "./RecoveryScreen";

vi.mock("@/context/useSorokit", () => ({
  useSorokit: vi.fn(),
}));

const ADDRESS = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";

function mockWallet(address: string | null) {
  vi.mocked(useSorokit).mockReturnValue({
    address,
    isConnected: address !== null,
  } as unknown as ReturnType<typeof useSorokit>);
}

describe("RecoveryScreen", () => {
  beforeEach(() => {
    localStorage.clear();
    mockWallet(ADDRESS);
  });

  it("renders Recovery Screen heading and audit panel", () => {
    render(<RecoveryScreen />);
    expect(screen.getByText("Account Recovery Assistant")).toBeInTheDocument();
    expect(screen.getByTestId("audit-badge")).toBeInTheDocument();
  });

  it("can add and revoke a recovery signer", () => {
    render(<RecoveryScreen />);
    
    // Add signer
    const addressInput = screen.getByLabelText("Signer Address");
    const nameInput = screen.getByLabelText("Signer Name");
    const submitBtn = screen.getByRole("button", { name: "Register Recovery Signer" });

    fireEvent.change(addressInput, { target: { value: "GDDDD...4444" } });
    fireEvent.change(nameInput, { target: { value: "New Ledger Key" } });
    fireEvent.click(submitBtn);

    expect(screen.getByText("New Ledger Key")).toBeInTheDocument();

    // Revoke signer
    const revokeBtn = screen.getByLabelText("Revoke New Ledger Key");
    fireEvent.click(revokeBtn);

    expect(screen.queryByText("New Ledger Key")).not.toBeInTheDocument();
  });

  it("runs the dry-run recovery simulation", async () => {
    vi.useFakeTimers();
    render(<RecoveryScreen />);

    const simBtn = screen.getByRole("button", { name: "Initiate Dry-run" });
    fireEvent.click(simBtn);

    expect(screen.getByText(/Initiating account recovery assistant/i)).toBeInTheDocument();

    // Advance first step
    await act(async () => {
      vi.advanceTimersByTime(800);
    });
    expect(screen.getByText(/Step 1: Validating primary key credentials/i)).toBeInTheDocument();

    // Advance second step
    await act(async () => {
      vi.advanceTimersByTime(800);
    });
    expect(screen.getByText(/Success: Co-signer signatures verified successfully/i)).toBeInTheDocument();

    vi.useRealTimers();
  });

  describe("Threshold validation (Issue #1142)", () => {
    it("validates that threshold cannot exceed total signer count", () => {
      render(<RecoveryScreen />);
      
      const thresholdInput = screen.getByTestId("threshold-input");
      const saveBtn = screen.getByRole("button", { name: "Save Recovery Config" });
      
      // Default: 3 signers, threshold 2 -> valid
      expect(saveBtn).not.toBeDisabled();
      expect(screen.queryByTestId("threshold-error")).not.toBeInTheDocument();

      // Set threshold to 10 with only 3 signers
      fireEvent.change(thresholdInput, { target: { value: "10" } });

      // Error shown and submit disabled
      expect(screen.getByTestId("threshold-error")).toBeInTheDocument();
      expect(screen.getByTestId("threshold-error")).toHaveTextContent(
        /Threshold cannot exceed total signer count \(3\)/i,
      );
      expect(saveBtn).toBeDisabled();
      expect(screen.getByRole("button", { name: "Initiate Dry-run" })).toBeDisabled();

      // Lower threshold back to 2 -> valid again
      fireEvent.change(thresholdInput, { target: { value: "2" } });
      expect(screen.queryByTestId("threshold-error")).not.toBeInTheDocument();
      expect(saveBtn).not.toBeDisabled();
    });

    it("disables submit and shows error if revoking signers causes threshold > signers.length", () => {
      render(<RecoveryScreen />);

      const thresholdInput = screen.getByTestId("threshold-input");
      const saveBtn = screen.getByRole("button", { name: "Save Recovery Config" });

      // Set threshold to 3 (equal to 3 initial signers) -> valid
      fireEvent.change(thresholdInput, { target: { value: "3" } });
      expect(saveBtn).not.toBeDisabled();

      // Revoke one signer so count drops to 2
      const revokeBtn = screen.getByLabelText("Revoke Personal Backup Key");
      fireEvent.click(revokeBtn);

      // Now threshold 3 > 2 signers -> error & disabled
      expect(screen.getByTestId("threshold-error")).toBeInTheDocument();
      expect(screen.getByTestId("threshold-error")).toHaveTextContent(
        /Threshold cannot exceed total signer count \(2\)/i,
      );
      expect(saveBtn).toBeDisabled();
    });
  });

  // ─── Issue #1256: emergency recovery code ───────────────────────────────────
  describe("Emergency recovery code (Issue #1256)", () => {
    const HOUR = 60 * 60 * 1000;
    const NOW = new Date("2026-06-01T12:00:00Z");

    function panel() {
      return within(screen.getByTestId("recovery-code-panel"));
    }

    async function generate(validFor?: string) {
      if (validFor) {
        fireEvent.change(panel().getByLabelText("Valid for"), { target: { value: validFor } });
      }
      fireEvent.click(panel().getByRole("button", { name: /generate/i }));
      return (await panel().findByTestId("recovery-code-value")).textContent!;
    }

    async function redeem(code: string) {
      fireEvent.change(panel().getByLabelText("Recovery code"), { target: { value: code } });
      fireEvent.click(panel().getByRole("button", { name: "Recover access" }));
    }

    beforeEach(() => {
      // Fake only Date so WebCrypto promises still resolve normally.
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(NOW);
    });

    it("generates a formatted recovery code and tells the user to save it", async () => {
      render(<RecoveryScreen />);
      const code = await generate();

      expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
      expect(panel().getByText(/save this code now/i)).toBeInTheDocument();
      expect(panel().getByTestId("recovery-code-active")).toBeInTheDocument();
      // Only a hash is persisted.
      expect(localStorage.getItem(RECOVERY_CODE_STORAGE_KEY)).not.toContain(code);
    });

    it("shows when the code expires, defaulting to 24 hours", async () => {
      render(<RecoveryScreen />);
      await generate();

      const expiry = new Date(NOW.getTime() + 24 * HOUR).toLocaleString();
      expect(panel().getByTestId("recovery-code-expiry")).toHaveTextContent(`Valid until ${expiry}`);
    });

    it.each([
      ["1h", 1],
      ["7d", 7 * 24],
    ])("supports a %s validity window", async (option, hours) => {
      render(<RecoveryScreen />);
      await generate(option);

      const stored = JSON.parse(localStorage.getItem(RECOVERY_CODE_STORAGE_KEY)!);
      expect(stored.expiresAt - stored.createdAt).toBe(hours * HOUR);
    });

    it("asks the user to connect a wallet before generating", () => {
      mockWallet(null);
      render(<RecoveryScreen />);

      expect(panel().getByText(/connect your wallet to generate a recovery code/i)).toBeInTheDocument();
      expect(panel().queryByRole("button", { name: /generate/i })).not.toBeInTheDocument();
    });

    it("recovers access with a saved code, even after the wallet disconnects", async () => {
      const { unmount } = render(<RecoveryScreen />);
      const code = await generate();
      unmount();

      // Extension broke: no wallet connected any more.
      mockWallet(null);
      render(<RecoveryScreen />);
      await redeem(code);

      const success = await panel().findByTestId("recovery-success");
      expect(success).toHaveTextContent("Access recovered");
      expect(success).toHaveTextContent(ADDRESS);
      expect(localStorage.getItem(RECOVERY_CODE_STORAGE_KEY)).toBeNull();
    });

    it("rejects a code once its validity window has passed", async () => {
      render(<RecoveryScreen />);
      const code = await generate("1h");

      vi.setSystemTime(NOW.getTime() + HOUR + 1);
      await redeem(code);

      expect(await panel().findByText(/this recovery code has expired/i)).toBeInTheDocument();
      expect(panel().queryByTestId("recovery-success")).not.toBeInTheDocument();
    });

    it("rejects a wrong code", async () => {
      render(<RecoveryScreen />);
      const code = await generate();
      const wrong = code.startsWith("A") ? `B${code.slice(1)}` : `A${code.slice(1)}`;

      await redeem(wrong);

      expect(await panel().findByText(/that recovery code is not valid/i)).toBeInTheDocument();
      expect(panel().getByLabelText("Recovery code")).toHaveAttribute("aria-invalid", "true");
    });

    it("can only be used once", async () => {
      render(<RecoveryScreen />);
      const code = await generate();

      await redeem(code);
      await panel().findByTestId("recovery-success");

      await redeem(code);
      expect(
        await panel().findByText(/no recovery code has been set up in this browser/i),
      ).toBeInTheDocument();
    });

    it("requires a code to be entered", async () => {
      render(<RecoveryScreen />);
      fireEvent.click(panel().getByRole("button", { name: "Recover access" }));
      expect(await panel().findByText("Enter your recovery code.")).toBeInTheDocument();
    });

    it("invalidates the old code when a new one is generated", async () => {
      render(<RecoveryScreen />);
      const first = await generate();
      fireEvent.click(panel().getByRole("button", { name: "Generate new code" }));
      await waitFor(() =>
        expect(panel().getByTestId("recovery-code-value").textContent).not.toBe(first),
      );

      await redeem(first);
      expect(await panel().findByText(/that recovery code is not valid/i)).toBeInTheDocument();
    });
  });
});
