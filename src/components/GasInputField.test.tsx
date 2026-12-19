import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { GasInputField, HIGH_GAS_WARNING_RATIO, validateGas } from "./GasInputField";
import { SOROBAN_MAX_INSTRUCTIONS } from "./GasOptimizer";

describe("validateGas (#1287)", () => {
  it("defaults to the Soroban per-transaction instruction limit", () => {
    expect(validateGas(String(SOROBAN_MAX_INSTRUCTIONS)).status).toBe("warning");
    expect(validateGas(String(SOROBAN_MAX_INSTRUCTIONS + 1)).status).toBe("error");
  });

  it.each([
    ["", "empty", false],
    ["1000", "ok", true], // exactly 50% is not "> 50%"
    ["1001", "warning", true],
    ["2000", "warning", true],
    ["2001", "error", false],
  ])("classifies %s against a max of 2000", (raw, status, valid) => {
    const result = validateGas(raw, 2000);
    expect(result.status).toBe(status);
    expect(result.valid).toBe(valid);
  });

  it("warns above 50% of the limit and errors above the limit", () => {
    expect(validateGas("1000", 1000).status).toBe("warning");
    expect(validateGas("1001", 1000).status).toBe("error");
    expect(validateGas("500", 1000).status).toBe("ok");
    expect(validateGas("501", 1000).status).toBe("warning");
    expect(HIGH_GAS_WARNING_RATIO).toBe(0.5);
  });

  it.each(["abc", "-5", "1.5", "0", "1e9"])("rejects malformed value %s", (raw) => {
    const result = validateGas(raw, 1000);
    expect(result.status).toBe("error");
    expect(result.valid).toBe(false);
  });

  it("rejects 999,999,999 gas against the chain limit", () => {
    const result = validateGas("999,999,999");
    expect(result.status).toBe("error");
    expect(result.gas).toBe(999_999_999);
    expect(result.message).toMatch(/exceeds the chain limit/);
  });

  it("rejects values beyond safe integer range", () => {
    expect(validateGas("99999999999999999999999").valid).toBe(false);
  });
});

describe("GasInputField (#1287)", () => {
  function type(value: string) {
    fireEvent.change(screen.getByLabelText("Gas limit"), { target: { value } });
  }

  it("shows no warning or error for a normal value", () => {
    render(<GasInputField maxGas={1000} />);
    type("200");
    expect(screen.queryByTestId("gas-warning")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Gas limit")).toHaveAttribute("aria-invalid", "false");
  });

  it("shows a warning for gas above 50% of the chain limit", () => {
    render(<GasInputField maxGas={1000} />);
    type("800");
    expect(screen.getByTestId("gas-warning")).toHaveTextContent("80% of the chain limit");
    expect(screen.getByLabelText("Gas limit")).toHaveAttribute("aria-invalid", "false");
  });

  it("shows an error for gas exceeding the chain limit", () => {
    render(<GasInputField maxGas={1000} />);
    type("1500");
    expect(screen.getByText(/exceeds the chain limit of 1,000/)).toBeInTheDocument();
    const input = screen.getByLabelText("Gas limit") as HTMLInputElement;
    expect(input).toHaveAttribute("aria-invalid", "true");
    // Native form submission is blocked too.
    expect(input.validity.valid).toBe(false);
  });

  it("errors on 999,999,999 gas with the default Soroban limit", () => {
    render(<GasInputField />);
    type("999999999");
    expect(screen.getByText(/exceeds the chain limit of 100,000,000/)).toBeInTheDocument();
  });

  it("does not let the user submit invalid gas", () => {
    const onSubmit = vi.fn();
    render(<GasInputField maxGas={1000} onSubmit={onSubmit} />);
    const button = screen.getByRole("button", { name: "Submit" });

    // Empty
    expect(button).toBeDisabled();

    type("5000");
    expect(button).toBeDisabled();
    fireEvent.click(button);
    fireEvent.keyDown(screen.getByLabelText("Gas limit"), { key: "Enter" });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("allows submitting valid and high-but-valid gas", () => {
    const onSubmit = vi.fn();
    render(<GasInputField maxGas={1000} onSubmit={onSubmit} />);
    const button = screen.getByRole("button", { name: "Submit" });

    type("300");
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(onSubmit).toHaveBeenLastCalledWith(300);

    type("900");
    fireEvent.keyDown(screen.getByLabelText("Gas limit"), { key: "Enter" });
    expect(onSubmit).toHaveBeenLastCalledWith(900);
  });

  it("reports validation results through onChange", () => {
    const onChange = vi.fn();
    render(<GasInputField maxGas={1000} onChange={onChange} />);
    type("2000");
    expect(onChange).toHaveBeenLastCalledWith(
      "2000",
      expect.objectContaining({ status: "error", valid: false, gas: 2000 }),
    );
  });

  it("validates a controlled value", () => {
    const { rerender } = render(<GasInputField value="100" maxGas={1000} onChange={() => {}} />);
    expect(screen.queryByTestId("gas-warning")).not.toBeInTheDocument();
    rerender(<GasInputField value="700" maxGas={1000} onChange={() => {}} />);
    expect(screen.getByTestId("gas-warning")).toBeInTheDocument();
  });
});
