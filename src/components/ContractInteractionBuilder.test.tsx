import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { ContractSpec } from "./ContractInteractionBuilder";
import { ContractInteractionBuilder } from "./ContractInteractionBuilder";

const MOCK_SPEC: ContractSpec = {
  contractId: "CA3Q5T6Y5H7XQWZ5X4X7Y5H7XQWZ5X4X7Y5H7XQWZ5X4X7Y5H7XQWZ5X4",
  methods: [
    {
      name: "transfer",
      args: [
        { name: "from", type: "address", description: "Sender account address" },
        { name: "to", type: "address", description: "Recipient account address" },
        { name: "amount", type: "i128", description: "Amount in smallest units" },
      ],
      description: "Transfer tokens from one account to another",
    },
    {
      name: "balance",
      args: [{ name: "id", type: "address" }],
      description: "Get the balance of an account",
    },
    {
      name: "name",
      args: [],
      description: "Get the token name",
      returnType: "string",
    },
  ],
};

describe("ContractInteractionBuilder", () => {
  it("renders the section title", () => {
    render(<ContractInteractionBuilder />);
    expect(screen.getByText("Contract Interaction Builder")).toBeInTheDocument();
  });

  it("renders contract address input", () => {
    render(<ContractInteractionBuilder />);
    expect(
      screen.getByRole("textbox", { name: "Contract Address" }),
    ).toBeInTheDocument();
  });

  it("validates contract address starts with C", () => {
    render(<ContractInteractionBuilder />);
    const input = screen.getByRole("textbox", { name: "Contract Address" });
    fireEvent.change(input, { target: { value: "invalid" } });
    expect(
      screen.getByText("Contract address must start with 'C'"),
    ).toBeInTheDocument();
  });

  it("validates contract address is required", () => {
    render(<ContractInteractionBuilder />);
    const input = screen.getByRole("textbox", { name: "Contract Address" });
    fireEvent.change(input, { target: { value: "C" } });
    fireEvent.change(input, { target: { value: "" } });
    expect(
      screen.getByText("Contract address is required"),
    ).toBeInTheDocument();
  });

  it("renders method selector dropdown when contract spec is provided", () => {
    render(<ContractInteractionBuilder contractSpec={MOCK_SPEC} />);
    expect(
      screen.getByRole("combobox", { name: "Method" }),
    ).toBeInTheDocument();
  });

  it("displays methods from contract spec in dropdown", () => {
    render(<ContractInteractionBuilder contractSpec={MOCK_SPEC} />);
    const select = screen.getByRole("combobox", { name: "Method" });
    expect(select).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /transfer/ })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /balance/ })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /^name/ })).toBeInTheDocument();
  });

  it("renders dynamic argument inputs when a method is selected", () => {
    render(<ContractInteractionBuilder contractSpec={MOCK_SPEC} />);
    const select = screen.getByRole("combobox", { name: "Method" });
    fireEvent.change(select, { target: { value: "transfer" } });

    expect(screen.getByText("from")).toBeInTheDocument();
    expect(screen.getByText("to")).toBeInTheDocument();
    expect(screen.getByText("amount")).toBeInTheDocument();
  });

  it("shows type labels next to argument names", () => {
    render(<ContractInteractionBuilder contractSpec={MOCK_SPEC} />);
    const select = screen.getByRole("combobox", { name: "Method" });
    fireEvent.change(select, { target: { value: "transfer" } });

    expect(screen.getAllByText("address").length).toBe(2);
    expect(screen.getByText("i128")).toBeInTheDocument();
  });

  it("shows 'no arguments' message for methods without args", () => {
    render(<ContractInteractionBuilder contractSpec={MOCK_SPEC} />);
    const select = screen.getByRole("combobox", { name: "Method" });
    fireEvent.change(select, { target: { value: "name" } });

    expect(
      screen.getByText("This method takes no arguments."),
    ).toBeInTheDocument();
  });

  it("generates call preview when contract ID and method are filled", () => {
    render(<ContractInteractionBuilder contractSpec={MOCK_SPEC} />);

    const contractInput = screen.getByRole("textbox", { name: "Contract Address" });
    fireEvent.change(contractInput, {
      target: { value: MOCK_SPEC.contractId },
    });

    const select = screen.getByRole("combobox", { name: "Method" });
    fireEvent.change(select, { target: { value: "transfer" } });

    expect(screen.getByText("Generated Call Preview")).toBeInTheDocument();
  });

  it("renders copy button for the generated XDR preview", () => {
    render(<ContractInteractionBuilder contractSpec={MOCK_SPEC} />);

    const contractInput = screen.getByRole("textbox", { name: "Contract Address" });
    fireEvent.change(contractInput, {
      target: { value: MOCK_SPEC.contractId },
    });

    const select = screen.getByRole("combobox", { name: "Method" });
    fireEvent.change(select, { target: { value: "transfer" } });

    expect(
      screen.getByRole("button", { name: "Copy generated XDR" }),
    ).toBeInTheDocument();
  });

  it.each([
    [
      "u64",
      [{ name: "amount", type: "u64" as const }],
      { amount: "42" },
      "eyJjb250cmFjdElkIjoiQ0EzUTVUNlk1SDdYUVdaNVg0WDdZNUg3WFFXWjVYNFg3WTVIN1hRV1o1WDRYN1k1SDdYUVdaNVg0IiwibWV0aG9kIjoicmVhZCIsImFyZ3MiOlt7Im5hbWUiOiJhbW91bnQiLCJ0eXBlIjoidTY0IiwidmFsdWUiOiI0MiJ9XX0=",
    ],
    [
      "string",
      [{ name: "message", type: "string" as const }],
      { message: "hello" },
      "eyJjb250cmFjdElkIjoiQ0EzUTVUNlk1SDdYUVdaNVg0WDdZNUg3WFFXWjVYNFg3WTVIN1hRV1o1WDRYN1k1SDdYUVdaNVg0IiwibWV0aG9kIjoicmVhZCIsImFyZ3MiOlt7Im5hbWUiOiJtZXNzYWdlIiwidHlwZSI6InN0cmluZyIsInZhbHVlIjoiaGVsbG8ifV19",
    ],
    [
      "address",
      [{ name: "owner", type: "address" as const }],
      { owner: "GABC" },
      "eyJjb250cmFjdElkIjoiQ0EzUTVUNlk1SDdYUVdaNVg0WDdZNUg3WFFXWjVYNFg3WTVIN1hRV1o1WDRYN1k1SDdYUVdaNVg0IiwibWV0aG9kIjoicmVhZCIsImFyZ3MiOlt7Im5hbWUiOiJvd25lciIsInR5cGUiOiJhZGRyZXNzIiwidmFsdWUiOiJHQUJDIn1dfQ==",
    ],
  ])("generates the expected XDR preview for a %s argument", (_type, args, values, expectedXdr) => {
    const spec: ContractSpec = {
      contractId: MOCK_SPEC.contractId,
      methods: [{ name: "read", args }],
    };
    render(<ContractInteractionBuilder contractSpec={spec} />);

    fireEvent.change(screen.getByRole("textbox", { name: "Contract Address" }), {
      target: { value: MOCK_SPEC.contractId },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "Method" }), {
      target: { value: "read" },
    });
    const [argName] = Object.keys(values);
    const input =
      screen.queryByRole("textbox", { name: argName }) ??
      screen.getByRole("spinbutton", { name: argName });
    fireEvent.change(input, {
      target: { value: (values as Record<string, string>)[argName] },
    });

    expect(screen.getByText(expectedXdr)).toBeInTheDocument();
  });

  it("calls onParamsReady when Generate button is clicked", () => {
    const onParamsReady = vi.fn();
    render(
      <ContractInteractionBuilder
        contractSpec={MOCK_SPEC}
        onParamsReady={onParamsReady}
      />,
    );

    const contractInput = screen.getByRole("textbox", { name: "Contract Address" });
    fireEvent.change(contractInput, {
      target: { value: MOCK_SPEC.contractId },
    });

    const select = screen.getByRole("combobox", { name: "Method" });
    fireEvent.change(select, { target: { value: "name" } });

    fireEvent.click(screen.getByText("Generate Contract Call"));

    expect(onParamsReady).toHaveBeenCalledWith(
      expect.objectContaining({
        contractId: MOCK_SPEC.contractId,
        method: "name",
        xdr: expect.any(String),
      }),
    );
  });

  it("disables the submit button and shows a spinner after one click, calling onInvoke only once (#1278)", () => {
    const onParamsReady = vi.fn();
    const onInvoke = vi.fn();
    render(
      <ContractInteractionBuilder
        contractSpec={MOCK_SPEC}
        onParamsReady={onParamsReady}
        onInvoke={onInvoke}
      />,
    );

    const contractInput = screen.getByRole("textbox", { name: "Contract Address" });
    fireEvent.change(contractInput, {
      target: { value: MOCK_SPEC.contractId },
    });
    const select = screen.getByRole("combobox", { name: "Method" });
    fireEvent.change(select, { target: { value: "name" } });

    const button = screen.getByRole("button", { name: /generate contract call/i });
    fireEvent.click(button);

    expect(onParamsReady).toHaveBeenCalledTimes(1);
    expect(onInvoke).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: /submitting/i })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /submitting/i }));

    expect(onParamsReady).toHaveBeenCalledTimes(1);
    expect(onInvoke).toHaveBeenCalledTimes(1);
  });

  it("re-enables the submit button once a different method is selected (#1278)", () => {
    const onParamsReady = vi.fn();
    render(
      <ContractInteractionBuilder
        contractSpec={MOCK_SPEC}
        onParamsReady={onParamsReady}
      />,
    );

    const contractInput = screen.getByRole("textbox", { name: "Contract Address" });
    fireEvent.change(contractInput, {
      target: { value: MOCK_SPEC.contractId },
    });
    const select = screen.getByRole("combobox", { name: "Method" });
    fireEvent.change(select, { target: { value: "name" } });
    fireEvent.click(screen.getByRole("button", { name: /generate contract call/i }));

    expect(screen.getByRole("button", { name: /submitting/i })).toBeDisabled();

    fireEvent.change(select, { target: { value: "" } });
    fireEvent.change(select, { target: { value: "name" } });

    expect(
      screen.getByRole("button", { name: /generate contract call/i }),
    ).not.toBeDisabled();
  });

  it("stays disabled while the parent reports isSubmitting, independent of the click guard (#1278)", () => {
    const onParamsReady = vi.fn();
    render(
      <ContractInteractionBuilder
        contractSpec={MOCK_SPEC}
        onParamsReady={onParamsReady}
        isSubmitting
      />,
    );

    const contractInput = screen.getByRole("textbox", { name: "Contract Address" });
    fireEvent.change(contractInput, {
      target: { value: MOCK_SPEC.contractId },
    });
    const select = screen.getByRole("combobox", { name: "Method" });
    fireEvent.change(select, { target: { value: "name" } });

    expect(screen.getByRole("button", { name: /submitting/i })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /submitting/i }));
    expect(onParamsReady).not.toHaveBeenCalled();
  });

  it("disables generate button when method not selected", () => {
    const onParamsReady = vi.fn();
    render(
      <ContractInteractionBuilder
        contractSpec={MOCK_SPEC}
        onParamsReady={onParamsReady}
      />,
    );

    expect(screen.getByText("Generate Contract Call")).toBeDisabled();
  });

  it("disables generate button when contract ID is empty", () => {
    const onParamsReady = vi.fn();
    render(
      <ContractInteractionBuilder
        contractSpec={{ ...MOCK_SPEC, contractId: "" }}
        onParamsReady={onParamsReady}
      />,
    );

    const select = screen.getByRole("combobox", { name: "Method" });
    fireEvent.change(select, { target: { value: "transfer" } });

    expect(screen.getByText("Generate Contract Call")).toBeDisabled();
  });

  it("renders accessible region landmark", () => {
    render(<ContractInteractionBuilder />);
    expect(
      screen.getByRole("region", {
        name: "Contract Interaction Builder",
      }),
    ).toBeInTheDocument();
  });

  it("renders bool type as a select dropdown", () => {
    const specWithBool: ContractSpec = {
      ...MOCK_SPEC,
      methods: [
        {
          name: "toggle",
          args: [{ name: "enabled", type: "bool" }],
        },
      ],
    };
    render(<ContractInteractionBuilder contractSpec={specWithBool} />);
    const select = screen.getByRole("combobox", { name: "Method" });
    fireEvent.change(select, { target: { value: "toggle" } });

    const boolSelect = screen.getByRole("combobox", { name: "enabled" });
    expect(boolSelect).toBeInTheDocument();
    expect(boolSelect).toContainHTML("option");
  });

  it("displays tooltip info for arguments with description", () => {
    render(<ContractInteractionBuilder contractSpec={MOCK_SPEC} />);
    const select = screen.getByRole("combobox", { name: "Method" });
    fireEvent.change(select, { target: { value: "transfer" } });

    expect(screen.getByLabelText("Sender account address")).toBeInTheDocument();
    expect(screen.getByLabelText("Recipient account address")).toBeInTheDocument();
    expect(screen.getByLabelText("Amount in smallest units")).toBeInTheDocument();
  });

  it("works without contract spec (manual input mode)", () => {
    render(<ContractInteractionBuilder />);

    const contractInput = screen.getByRole("textbox", { name: "Contract Address" });
    fireEvent.change(contractInput, {
      target: { value: "CA3Q5T6Y5H7XQWZ5X4X7Y5H7XQWZ5X4X7Y5H7XQWZ5X4X7Y5H7XQWZ5X4" },
    });

    expect(
      screen.queryByRole("combobox", { name: "Method" }),
    ).not.toBeInTheDocument();
  });

  it("rejects a contract address that is too short", () => {
    render(<ContractInteractionBuilder />);
    const input = screen.getByRole("textbox", { name: "Contract Address" });
    fireEvent.change(input, { target: { value: `C${"A".repeat(14)}` } });
    expect(
      screen.getByText("Contract address is too short"),
    ).toBeInTheDocument();
  });

  it("rejects a 56-char contract address with invalid base32 characters", () => {
    render(<ContractInteractionBuilder />);
    const input = screen.getByRole("textbox", { name: "Contract Address" });
    fireEvent.change(input, { target: { value: `C${"0".repeat(55)}` } });
    expect(
      screen.getByText("Contract address is not a valid Soroban contract ID"),
    ).toBeInTheDocument();
  });

  it("accepts a strict 56-char contract address", () => {
    render(<ContractInteractionBuilder />);
    const input = screen.getByRole("textbox", { name: "Contract Address" });
    fireEvent.change(input, { target: { value: `C${"A".repeat(55)}` } });
    expect(
      screen.queryByText(/not a valid Soroban contract ID/),
    ).not.toBeInTheDocument();
  });

  it("renders a JSON input with live validation for complex types", () => {
    const spec: ContractSpec = {
      ...MOCK_SPEC,
      methods: [{ name: "batch", args: [{ name: "items", type: "vec" }] }],
    };
    render(<ContractInteractionBuilder contractSpec={spec} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Method" }), {
      target: { value: "batch" },
    });

    const textarea = screen.getByRole("textbox", { name: "items" });
    fireEvent.change(textarea, { target: { value: "{bad" } });
    expect(screen.getByText("Invalid JSON")).toBeInTheDocument();

    fireEvent.change(textarea, { target: { value: "[1, 2, 3]" } });
    expect(screen.queryByText("Invalid JSON")).not.toBeInTheDocument();
  });

  describe("recursive nested-value validation for complex types (#906)", () => {
    it("flags a null element nested inside a vec", () => {
      const spec: ContractSpec = {
        ...MOCK_SPEC,
        methods: [{ name: "batch", args: [{ name: "items", type: "vec" }] }],
      };
      render(<ContractInteractionBuilder contractSpec={spec} />);
      fireEvent.change(screen.getByRole("combobox", { name: "Method" }), {
        target: { value: "batch" },
      });

      const textarea = screen.getByRole("textbox", { name: "items" });
      fireEvent.change(textarea, { target: { value: "[1, null, 3]" } });

      expect(screen.getByText(/value\[1\] is empty/)).toBeInTheDocument();
    });

    it("flags an empty-string element nested inside a tuple two levels deep", () => {
      const spec: ContractSpec = {
        ...MOCK_SPEC,
        methods: [{ name: "pair", args: [{ name: "data", type: "tuple" }] }],
      };
      render(<ContractInteractionBuilder contractSpec={spec} />);
      fireEvent.change(screen.getByRole("combobox", { name: "Method" }), {
        target: { value: "pair" },
      });

      const textarea = screen.getByRole("textbox", { name: "data" });
      fireEvent.change(textarea, { target: { value: '[1, ["ok", ""]]' } });

      expect(screen.getByText(/value\[1\]\[1\] is empty/)).toBeInTheDocument();
    });

    it("flags a missing field nested inside a map/struct", () => {
      const spec: ContractSpec = {
        ...MOCK_SPEC,
        methods: [{ name: "configure", args: [{ name: "settings", type: "map" }] }],
      };
      render(<ContractInteractionBuilder contractSpec={spec} />);
      fireEvent.change(screen.getByRole("combobox", { name: "Method" }), {
        target: { value: "configure" },
      });

      const textarea = screen.getByRole("textbox", { name: "settings" });
      fireEvent.change(textarea, { target: { value: '{"owner": "GABC", "backup": null}' } });

      expect(screen.getByText(/value\.backup is empty/)).toBeInTheDocument();
    });

    it("accepts a fully populated nested vec/tuple/map with no empty elements", () => {
      const spec: ContractSpec = {
        ...MOCK_SPEC,
        methods: [{ name: "batch", args: [{ name: "items", type: "vec" }] }],
      };
      render(<ContractInteractionBuilder contractSpec={spec} />);
      fireEvent.change(screen.getByRole("combobox", { name: "Method" }), {
        target: { value: "batch" },
      });

      const textarea = screen.getByRole("textbox", { name: "items" });
      fireEvent.change(textarea, {
        target: { value: '[1, ["ok", "also-ok"], {"k": "v"}]' },
      });

      expect(screen.queryByText("Invalid JSON")).not.toBeInTheDocument();
      expect(screen.queryByText(/is empty/)).not.toBeInTheDocument();
    });

    it("does not flag an empty value before the user has typed anything", () => {
      const spec: ContractSpec = {
        ...MOCK_SPEC,
        methods: [{ name: "batch", args: [{ name: "items", type: "vec" }] }],
      };
      render(<ContractInteractionBuilder contractSpec={spec} />);
      fireEvent.change(screen.getByRole("combobox", { name: "Method" }), {
        target: { value: "batch" },
      });

      expect(screen.queryByText(/is empty/)).not.toBeInTheDocument();
      expect(screen.queryByText("Invalid JSON")).not.toBeInTheDocument();
    });
  });

  describe("safe BigInt parsing for u128/i128 (#906)", () => {
    it("rejects a decimal value for i128 with an inline error instead of throwing", () => {
      const spec: ContractSpec = {
        ...MOCK_SPEC,
        methods: [{ name: "setAmount", args: [{ name: "amount", type: "i128" }] }],
      };
      render(<ContractInteractionBuilder contractSpec={spec} />);
      fireEvent.change(screen.getByRole("combobox", { name: "Method" }), {
        target: { value: "setAmount" },
      });

      const input = screen.getByRole("textbox", { name: "amount" });
      fireEvent.change(input, { target: { value: "12.5" } });

      expect(
        screen.getByText(/Enter a whole number for i128/),
      ).toBeInTheDocument();
    });

    it("rejects non-numeric text for u128 with an inline error instead of throwing", () => {
      const spec: ContractSpec = {
        ...MOCK_SPEC,
        methods: [{ name: "setAmount", args: [{ name: "amount", type: "u128" }] }],
      };
      render(<ContractInteractionBuilder contractSpec={spec} />);
      fireEvent.change(screen.getByRole("combobox", { name: "Method" }), {
        target: { value: "setAmount" },
      });

      const input = screen.getByRole("textbox", { name: "amount" });
      fireEvent.change(input, { target: { value: "not-a-number" } });

      expect(
        screen.getByText(/Enter a whole number for u128/),
      ).toBeInTheDocument();
    });

    it("rejects a negative value for u128 as out of range", () => {
      const spec: ContractSpec = {
        ...MOCK_SPEC,
        methods: [{ name: "setAmount", args: [{ name: "amount", type: "u128" }] }],
      };
      render(<ContractInteractionBuilder contractSpec={spec} />);
      fireEvent.change(screen.getByRole("combobox", { name: "Method" }), {
        target: { value: "setAmount" },
      });

      const input = screen.getByRole("textbox", { name: "amount" });
      fireEvent.change(input, { target: { value: "-5" } });

      expect(screen.getByText(/out of range for u128/)).toBeInTheDocument();
    });

    it("rejects a value above the 128-bit bound as out of range", () => {
      const spec: ContractSpec = {
        ...MOCK_SPEC,
        methods: [{ name: "setAmount", args: [{ name: "amount", type: "u128" }] }],
      };
      render(<ContractInteractionBuilder contractSpec={spec} />);
      fireEvent.change(screen.getByRole("combobox", { name: "Method" }), {
        target: { value: "setAmount" },
      });

      const input = screen.getByRole("textbox", { name: "amount" });
      // 2^128, one past the unsigned 128-bit maximum.
      fireEvent.change(input, {
        target: { value: "340282366920938463463374607431768211456" },
      });

      expect(screen.getByText(/out of range for u128/)).toBeInTheDocument();
    });

    it("accepts a large valid i128 value with no error", () => {
      const spec: ContractSpec = {
        ...MOCK_SPEC,
        methods: [{ name: "setAmount", args: [{ name: "amount", type: "i128" }] }],
      };
      render(<ContractInteractionBuilder contractSpec={spec} />);
      fireEvent.change(screen.getByRole("combobox", { name: "Method" }), {
        target: { value: "setAmount" },
      });

      const input = screen.getByRole("textbox", { name: "amount" });
      fireEvent.change(input, { target: { value: "-170141183460469231731687303715884105728" } });

      expect(screen.queryByText(/Enter a whole number/)).not.toBeInTheDocument();
      expect(screen.queryByText(/out of range/)).not.toBeInTheDocument();
      expect(screen.queryByText(/is not a valid/)).not.toBeInTheDocument();
    });

    it("does not show an error before the user has typed anything", () => {
      const spec: ContractSpec = {
        ...MOCK_SPEC,
        methods: [{ name: "setAmount", args: [{ name: "amount", type: "i128" }] }],
      };
      render(<ContractInteractionBuilder contractSpec={spec} />);
      fireEvent.change(screen.getByRole("combobox", { name: "Method" }), {
        target: { value: "setAmount" },
      });

      expect(screen.queryByText(/Enter a whole number/)).not.toBeInTheDocument();
    });
  });

  describe("multi-auth entry review (#906)", () => {
    it("shows an authorization entry per address argument when a method has more than one", () => {
      render(<ContractInteractionBuilder contractSpec={MOCK_SPEC} />);
      fireEvent.change(screen.getByRole("combobox", { name: "Method" }), {
        target: { value: "transfer" },
      });

      expect(screen.getByText("Authorization Entries")).toBeInTheDocument();
      expect(screen.getByText("Signer: from")).toBeInTheDocument();
      expect(screen.getByText("Signer: to")).toBeInTheDocument();
      expect(
        screen.getByRole("checkbox", { name: "from requires authorization" }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("checkbox", { name: "to requires authorization" }),
      ).toBeInTheDocument();
    });

    it("does not show the authorization panel for a method with fewer than two address arguments", () => {
      render(<ContractInteractionBuilder contractSpec={MOCK_SPEC} />);
      fireEvent.change(screen.getByRole("combobox", { name: "Method" }), {
        target: { value: "balance" },
      });

      expect(screen.queryByText("Authorization Entries")).not.toBeInTheDocument();
    });

    it("defaults each authorization entry to requiring auth and allows unchecking it", () => {
      render(<ContractInteractionBuilder contractSpec={MOCK_SPEC} />);
      fireEvent.change(screen.getByRole("combobox", { name: "Method" }), {
        target: { value: "transfer" },
      });

      const fromCheckbox = screen.getByRole("checkbox", {
        name: "from requires authorization",
      });
      expect(fromCheckbox).toBeChecked();

      fireEvent.click(fromCheckbox);
      expect(fromCheckbox).not.toBeChecked();

      // Unrelated entry is unaffected by toggling "from".
      expect(
        screen.getByRole("checkbox", { name: "to requires authorization" }),
      ).toBeChecked();
    });

    it("reflects the filled-in address value next to each authorization entry", () => {
      render(<ContractInteractionBuilder contractSpec={MOCK_SPEC} />);
      fireEvent.change(screen.getByRole("combobox", { name: "Method" }), {
        target: { value: "transfer" },
      });

      // The input's accessible name is the arg name ("from"); the arg's
      // `description` ("Sender account address") labels a separate tooltip
      // span, not the input itself.
      fireEvent.change(screen.getByRole("textbox", { name: "from" }), {
        target: { value: "GSENDER123" },
      });

      expect(screen.getByText("GSENDER123")).toBeInTheDocument();
    });

    it("passes authEntries through to onParamsReady reflecting the current toggle state", () => {
      const onParamsReady = vi.fn();
      render(
        <ContractInteractionBuilder
          contractSpec={MOCK_SPEC}
          onParamsReady={onParamsReady}
        />,
      );

      fireEvent.change(screen.getByRole("textbox", { name: "Contract Address" }), {
        target: { value: MOCK_SPEC.contractId },
      });
      fireEvent.change(screen.getByRole("combobox", { name: "Method" }), {
        target: { value: "transfer" },
      });
      fireEvent.change(screen.getByRole("textbox", { name: "from" }), {
        target: { value: "GSENDER123" },
      });
      fireEvent.change(screen.getByRole("textbox", { name: "to" }), {
        target: { value: "GRECIPIENT456" },
      });
      fireEvent.change(screen.getByRole("textbox", { name: "amount" }), {
        target: { value: "100" },
      });

      fireEvent.click(
        screen.getByRole("checkbox", { name: "to requires authorization" }),
      );
      fireEvent.click(screen.getByText("Generate Contract Call"));

      expect(onParamsReady).toHaveBeenCalledWith(
        expect.objectContaining({
          authEntries: [
            { argName: "from", address: "GSENDER123", needsAuth: true },
            { argName: "to", address: "GRECIPIENT456", needsAuth: false },
          ],
        }),
      );
    });
  });

  describe("contract spec JSON parsing and error banner (#1036)", () => {
    it("renders an error banner instead of a blank form for malformed JSON spec", () => {
      render(<ContractInteractionBuilder spec="{invalid json" />);

      const alert = screen.getByRole("alert");
      expect(alert).toBeInTheDocument();
      expect(
        screen.getByText("Unable to load contract specification"),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/could not be loaded/i),
      ).toBeInTheDocument();
      expect(screen.getByTestId("spec-parse-error").textContent).toBeTruthy();
      expect(
        screen.queryByRole("textbox", { name: "Contract Address" }),
      ).not.toBeInTheDocument();
    });

    it("renders an error banner when JSON is valid syntax but missing required fields", () => {
      render(
        <ContractInteractionBuilder
          spec={JSON.stringify({ contractId: MOCK_SPEC.contractId })}
        />,
      );

      expect(screen.getByRole("alert")).toBeInTheDocument();
      expect(screen.getByTestId("spec-parse-error")).toHaveTextContent(
        /Missing required field "methods"/,
      );
      expect(
        screen.queryByRole("combobox", { name: "Method" }),
      ).not.toBeInTheDocument();
    });

    it("renders an error banner when an object spec is missing contractId", () => {
      const invalidObject = { methods: [] } as unknown as ContractSpec;
      render(<ContractInteractionBuilder spec={invalidObject} />);

      expect(screen.getByRole("alert")).toBeInTheDocument();
      expect(screen.getByTestId("spec-parse-error")).toHaveTextContent(
        /Missing required field "contractId"/,
      );
    });

    it("truncates raw parse error messages to at most 200 characters", () => {
      const longError = "X".repeat(320);
      const parseSpy = vi.spyOn(JSON, "parse").mockImplementationOnce(() => {
        throw new SyntaxError(longError);
      });

      try {
        render(<ContractInteractionBuilder spec="{bad" />);
        const details = screen.getByTestId("spec-parse-error").textContent ?? "";
        expect(details.length).toBeLessThanOrEqual(200);
        expect(details.endsWith("…")).toBe(true);
      } finally {
        parseSpy.mockRestore();
      }
    });

    it("provides a 'Copy spec' button that copies the raw spec to the clipboard", async () => {
      const rawBadSpec = '{"contractId": broken}';
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText },
        configurable: true,
      });

      render(<ContractInteractionBuilder spec={rawBadSpec} />);

      const copyButton = screen.getByRole("button", { name: /copy spec/i });
      expect(copyButton).toBeInTheDocument();

      fireEvent.click(copyButton);

      expect(writeText).toHaveBeenCalledWith(rawBadSpec);
      expect(
        await screen.findByRole("button", { name: /copied spec/i }),
      ).toBeInTheDocument();
    });

    it("parses a valid JSON string spec and renders the interactive form", () => {
      render(<ContractInteractionBuilder spec={JSON.stringify(MOCK_SPEC)} />);

      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(
        screen.getByRole("textbox", { name: "Contract Address" }),
      ).toHaveValue(MOCK_SPEC.contractId);
      expect(screen.getByRole("combobox", { name: "Method" })).toBeInTheDocument();
      expect(screen.getByRole("option", { name: /transfer/ })).toBeInTheDocument();
    });

    it("clears the error banner when a valid spec is passed after a malformed one", () => {
      const { rerender } = render(
        <ContractInteractionBuilder spec="{malformed" />,
      );

      expect(screen.getByRole("alert")).toBeInTheDocument();
      expect(
        screen.queryByRole("combobox", { name: "Method" }),
      ).not.toBeInTheDocument();

      rerender(<ContractInteractionBuilder spec={JSON.stringify(MOCK_SPEC)} />);

      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(
        screen.getByRole("textbox", { name: "Contract Address" }),
      ).toHaveValue(MOCK_SPEC.contractId);
      expect(screen.getByRole("combobox", { name: "Method" })).toBeInTheDocument();
    });
  });
});

