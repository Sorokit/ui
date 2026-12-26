import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { describe, expect,it, vi } from "vitest";

import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "./Card";

describe("Card", () => {
  it("forwards a ref to the underlying element", () => {
    const ref = createRef<HTMLDivElement>();
    render(<Card ref={ref}>content</Card>);
    expect(ref.current).toBeInstanceOf(HTMLDivElement);
    expect(ref.current).toHaveTextContent("content");
  });

  it("renders its children", () => {
    render(
      <Card>
        <CardTitle>Title</CardTitle>
        <CardContent>Body</CardContent>
      </Card>,
    );
    expect(screen.getByText("Title")).toBeInTheDocument();
    expect(screen.getByText("Body")).toBeInTheDocument();
  });

  describe("disabled state (#1228)", () => {
    it("applies dimmed, non-interactive styling when disabled", () => {
      const { container } = render(<Card disabled>content</Card>);
      const card = container.firstElementChild;
      expect(card).toHaveClass("opacity-40");
      expect(card).toHaveClass("pointer-events-none");
      expect(card).toHaveClass("cursor-not-allowed");
      expect(card).toHaveAttribute("aria-disabled", "true");
    });

    it("does not apply disabled styling by default", () => {
      const { container } = render(<Card>content</Card>);
      const card = container.firstElementChild;
      expect(card).not.toHaveClass("opacity-40");
      expect(card).not.toHaveAttribute("aria-disabled");
    });

    it("blocks onClick when disabled", async () => {
      const user = userEvent.setup();
      const onClick = vi.fn();
      render(
        <Card disabled onClick={onClick}>
          content
        </Card>,
      );
      await user.click(screen.getByText("content"));
      expect(onClick).not.toHaveBeenCalled();
    });

    it("still invokes onClick when not disabled", async () => {
      const user = userEvent.setup();
      const onClick = vi.fn();
      render(<Card onClick={onClick}>content</Card>);
      await user.click(screen.getByText("content"));
      expect(onClick).toHaveBeenCalledTimes(1);
    });
  });
});

describe("CardHeader", () => {
  it("uses standardised py-4 vertical padding", () => {
    const { container } = render(<CardHeader>Header</CardHeader>);
    expect(container.firstElementChild).toHaveClass("py-4");
  });

  it("forwards a ref", () => {
    const ref = createRef<HTMLDivElement>();
    render(<CardHeader ref={ref}>Header</CardHeader>);
    expect(ref.current).toBeInstanceOf(HTMLDivElement);
  });
});

describe("CardFooter", () => {
  it("does not vertically center its content", () => {
    const { container } = render(<CardFooter>Footer</CardFooter>);
    expect(container.firstElementChild).not.toHaveClass("items-center");
  });

  it("remains a flex row", () => {
    const { container } = render(<CardFooter>Footer</CardFooter>);
    expect(container.firstElementChild).toHaveClass("flex");
  });
});
