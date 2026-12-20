import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { IconButton } from "./IconButton";

const Icon = () => <svg data-testid="icon" />;

describe("IconButton accessibility (#1289)", () => {
  it("exposes aria-label as the button's accessible name", () => {
    render(<IconButton icon={<Icon />} aria-label="Close dialog" />);
    expect(screen.getByRole("button", { name: "Close dialog" })).toBeInTheDocument();
  });

  it("uses aria-label as the hover title by default", () => {
    render(<IconButton icon={<Icon />} aria-label="Copy address" />);
    expect(screen.getByRole("button")).toHaveAttribute("title", "Copy address");
  });

  it("lets an explicit title override the tooltip text", () => {
    render(
      <IconButton icon={<Icon />} aria-label="Copy address" title="Copy to clipboard" />,
    );
    const button = screen.getByRole("button", { name: "Copy address" });
    expect(button).toHaveAttribute("title", "Copy to clipboard");
  });

  it("hides the icon from assistive technology", () => {
    render(<IconButton icon={<Icon />} aria-label="Settings" />);
    expect(screen.getByTestId("icon").closest("[aria-hidden='true']")).not.toBeNull();
  });

  it("logs an error when aria-label is missing or blank", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<IconButton icon={<Icon />} aria-label="   " />);
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("aria-label"));
    spy.mockRestore();
  });

  it("does not log when aria-label is provided", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<IconButton icon={<Icon />} aria-label="Refresh" />);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("renders a native type=button so it never submits a form by accident", () => {
    render(<IconButton icon={<Icon />} aria-label="Refresh" />);
    expect(screen.getByRole("button")).toHaveAttribute("type", "button");
  });

  it("is reachable with Tab and activates with Enter and Space", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<IconButton icon={<Icon />} aria-label="Refresh" onClick={onClick} />);

    await user.tab();
    const button = screen.getByRole("button", { name: "Refresh" });
    expect(button).toHaveFocus();

    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it("is skipped by keyboard navigation and inert when disabled", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <>
        <IconButton icon={<Icon />} aria-label="Refresh" disabled onClick={onClick} />
        <button type="button">Next</button>
      </>,
    );

    await user.tab();
    expect(screen.getByRole("button", { name: "Next" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    expect(onClick).not.toHaveBeenCalled();
  });
});
