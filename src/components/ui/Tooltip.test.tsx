import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Tooltip } from "./Tooltip";

describe("Tooltip", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  it("is hidden by default", () => {
    render(
      <Tooltip content="Copy address">
        <button>Copy</button>
      </Tooltip>,
    );

    expect(screen.getByRole("button", { name: "Copy" })).toBeInTheDocument();
    expect(screen.queryByText("Copy address")).not.toBeInTheDocument();
  });

  it("shows the tooltip when the trigger receives keyboard focus", async () => {
    render(
      <Tooltip content="Copy address">
        <button>Copy</button>
      </Tooltip>,
    );

    fireEvent.focus(screen.getByRole("button", { name: "Copy" }));

    await waitFor(() => {
      expect(screen.getAllByText("Copy address").length).toBeGreaterThan(0);
    });
  });

  it("hides the tooltip again when focus leaves the trigger", async () => {
    render(
      <Tooltip content="Copy address">
        <button>Copy</button>
      </Tooltip>,
    );

    const trigger = screen.getByRole("button", { name: "Copy" });
    fireEvent.focus(trigger);
    await waitFor(() => {
      expect(screen.getAllByText("Copy address").length).toBeGreaterThan(0);
    });

    fireEvent.blur(trigger);

    await waitFor(() => {
      expect(screen.queryByText("Copy address")).not.toBeInTheDocument();
    });
  });

  it("shows the tooltip on pointer hover", async () => {
    render(
      <Tooltip content="Copy address" delayDuration={0}>
        <button>Copy</button>
      </Tooltip>,
    );

    // Radix opens on pointermove for a mouse pointer, not pointerenter.
    const trigger = screen.getByRole("button", { name: "Copy" });
    fireEvent.pointerMove(trigger, { pointerType: "mouse" });

    await waitFor(() => {
      expect(screen.getAllByText("Copy address").length).toBeGreaterThan(0);
    });
  });

  it("describes the trigger for assistive tech while open", async () => {
    render(
      <Tooltip content="Copy address">
        <button>Copy</button>
      </Tooltip>,
    );

    const trigger = screen.getByRole("button", { name: "Copy" });
    expect(trigger).not.toHaveAttribute("aria-describedby");

    fireEvent.focus(trigger);

    await waitFor(() => {
      expect(trigger).toHaveAttribute("aria-describedby");
    });
  });

  it("respects a controlled open prop", () => {
    render(
      <Tooltip content="Copy address" open>
        <button>Copy</button>
      </Tooltip>,
    );

    expect(screen.getAllByText("Copy address").length).toBeGreaterThan(0);
  });

  it("reports open changes to onOpenChange", async () => {
    const onOpenChange = vi.fn();
    render(
      <Tooltip content="Copy address" onOpenChange={onOpenChange}>
        <button>Copy</button>
      </Tooltip>,
    );

    fireEvent.focus(screen.getByRole("button", { name: "Copy" }));

    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(true);
    });
  });

  it("wraps long content on narrow viewports instead of overflowing (issue #1229)", () => {
    render(
      <Tooltip content="A very long tooltip explanation that must wrap onto several lines on a small mobile screen without overflowing the viewport edges" open>
        <button>Info</button>
      </Tooltip>,
    );

    const content = screen.getByRole("tooltip");
    expect(content.className).toContain("whitespace-normal");
    expect(content.className).toContain("break-words");
    expect(content.className).toContain("max-w-[min(260px,calc(100vw-16px))]");
  });

  it("renders the trigger untouched when there is no content", () => {
    render(
      <Tooltip content="">
        <button>Copy</button>
      </Tooltip>,
    );

    const trigger = screen.getByRole("button", { name: "Copy" });
    expect(trigger).toBeInTheDocument();
    expect(trigger).not.toHaveAttribute("data-state");
  });

  describe("mobile viewport overflow prevention (#1053)", () => {
    const LONG_STELLAR_ADDRESS =
      "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

    it("constrains tooltip max-width to stay within narrow mobile viewports and wraps long unbroken strings", () => {
      vi.stubGlobal("innerWidth", 240);

      render(
        <Tooltip content={LONG_STELLAR_ADDRESS} open>
          <button>Address</button>
        </Tooltip>,
      );

      const tooltip = screen.getByRole("tooltip");
      const contentEl = tooltip.closest("[data-side]") as HTMLElement;
      expect(contentEl).toBeInTheDocument();
      // 240px viewport - 16px margin = 224px max width so it cannot overflow horizontally
      expect(contentEl.style.maxWidth).toBe("224px");
      expect(contentEl).toHaveClass("break-words");
      expect(contentEl).toHaveClass("[overflow-wrap:anywhere]");
      expect(tooltip).toHaveTextContent(LONG_STELLAR_ADDRESS);
    });

    it("repositions horizontal side='right' tooltips to vertical placement on mobile viewports", () => {
      vi.stubGlobal("innerWidth", 375);

      render(
        <Tooltip content={LONG_STELLAR_ADDRESS} side="right" open>
          <button>Address</button>
        </Tooltip>,
      );

      const contentEl = screen.getByRole("tooltip").closest("[data-side]") as HTMLElement;
      expect(contentEl).toBeInTheDocument();
      expect(["top", "bottom"]).toContain(contentEl.getAttribute("data-side"));
      expect(contentEl.style.maxWidth).toBe("260px");
    });

    it("updates width and placement constraints when viewport resizes to mobile", async () => {
      vi.stubGlobal("innerWidth", 1024);

      render(
        <Tooltip content={LONG_STELLAR_ADDRESS} side="right" open>
          <button>Address</button>
        </Tooltip>,
      );

      const contentEl = screen.getByRole("tooltip").closest("[data-side]") as HTMLElement;
      expect(contentEl).toHaveAttribute("data-side", "right");
      expect(contentEl.style.maxWidth).toBe("260px");

      act(() => {
        vi.stubGlobal("innerWidth", 220);
        window.dispatchEvent(new Event("resize"));
      });

      expect(contentEl.style.maxWidth).toBe("204px");
      await waitFor(() => {
        expect(["top", "bottom"]).toContain(contentEl.getAttribute("data-side"));
      });
    });
  });
});
