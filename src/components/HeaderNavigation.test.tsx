import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { navigate } from "@/hooks/useLocation";

import {
  findActiveNavIndex,
  HeaderNavigation,
  type HeaderNavItem,
} from "./HeaderNavigation";

const ITEMS: HeaderNavItem[] = [
  { label: "Wallet", href: "/" },
  { label: "Transactions", href: "/transactions" },
  { label: "Soroban", href: "/soroban" },
  { label: "Settings", href: "/settings" },
];

function activeLinks() {
  return screen
    .getAllByRole("link")
    .filter((a) => a.getAttribute("aria-current") === "page")
    .map((a) => a.textContent);
}

describe("HeaderNavigation active route (#1288)", () => {
  afterEach(() => {
    window.history.replaceState(null, "", "/");
  });

  it("highlights the active route on page load, before any interaction", () => {
    window.history.replaceState(null, "", "/soroban");
    render(<HeaderNavigation items={ITEMS} />);
    expect(screen.getByRole("link", { name: "Soroban" })).toHaveAttribute("aria-current", "page");
    expect(activeLinks()).toEqual(["Soroban"]);
  });

  it("highlights the root link only on '/'", () => {
    render(<HeaderNavigation items={ITEMS} />);
    expect(activeLinks()).toEqual(["Wallet"]);
  });

  it("highlights the parent link for nested routes", () => {
    window.history.replaceState(null, "", "/transactions/abc123");
    render(<HeaderNavigation items={ITEMS} />);
    expect(activeLinks()).toEqual(["Transactions"]);
  });

  it("ignores trailing slashes", () => {
    window.history.replaceState(null, "", "/settings/");
    render(<HeaderNavigation items={ITEMS} />);
    expect(activeLinks()).toEqual(["Settings"]);
  });

  it("highlights nothing for an unknown route", () => {
    window.history.replaceState(null, "", "/nope");
    render(<HeaderNavigation items={ITEMS} />);
    expect(activeLinks()).toEqual([]);
  });

  it("updates the highlight when a link is clicked", () => {
    render(<HeaderNavigation items={ITEMS} />);
    fireEvent.click(screen.getByRole("link", { name: "Transactions" }));
    expect(window.location.pathname).toBe("/transactions");
    expect(activeLinks()).toEqual(["Transactions"]);
  });

  it("updates the highlight on browser back/forward (popstate)", () => {
    render(<HeaderNavigation items={ITEMS} />);
    act(() => {
      window.history.pushState(null, "", "/settings");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(activeLinks()).toEqual(["Settings"]);
  });

  it("updates the highlight on programmatic navigate()", () => {
    render(<HeaderNavigation items={ITEMS} />);
    act(() => navigate("/soroban"));
    expect(activeLinks()).toEqual(["Soroban"]);
  });

  it("lets the host app take over routing via onNavigate returning false", () => {
    const onNavigate = vi.fn(() => false as const);
    render(<HeaderNavigation items={ITEMS} onNavigate={onNavigate} />);
    fireEvent.click(screen.getByRole("link", { name: "Settings" }));
    expect(onNavigate).toHaveBeenCalledWith("/settings");
    expect(window.location.pathname).toBe("/");
    expect(activeLinks()).toEqual(["Wallet"]);
  });

  it("leaves modifier clicks to the browser", () => {
    render(<HeaderNavigation items={ITEMS} />);
    fireEvent.click(screen.getByRole("link", { name: "Settings" }), { ctrlKey: true });
    expect(window.location.pathname).toBe("/");
  });
});

describe("findActiveNavIndex", () => {
  it("prefers the most specific match", () => {
    const items: HeaderNavItem[] = [
      { label: "Docs", href: "/docs" },
      { label: "API", href: "/docs/api" },
    ];
    expect(findActiveNavIndex(items, "/docs/api/x")).toBe(1);
    expect(findActiveNavIndex(items, "/docs/guide")).toBe(0);
  });

  it("respects exact matching", () => {
    expect(findActiveNavIndex([{ label: "A", href: "/a", exact: true }], "/a/b")).toBe(-1);
  });
});
