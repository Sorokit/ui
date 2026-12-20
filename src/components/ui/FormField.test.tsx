import { fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Form, FormField } from "./FormField";

function submit() {
  fireEvent.click(screen.getByRole("button", { name: "Submit" }));
}

describe("FormField form-state sync on mount (#1286)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("shows the form state value when it differs from defaultValue", () => {
    render(
      <Form initialValues={{ amount: "42" }}>
        <FormField name="amount" label="Amount" defaultValue="10" />
      </Form>,
    );
    expect(screen.getByLabelText("Amount")).toHaveValue("42");
  });

  it("submits the value the field displays when form state differs from defaultValue", () => {
    const onSubmit = vi.fn();
    render(
      <Form initialValues={{ amount: "42" }} onSubmit={onSubmit}>
        <FormField name="amount" label="Amount" defaultValue="10" />
        <button type="submit">Submit</button>
      </Form>,
    );
    submit();
    expect(onSubmit).toHaveBeenCalledWith({ amount: "42" });
  });

  it("seeds form state from defaultValue when the form has no value for the field", () => {
    const onSubmit = vi.fn();
    render(
      <Form onSubmit={onSubmit}>
        <FormField name="memo" label="Memo" defaultValue="hello" />
        <button type="submit">Submit</button>
      </Form>,
    );
    expect(screen.getByLabelText("Memo")).toHaveValue("hello");
    submit();
    expect(onSubmit).toHaveBeenCalledWith({ memo: "hello" });
  });

  it("keeps visual value and submitted value in sync after typing", () => {
    const onSubmit = vi.fn();
    const onChange = vi.fn();
    render(
      <Form initialValues={{ amount: "42" }} onSubmit={onSubmit}>
        <FormField name="amount" label="Amount" defaultValue="10" onChange={onChange} />
        <button type="submit">Submit</button>
      </Form>,
    );
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "77" } });
    expect(screen.getByLabelText("Amount")).toHaveValue("77");
    expect(onChange).toHaveBeenCalledWith("77");
    submit();
    expect(onSubmit).toHaveBeenCalledWith({ amount: "77" });
  });

  it("syncs several fields independently", () => {
    const onSubmit = vi.fn();
    render(
      <Form initialValues={{ a: "from-form" }} onSubmit={onSubmit}>
        <FormField name="a" label="A" defaultValue="default-a" />
        <FormField name="b" label="B" defaultValue="default-b" />
        <button type="submit">Submit</button>
      </Form>,
    );
    expect(screen.getByLabelText("A")).toHaveValue("from-form");
    expect(screen.getByLabelText("B")).toHaveValue("default-b");
    submit();
    expect(onSubmit).toHaveBeenCalledWith({ a: "from-form", b: "default-b" });
  });

  it("renders without React warnings (no controlled/uncontrolled or hydration errors)", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    render(
      <Form initialValues={{ amount: "42" }}>
        <FormField name="amount" label="Amount" defaultValue="10" />
        <FormField name="other" label="Other" />
      </Form>,
    );
    fireEvent.change(screen.getByLabelText("Other"), { target: { value: "x" } });
    expect(errorSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("server-renders the same value the client shows on first render", () => {
    const html = renderToString(
      <Form initialValues={{ amount: "42" }}>
        <FormField name="amount" label="Amount" defaultValue="10" />
      </Form>,
    );
    expect(html).toContain('value="42"');
    expect(html).not.toContain('value="10"');
  });

  it("works as a standalone input outside a Form", () => {
    render(<FormField name="solo" label="Solo" defaultValue="start" />);
    const input = screen.getByLabelText("Solo");
    expect(input).toHaveValue("start");
    fireEvent.change(input, { target: { value: "next" } });
    expect(input).toHaveValue("next");
  });
});
