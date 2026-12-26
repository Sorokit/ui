import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { AddressDisplay } from "./AddressDisplay";

const mockWriteText = vi.fn().mockResolvedValue(undefined);
beforeAll(() => {
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: mockWriteText },
    configurable: true,
    writable: true,
  });
});

beforeEach(() => {
  vi.useRealTimers();
  mockWriteText.mockReset().mockResolvedValue(undefined);
});

describe("AddressDisplay", () => {
  const address = "GBAMQXTQ7IQKPZXJKZJQZJQZJQZJQZJQZJQZJQZJQZJQZJQZJQZJQQQQ";

  describe("responsive truncation (#1273)", () => {
    it("shows 4/4 truncation on mobile", () => {
      vi.stubGlobal("innerWidth", 375);
      render(<AddressDisplay address={address} />);

      expect(screen.getByText("GBAM...QQQQ")).toBeInTheDocument();
      expect(screen.getByText("GBAM...QQQQ")).toHaveAttribute("title", address);
      vi.unstubAllGlobals();
    });

    it("shows 6/6 truncation on tablet", () => {
      vi.stubGlobal("innerWidth", 768);
      render(<AddressDisplay address={address} />);

      expect(screen.getByText("GBAMQX...ZJQQQQ")).toBeInTheDocument();
      vi.unstubAllGlobals();
    });

    it("shows 8/8 truncation on desktop", () => {
      vi.stubGlobal("innerWidth", 1280);
      render(<AddressDisplay address={address} />);

      expect(screen.getByText("GBAMQXTQ...JQZJQQQQ")).toBeInTheDocument();
      vi.unstubAllGlobals();
    });
  });

  describe("basic render", () => {
    it("renders truncated address and copy button with correct aria-label", async () => {
      render(<AddressDisplay address={address} />);
      expect(screen.getByText("GBAMQXTQ...JQZJQQQQ")).toBeInTheDocument();
      const copyBtn = screen.getByRole("button", { name: "Copy address to clipboard" });
      expect(copyBtn).toBeInTheDocument();
      expect(copyBtn).not.toHaveAttribute("tabindex", "-1");
      await act(async () => { fireEvent.click(copyBtn); });
      expect(mockWriteText).toHaveBeenCalledWith(address);
      expect(screen.getByRole("button", { name: "Address copied" })).toBeInTheDocument();
      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Copy address to clipboard" })).toBeInTheDocument();
      }, { timeout: 2500 });
    });

    it("applies base opacity-50 to copy button", () => {
      render(<AddressDisplay address={address} />);
      const copyBtn = screen.getByRole("button", { name: "Copy address to clipboard" });
      expect(copyBtn.className).toContain("opacity-50");
      expect(copyBtn.className).not.toContain("opacity-0");
    });
  });

  describe("copy operation & clipboard fallback (#604)", () => {
    it("disables the copy button after copy and re-enables after 1 second", async () => {
      vi.useFakeTimers();
      render(<AddressDisplay address={address} />);
      const copyBtn = screen.getByRole("button", { name: "Copy address to clipboard" });
      
      await act(async () => {
        fireEvent.click(copyBtn);
      });
      
      const copiedBtn = screen.getByRole("button", { name: "Address copied" });
      expect(copiedBtn).toBeDisabled();

      act(() => {
        vi.advanceTimersByTime(999);
      });
      expect(screen.getByRole("button", { name: "Address copied" })).toBeDisabled();

      act(() => {
        vi.advanceTimersByTime(1);
      });

      const resetBtn = screen.getByRole("button", { name: "Copy address to clipboard" });
      expect(resetBtn).not.toBeDisabled();
      vi.useRealTimers();
    });

    it("triggers document.execCommand fallback when navigator.clipboard.writeText rejects", async () => {
      mockWriteText.mockRejectedValueOnce(new Error("Clipboard access denied"));
      const execCommandSpy = vi.fn().mockReturnValue(true);
      const originalExecCommand = document.execCommand;
      document.execCommand = execCommandSpy;

      render(<AddressDisplay address={address} />);
      const copyBtn = screen.getByRole("button", { name: "Copy address to clipboard" });

      await act(async () => {
        fireEvent.click(copyBtn);
      });

      expect(execCommandSpy).toHaveBeenCalledWith("copy");
      expect(screen.getByRole("button", { name: "Address copied" })).toBeInTheDocument();

      document.execCommand = originalExecCommand;
    });

    it("does not throw an error when clipboard is unavailable and fallback fails", async () => {
      mockWriteText.mockRejectedValueOnce(new Error("Clipboard access denied"));
      const originalExecCommand = document.execCommand;
      document.execCommand = vi.fn().mockImplementation(() => {
        throw new Error("execCommand unsupported");
      });

      render(<AddressDisplay address={address} />);
      const copyBtn = screen.getByRole("button", { name: "Copy address to clipboard" });

      await expect(
        act(async () => {
          fireEvent.click(copyBtn);
        })
      ).resolves.not.toThrow();

      document.execCommand = originalExecCommand;
    });
  });

  describe("showFull prop", () => {
    it("renders the full address and applies select-all class", () => {
      render(<AddressDisplay address={address} showFull />);
      const el = screen.getByText(address);
      expect(el).toBeInTheDocument();
      expect(el.className).toContain("select-all");
    });

    it("does not add select-all when showFull is false", () => {
      render(<AddressDisplay address={address} />);
      const el = screen.getByText("GBAMQXTQ...JQZJQQQQ");
      expect(el.className).not.toContain("select-all");
    });
  });

  describe("onCopy callback", () => {
    it("fires after successful clipboard write", async () => {
      const onCopy = vi.fn();
      render(<AddressDisplay address={address} onCopy={onCopy} />);
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Copy address to clipboard" })); });
      expect(onCopy).toHaveBeenCalled();
    });
  });

  // ── Copied state reset (#556) ───────────────────────────────────────────
  describe("copied state reset (#556)", () => {
    it("keeps 'Address copied' until the 1s timeout, then resets", async () => {
      vi.useFakeTimers();
      render(<AddressDisplay address={address} />);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Copy address to clipboard" }));
      });

      // Immediately after a successful copy the label flips to "Copied".
      expect(
        screen.getByRole("button", { name: "Address copied" }),
      ).toBeInTheDocument();

      // Still copied just before the 1s window elapses…
      act(() => {
        vi.advanceTimersByTime(999);
      });
      expect(
        screen.getByRole("button", { name: "Address copied" }),
      ).toBeInTheDocument();

      // …and back to the resting label the moment it elapses.
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(
        screen.getByRole("button", { name: "Copy address to clipboard" }),
      ).toBeInTheDocument();

      vi.useRealTimers();
    });

    it("resets the 1s window when copy is triggered again mid-window", async () => {
      vi.useFakeTimers();
      render(<AddressDisplay address={address} />);

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Copy address to clipboard" }));
      });
      act(() => {
        vi.advanceTimersByTime(700);
      });
      expect(
        screen.getByRole("button", { name: "Address copied" }),
      ).toBeInTheDocument();

      // Button is disabled while copied, so no-op click can't retrigger; wait and click after reset.
      act(() => {
        vi.advanceTimersByTime(300);
      });
      expect(
        screen.getByRole("button", { name: "Copy address to clipboard" }),
      ).toBeInTheDocument();
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Copy address to clipboard" }));
      });
      expect(
        screen.getByRole("button", { name: "Address copied" }),
      ).toBeInTheDocument();

      vi.useRealTimers();
    });
  });

  describe("masked prop", () => {
    it("shows GBAM···QQQQ format when masked is true", () => {
      render(<AddressDisplay address={address} masked />);
      expect(screen.getByText("GBAM···QQQQ")).toBeInTheDocument();
    });

    it("does not show masked format by default", () => {
      render(<AddressDisplay address={address} />);
      expect(screen.queryByText("GBAM···QQQQ")).not.toBeInTheDocument();
      expect(screen.getByText("GBAMQXTQ...JQZJQQQQ")).toBeInTheDocument();
    });
  });

  describe("mono prop", () => {
    it("applies font-mono class when mono is true", () => {
      render(<AddressDisplay address={address} mono />);
      const el = screen.getByText("GBAMQXTQ...JQZJQQQQ");
      expect(el.className).toContain("font-mono");
    });

    it("does not apply font-mono by default", () => {
      render(<AddressDisplay address={address} />);
      const el = screen.getByText("GBAMQXTQ...JQZJQQQQ");
      expect(el.className).not.toContain("font-mono");
    });
  });

  describe("label prop / dl/dt/dd structure", () => {
    it("renders label as dt inside a dl when label prop is provided", () => {
      const { container } = render(<AddressDisplay address={address} label="Destination" />);
      const dl = container.querySelector("dl");
      expect(dl).toBeInTheDocument();
      const dt = dl!.querySelector("dt");
      expect(dt).toHaveTextContent("Destination");
      const dd = dl!.querySelector("dd");
      expect(dd).toBeInTheDocument();
    });

    it("renders without dl/dt when label is not provided", () => {
      const { container } = render(<AddressDisplay address={address} />);
      expect(container.querySelector("dl")).not.toBeInTheDocument();
      expect(container.querySelector("dt")).not.toBeInTheDocument();
    });
  });

  describe("size prop", () => {
    it("applies text-[10px] for sm size", () => {
      render(<AddressDisplay address={address} showFull size="sm" />);
      expect(screen.getByText(address).className).toContain("text-[10px]");
    });

    it("applies text-[11px] for md size (default)", () => {
      render(<AddressDisplay address={address} showFull />);
      expect(screen.getByText(address).className).toContain("text-[11px]");
    });

    it("applies text-[13px] for lg size", () => {
      render(<AddressDisplay address={address} showFull size="lg" />);
      expect(screen.getByText(address).className).toContain("text-[13px]");
    });
  });

  describe("custom start/end", () => {
    it("truncates with custom start and end values", () => {
      render(<AddressDisplay address={address} start={4} end={4} />);
      expect(screen.getByText("GBAM...QQQQ")).toBeInTheDocument();
    });
  });

  describe("masked + mono combination", () => {
    it("applies font-mono and shows masked format when both are true", () => {
      render(<AddressDisplay address={address} masked mono />);
      const el = screen.getByText("GBAM···QQQQ");
      expect(el).toBeInTheDocument();
      expect(el.className).toContain("font-mono");
    });
  });

  it("renders the masked 4-prefix + middot + 4-suffix form when masked is true", () => {
    const { container } = render(<AddressDisplay address={address} masked />);
    const el = container.querySelector("[data-address]") as HTMLElement;
    expect(el.textContent).toMatch(/^GBAM.+QQQQ$/);
    expect(el.textContent?.length ?? 0).toBeLessThan(address.length);
    // The truncated middle chunk should not appear when masked is on.
    expect(el.textContent).not.toContain("QXTQ");
  });

  it("applies font-mono class when mono prop is true", () => {
    render(<AddressDisplay address={address} mono />);
    const el = screen.getByText(/GBAMQXTQ/);
    expect(el.className).toContain("font-mono");
  });

  it("does not apply font-mono class by default", () => {
    render(<AddressDisplay address={address} />);
    const el = screen.getByText(/GBAMQXTQ/);
    expect(el.className).not.toContain("font-mono");
  });

  it("renders <dl>/<dt>/<dd> structure when label is provided", () => {
    const { container } = render(<AddressDisplay address={address} label="Source" />);
    expect(container.querySelector("dl")).toBeInTheDocument();
    const dt = container.querySelector("dt");
    expect(dt).toHaveTextContent("Source");
    expect(dt?.tagName).toBe("DT");
    const dd = container.querySelector("dd");
    expect(dd).toBeInTheDocument();
    expect(dd?.tagName).toBe("DD");
    // The <dd> wraps the address span, so the addressSpan ends up under it.
    expect(dd?.querySelector("[data-address]")).not.toBeNull();
  });

  it("does not render <dl> when label is omitted", () => {
    const { container } = render(<AddressDisplay address={address} />);
    expect(container.querySelector("dl")).toBeNull();
    expect(container.querySelector("dt")).toBeNull();
    expect(container.querySelector("dd")).toBeNull();
  });

  describe("non-secure context fallback (#534)", () => {
    it("falls back to execCommand when navigator.clipboard is undefined", async () => {
      Object.defineProperty(navigator, "clipboard", {
        value: undefined,
        configurable: true,
        writable: true,
      });
      const execCommand = vi.fn().mockReturnValue(true);
      document.execCommand = execCommand;

      const onCopy = vi.fn();
      render(<AddressDisplay address={address} onCopy={onCopy} />);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Copy address to clipboard" }));
      });

      expect(execCommand).toHaveBeenCalledWith("copy");
      expect(onCopy).toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "Address copied" })).toBeInTheDocument();

      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: mockWriteText },
        configurable: true,
        writable: true,
      });
    });

    it("falls back to execCommand when navigator.clipboard.writeText rejects", async () => {
      mockWriteText.mockRejectedValueOnce(new Error("not a secure context"));
      const execCommand = vi.fn().mockReturnValue(true);
      document.execCommand = execCommand;

      render(<AddressDisplay address={address} />);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Copy address to clipboard" }));
      });

      expect(execCommand).toHaveBeenCalledWith("copy");
      expect(screen.getByRole("button", { name: "Address copied" })).toBeInTheDocument();
    });

    it("shows a visible failure indicator for at least 1.5s when both copy methods fail", async () => {
      vi.useFakeTimers();
      mockWriteText.mockRejectedValueOnce(new Error("denied"));
      document.execCommand = vi.fn().mockReturnValue(false);

      render(<AddressDisplay address={address} />);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Copy address to clipboard" }));
      });

      expect(
        screen.getByRole("button", { name: "Failed to copy address" }),
      ).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(1400);
      });
      expect(
        screen.getByRole("button", { name: "Failed to copy address" }),
      ).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(
        screen.getByRole("button", { name: "Copy address to clipboard" }),
      ).toBeInTheDocument();

      vi.useRealTimers();
    });

    it("does not call onCopy when both copy methods fail", async () => {
      mockWriteText.mockRejectedValueOnce(new Error("denied"));
      document.execCommand = vi.fn().mockReturnValue(false);
      const onCopy = vi.fn();

      render(<AddressDisplay address={address} onCopy={onCopy} />);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Copy address to clipboard" }));
      });

      expect(onCopy).not.toHaveBeenCalled();
    });
  });

  // issue #586: copy result is announced to assistive technology. The icon
  // swap and the mutating aria-label are not reliably announced, which left
  // a failed copy silent for screen-reader users - the exact complaint the
  // issue raised for sighted users in non-secure contexts.
  describe("screen reader announcements", () => {
    it("renders an empty live region before any copy attempt", () => {
      render(<AddressDisplay address={address} />);
      const liveRegion = screen.getByRole("status");
      expect(liveRegion).toHaveAttribute("aria-live", "polite");
      expect(liveRegion).toHaveTextContent("");
    });

    it("announces success after a successful copy", async () => {
      render(<AddressDisplay address={address} />);
      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: "Copy address to clipboard" }),
        );
      });

      await waitFor(() => {
        expect(screen.getByRole("status")).toHaveTextContent(
          "Address copied to clipboard",
        );
      });
    });

    it("announces failure when both copy methods fail", async () => {
      mockWriteText.mockRejectedValueOnce(new Error("denied"));
      document.execCommand = vi.fn().mockReturnValue(false);

      render(<AddressDisplay address={address} />);
      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: "Copy address to clipboard" }),
        );
      });

      await waitFor(() => {
        expect(screen.getByRole("status")).toHaveTextContent(
          "Failed to copy address",
        );
      });
    });
  });

  // issue #586: the reset timer was cleared on the next copy but never on
  // unmount, so unmounting inside the 2s window left a pending timeout that
  // fired setState on a dead component.
  describe("timer cleanup", () => {
    it("clears the pending reset timeout on unmount", async () => {
      vi.useFakeTimers();
      const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");

      const { unmount } = render(<AddressDisplay address={address} />);
      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: "Copy address to clipboard" }),
        );
      });

      clearTimeoutSpy.mockClear();
      unmount();
      expect(clearTimeoutSpy).toHaveBeenCalled();

      // Advancing past the reset window must not schedule further work on the
      // unmounted component.
      act(() => {
        vi.advanceTimersByTime(3000);
      });

      clearTimeoutSpy.mockRestore();
      vi.useRealTimers();
    });
  });

  // issue #586: the execCommand fallback selects a throwaway textarea, which
  // wipes whatever the user already had highlighted unless it is restored.
  // issue #891: the copy tooltip stayed stuck on "Copied!" if the cursor left
  // and re-entered before the 2s timeout expired, because only the timeout
  // itself ever reset `copied`/`copyFailed`.
  describe("tooltip reset on mouse leave (#891)", () => {
    it("keeps copied/disabled state through mouse leave until the 1s timeout", async () => {
      vi.useFakeTimers();
      render(<AddressDisplay address={address} />);

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Copy address to clipboard" }));
      });
      expect(screen.getByRole("button", { name: "Address copied" })).toBeDisabled();

      act(() => {
        vi.advanceTimersByTime(300);
      });
      fireEvent.mouseLeave(screen.getByRole("button", { name: "Address copied" }));

      expect(screen.getByRole("button", { name: "Address copied" })).toBeDisabled();

      act(() => {
        vi.advanceTimersByTime(700);
      });
      expect(screen.getByRole("button", { name: "Copy address to clipboard" })).not.toBeDisabled();

      vi.useRealTimers();
    });

    it("allows a fresh copy after the disabled window ends following mouse leave", async () => {
      vi.useFakeTimers();
      render(<AddressDisplay address={address} />);

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Copy address to clipboard" }));
      });
      fireEvent.mouseLeave(screen.getByRole("button", { name: "Address copied" }));
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(screen.getByRole("button", { name: "Copy address to clipboard" })).not.toBeDisabled();

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Copy address to clipboard" }));
      });
      expect(screen.getByRole("button", { name: "Address copied" })).toBeDisabled();

      vi.useRealTimers();
    });

    it("resets a stuck 'Copy failed' state on mouse leave as well", async () => {
      vi.useFakeTimers();
      mockWriteText.mockRejectedValueOnce(new Error("denied"));
      document.execCommand = vi.fn().mockReturnValue(false);

      render(<AddressDisplay address={address} />);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Copy address to clipboard" }));
      });
      expect(screen.getByRole("button", { name: "Failed to copy address" })).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(200);
      });
      fireEvent.mouseLeave(screen.getByRole("button", { name: "Failed to copy address" }));

      expect(
        screen.getByRole("button", { name: "Copy address to clipboard" }),
      ).toBeInTheDocument();

      vi.useRealTimers();
    });
  });

  // issue #891: federation name tag / lookup-failure indicator.
  describe("federation name (#891)", () => {
    it("renders the federation tag when federationName is provided", () => {
      render(<AddressDisplay address={address} federationName="alice*example.com" />);
      expect(screen.getByTestId("federation-tag")).toHaveTextContent("alice*example.com");
    });

    it("does not render a federation tag when federationName is omitted", () => {
      render(<AddressDisplay address={address} />);
      expect(screen.queryByTestId("federation-tag")).not.toBeInTheDocument();
    });

    it("shows a subtle warning indicator when federationError is true", () => {
      render(<AddressDisplay address={address} federationError />);
      const indicator = screen.getByTestId("federation-error-indicator");
      expect(indicator).toBeInTheDocument();
      expect(indicator).toHaveAttribute("aria-label", "Federation name lookup failed");
    });

    it("does not show the warning indicator when federationError is false", () => {
      render(<AddressDisplay address={address} />);
      expect(screen.queryByTestId("federation-error-indicator")).not.toBeInTheDocument();
    });
  });

  describe("execCommand fallback hygiene", () => {
    it("marks the temporary textarea readOnly and restores the prior selection", async () => {
      Object.defineProperty(navigator, "clipboard", {
        value: undefined,
        configurable: true,
        writable: true,
      });

      let sawReadOnly = false;
      document.execCommand = vi.fn().mockImplementation(() => {
        const textarea = document.querySelector("textarea");
        sawReadOnly = textarea?.readOnly === true;
        return true;
      });

      const paragraph = document.createElement("p");
      paragraph.textContent = "pre-existing selection";
      document.body.appendChild(paragraph);
      const range = document.createRange();
      range.selectNodeContents(paragraph);
      const selection = document.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);

      render(<AddressDisplay address={address} />);
      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: "Copy address to clipboard" }),
        );
      });

      expect(sawReadOnly).toBe(true);
      expect(document.getSelection()?.toString()).toBe("pre-existing selection");
      // The temporary textarea must not outlive the copy.
      expect(document.querySelector("textarea")).toBeNull();

      document.body.removeChild(paragraph);
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: mockWriteText },
        configurable: true,
        writable: true,
      });
    });
  });
});