describe("ContractInteractionBuilder validation (#1301)", () => {
  const VALID_ID = `C${"A".repeat(55)}`;

  const selectMethod = (value: string) =>
    fireEvent.change(screen.getByRole("combobox", { name: "Method" }), {
      target: { value },
    });
  const type = (name: string, value: string) =>
    fireEvent.change(screen.getByRole("textbox", { name }), { target: { value } });
  const generateButton = () =>
    screen.getByRole("button", { name: "Generate Contract Call" });

  describe("contract address", () => {
    it.each([
      ["blank", "   ", "Contract address is required"],
      ["a G… account address", `G${"A".repeat(55)}`, "Contract address must start with 'C'"],
      ["lowercase", `c${"a".repeat(55)}`, "Contract address must start with 'C'"],
      ["one character short", `C${"A".repeat(54)}`, "Contract address is too short"],
      ["one character long", `C${"A".repeat(56)}`, "Contract address is not a valid Soroban contract ID"],
      ["outside base32", `C${"A".repeat(54)}1`, "Contract address is not a valid Soroban contract ID"],
    ])("rejects an address that is %s", (_, value, message) => {
      render(<ContractInteractionBuilder />);
      type("Contract Address", value);

      expect(screen.getByRole("alert")).toHaveTextContent(message);
      const input = screen.getByRole("textbox", { name: "Contract Address" });
      expect(input).toHaveAttribute("aria-invalid", "true");
      expect(input).toHaveAccessibleDescription(message);
    });

    it("clears the error once the address is corrected", () => {
      render(<ContractInteractionBuilder />);
      type("Contract Address", "invalid");
      expect(screen.getByRole("alert")).toBeInTheDocument();

      type("Contract Address", ` ${VALID_ID} `);
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(
        screen.getByRole("textbox", { name: "Contract Address" }),
      ).toBeValid();
    });

    it("shows no error before the address is edited", () => {
      render(<ContractInteractionBuilder />);
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });

  describe("method", () => {
    const spec: ContractSpec = { ...MOCK_SPEC, contractId: VALID_ID };

    it("ignores a method that is not in the contract spec", () => {
      const onParamsReady = vi.fn();
      render(
        <ContractInteractionBuilder contractSpec={spec} onParamsReady={onParamsReady} />,
      );
      selectMethod("does_not_exist");

      expect(screen.getByRole("combobox", { name: "Method" })).toHaveValue("");
      expect(screen.queryByText("Arguments")).not.toBeInTheDocument();
      expect(screen.queryByText("Generated Call Preview")).not.toBeInTheDocument();
      expect(generateButton()).toBeDisabled();
      fireEvent.click(generateButton());
      expect(onParamsReady).not.toHaveBeenCalled();
    });

    it("blocks generation again when the method is deselected", () => {
      render(<ContractInteractionBuilder contractSpec={spec} onParamsReady={vi.fn()} />);
      selectMethod("name");
      expect(generateButton()).toBeEnabled();

      selectMethod("");
      expect(generateButton()).toBeDisabled();
    });

    it("drops the previous method's argument values when the method changes", () => {
      render(<ContractInteractionBuilder contractSpec={spec} onParamsReady={vi.fn()} />);
      selectMethod("balance");
      type("id", "GABC");
      expect(generateButton()).toBeEnabled();

      selectMethod("transfer");
      expect(generateButton()).toBeDisabled();
      selectMethod("balance");
      expect(screen.getByRole("textbox", { name: "id" })).toHaveValue("");
      expect(generateButton()).toBeDisabled();
    });
  });

  describe("parameters", () => {
    const specWithArg = (
      argType: ContractSpec["methods"][number]["args"][number]["type"],
    ): ContractSpec => ({
      contractId: VALID_ID,
      methods: [{ name: "call", args: [{ name: "value", type: argType }] }],
    });

    it("requires every argument, treating whitespace as empty", () => {
      const onParamsReady = vi.fn();
      render(
        <ContractInteractionBuilder
          contractSpec={{ ...MOCK_SPEC, contractId: VALID_ID }}
          onParamsReady={onParamsReady}
        />,
      );
      selectMethod("transfer");
      type("from", "GFROM");
      type("to", "GTO");
      expect(generateButton()).toBeDisabled();

      type("amount", "   ");
      expect(generateButton()).toBeDisabled();

      type("amount", "100");
      expect(generateButton()).toBeEnabled();
      fireEvent.click(generateButton());
      expect(onParamsReady).toHaveBeenCalledWith(
        expect.objectContaining({
          contractId: VALID_ID,
          method: "transfer",
          args: ["GFROM", "GTO", "100"],
        }),
      );
    });

    it.each([
      ["i128", "1.5", "Enter a whole number for i128 (no decimals, letters, or symbols)"],
      ["u128", "0x10", "Enter a whole number for u128 (no decimals, letters, or symbols)"],
      ["u128", "-1", `Value is out of range for u128 (0 to ${2n ** 128n - 1n})`],
      ["i128", String(2n ** 127n), `Value is out of range for i128 (${-(2n ** 127n)} to ${2n ** 127n - 1n})`],
      ["vec", "[1,", "Invalid JSON"],
      ["struct", '{"owner":""}', "value.owner is empty — provide a value or remove this element"],
      ["sequence", "[1,null]", "value[1] is empty — provide a value or remove this element"],
    ] as const)("rejects a %s argument of %s", (argType, value, message) => {
      render(<ContractInteractionBuilder contractSpec={specWithArg(argType)} />);
      selectMethod("call");
      type("value", value);

      expect(screen.getByRole("alert")).toHaveTextContent(message);
      expect(screen.getByRole("textbox", { name: "value" })).toHaveAttribute(
        "aria-invalid",
        "true",
      );
    });

    it.each([
      ["u128", "-1", String(2n ** 128n - 1n)],
      ["i128", "abc", String(-(2n ** 127n))],
      ["map", "{", '{"owner":"GABC"}'],
    ] as const)("clears the %s error once the value is corrected", (argType, bad, good) => {
      render(<ContractInteractionBuilder contractSpec={specWithArg(argType)} />);
      selectMethod("call");
      type("value", bad);
      expect(screen.getByRole("alert")).toBeInTheDocument();

      type("value", good);
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.getByRole("textbox", { name: "value" })).toBeValid();
    });
  });
});
