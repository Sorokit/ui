import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { InputField } from "./InputField";

const COUNTER = "input-character-count";

describe("InputField character counter (#1290)", () => {
  it("is hidden until the field is focused", () => {
    render(<InputField label="Memo" maxLength={100} />);
    expect(screen.queryByTestId(COUNTER)).not.toBeInTheDocument();
  });

  it('shows "X / MAX characters" on focus', async () => {
    const user = userEvent.setup();
    render(<InputField label="Memo" maxLength={100} defaultValue="0123456789" />);

    await user.click(screen.getByLabelText("Memo"));
    expect(screen.getByTestId(COUNTER)).toHaveTextContent("10 / 100 characters");
  });

  it("hides the counter again on blur", async () => {
    const user = userEvent.setup();
    render(
      <>
        <InputField label="Memo" maxLength={100} />
        <button type="button">Elsewhere</button>
      </>,
    );

    await user.click(screen.getByLabelText("Memo"));
    expect(screen.getByTestId(COUNTER)).toBeInTheDocument();
    await user.tab();
    expect(screen.queryByTestId(COUNTER)).not.toBeInTheDocument();
  });

  it("updates as the user types into an uncontrolled field", async () => {
    const user = userEvent.setup();
    render(<InputField label="Memo" maxLength={28} />);

    await user.type(screen.getByLabelText("Memo"), "hello");
    expect(screen.getByTestId(COUNTER)).toHaveTextContent("5 / 28 characters");
  });

  it("tracks a controlled value", async () => {
    const user = userEvent.setup();
    function Controlled() {
      const [value, setValue] = useState("ab");
      return (
        <InputField
          label="Memo"
          maxLength={10}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      );
    }
    render(<Controlled />);

    await user.type(screen.getByLabelText("Memo"), "cd");
    expect(screen.getByTestId(COUNTER)).toHaveTextContent("4 / 10 characters");
  });

  it("works with maxLength: the input enforces the limit and the count stops there", async () => {
    const user = userEvent.setup();
    render(<InputField label="Code" maxLength={3} />);
    const input = screen.getByLabelText("Code");

    expect(input).toHaveAttribute("maxLength", "3");
    await user.type(input, "abcdef");
    expect(input).toHaveValue("abc");
    expect(screen.getByTestId(COUNTER)).toHaveTextContent("3 / 3 characters");
  });

  it("does not render a counter without maxLength", async () => {
    const user = userEvent.setup();
    render(<InputField label="Memo" />);
    await user.click(screen.getByLabelText("Memo"));
    expect(screen.queryByTestId(COUNTER)).not.toBeInTheDocument();
  });

  it("can be turned off with showCharacterCount={false}", async () => {
    const user = userEvent.setup();
    render(<InputField label="Memo" maxLength={10} showCharacterCount={false} />);
    await user.click(screen.getByLabelText("Memo"));
    expect(screen.queryByTestId(COUNTER)).not.toBeInTheDocument();
  });

  it("links the counter to the input via aria-describedby while focused", async () => {
    const user = userEvent.setup();
    render(<InputField label="Memo" maxLength={10} hint="Optional" />);
    const input = screen.getByLabelText("Memo");

    await user.click(input);
    const counter = screen.getByTestId(COUNTER);
    expect(input.getAttribute("aria-describedby")?.split(" ")).toContain(counter.id);
    expect(input).toHaveAccessibleDescription(/Optional/);
  });
});
