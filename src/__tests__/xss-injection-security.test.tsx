import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithProvider } from "@/__tests__/utils";
import { AddressDisplay } from "@/components/AddressDisplay";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import {
  SeedPhraseInput,
  validateSeedWords,
} from "@/components/SeedPhraseInput";
import { TransactionHistory, TxRow } from "@/components/TransactionHistory";
import { TransactionPanel } from "@/components/TransactionPanel";
import { Input } from "@/components/ui/Input";
import { useSorokit } from "@/context/useSorokit";
import type { Transaction } from "@/lib/client";
import { createMockClient } from "@/lib/mock-client";
import {
  matchesTransactionSearch,
  searchTransactions,
} from "@/lib/transaction-search";
import {
  friendlyError,
  validateStellarAddress,
  xlmToStroops,
} from "@/lib/utils";
import {
  validateAddress,
  validateEmail,
  validateNumericRange,
} from "@/lib/validation";

const VALID_DESTINATION =
  "GCEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5CHCGSNFHEYVXM3XOJMDS674JZ";

/** XSS payloads attempting script execution or DOM/attribute breakout. */
const XSS_PAYLOADS = [
  '<script>alert("xss")</script>',
  "<script>window.__xssExecuted = true</script>",
  "<img src=x onerror=alert(1)>",
  "<svg/onload=alert('xss')>",
  '<iframe src="javascript:alert(1)"></iframe>',
  '"><script>alert(1)</script>',
  "'><img src=x onerror=alert(1)>",
] as const;

/** Template, expression, SQL/NoSQL, and prototype-pollution injection payloads. */
const INJECTION_PAYLOADS = [
  "{{.constructor}}",
  "{{constructor.constructor('return this')()}}",
  "${alert(1)}",
  "<%= 7 * 7 %>",
  "#{7 * 7}",
  "' OR '1'='1'; DROP TABLE transactions;--",
  '{"$ne": null}',
  "javascript:alert(1)",
  "data:text/html,<script>alert(1)</script>",
  "__proto__",
  "constructor",
  "prototype",
] as const;

/** Compact payloads that fit within Stellar's 28-byte UTF-8 MEMO_TEXT limit. */
const MEMO_SAFE_LENGTH_PAYLOADS = [
  "<script>alert(1)</script>",
  "<img src=x onerror=alert(1)>",
  "<svg/onload=alert(1)>",
  "{{.constructor}}",
  "${alert(1)}",
  "' OR '1'='1'--",
] as const;

function assertNoExecutableDomInjection(root: HTMLElement): void {
  expect(root.querySelectorAll("script")).toHaveLength(0);
  expect(root.querySelectorAll("iframe")).toHaveLength(0);
  expect(root.querySelectorAll("img[onerror]")).toHaveLength(0);
  expect(root.querySelectorAll("svg[onload]")).toHaveLength(0);
  expect(root.querySelectorAll("[onclick*='alert']")).toHaveLength(0);
  expect(
    (window as Window & { __xssExecuted?: boolean }).__xssExecuted,
  ).toBeUndefined();
}

function ConnectedTransactionPanel({ previewMode = true }: { previewMode?: boolean }) {
  const { connectWallet, isConnected } = useSorokit();

  return isConnected ? (
    <TransactionPanel previewMode={previewMode} />
  ) : (
    <button type="button" onClick={() => void connectWallet()}>
      Connect security test wallet
    </button>
  );
}

function ConnectedTransactionHistory() {
  const { connectWallet, isConnected } = useSorokit();

  return isConnected ? (
    <TransactionHistory />
  ) : (
    <button type="button" onClick={() => void connectWallet()}>
      Connect history test wallet
    </button>
  );
}

describe("Security: XSS and injection prevention (#1267)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    delete (window as Window & { __xssExecuted?: boolean }).__xssExecuted;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("Input component escaping and payload neutralization", () => {
    it.each(XSS_PAYLOADS)(
      "escapes XSS payload in label, error, hint, and single-line input value: %s",
      (payload) => {
        const handleChange = vi.fn();
        const { container } = render(
          <Input
            label={payload}
            error={payload}
            hint={payload}
            value={payload}
            onChange={handleChange}
          />,
        );

        assertNoExecutableDomInjection(container);

        const input = container.querySelector("input");
        expect(input).not.toBeNull();
        expect(input?.value).toBe(payload);

        const label = container.querySelector("label");
        expect(label?.textContent).toBe(payload);
        // Verify HTML angle brackets are entity-escaped in serialized markup.
        expect(label?.innerHTML).toContain("&lt;");
        expect(label?.innerHTML).not.toContain("<script");
        expect(label?.innerHTML).not.toContain("<img");
        expect(label?.innerHTML).not.toContain("<svg");
        expect(label?.innerHTML).not.toContain("<iframe");
      },
    );

    it.each(INJECTION_PAYLOADS)(
      "renders template/injection payload literally without evaluation in Input: %s",
      (payload) => {
        const { container } = render(
          <Input
            multiline
            label={payload}
            error={payload}
            value={payload}
            onChange={() => {}}
          />,
        );

        assertNoExecutableDomInjection(container);
        const textarea = container.querySelector("textarea");
        expect(textarea?.value).toBe(payload);
        expect(container.querySelector("label")?.textContent).toBe(payload);
        expect(container.textContent).not.toContain("49");
        expect(container.textContent).not.toContain("[object Window]");
      },
    );
  });

  describe("AddressDisplay escaping", () => {
    it.each([...XSS_PAYLOADS, "{{.constructor}}", "${alert(1)}"])(
      "renders malicious address, label, and federationName as escaped text: %s",
      (payload) => {
        const { container } = render(
          <AddressDisplay
            address={payload}
            showFull
            label={payload}
            federationName={payload}
          />,
        );

        assertNoExecutableDomInjection(container);

        const addressEl = container.querySelector("[data-address]");
        expect(addressEl?.textContent).toBe(payload);
        expect(screen.getByTestId("federation-tag").textContent).toBe(payload);

        if (payload.includes("<")) {
          expect(addressEl?.innerHTML).toContain("&lt;");
          expect(screen.getByTestId("federation-tag").innerHTML).toContain(
            "&lt;",
          );
        }
      },
    );
  });

  describe("TransactionPanel user inputs and preview modal", () => {
    it.each([...XSS_PAYLOADS, "{{.constructor}}", "' OR '1'='1", "javascript:alert(1)"])(
      "rejects malicious destination address payload and keeps submit disabled: %s",
      async (payload) => {
        const user = userEvent.setup();
        const { container } = renderWithProvider(
          <ConnectedTransactionPanel previewMode={true} />,
        );
        await user.click(
          screen.getByRole("button", { name: "Connect security test wallet" }),
        );

        const destInput = await screen.findByLabelText("Destination Address");
        fireEvent.change(destInput, { target: { value: payload } });

        expect(
          screen.getByText("Stellar address must start with 'G'"),
        ).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Send XLM" })).toBeDisabled();
        assertNoExecutableDomInjection(container);
      },
    );

    it.each(MEMO_SAFE_LENGTH_PAYLOADS)(
      "escapes malicious memo payload inside confirmation modal preview: %s",
      async (payload) => {
        const user = userEvent.setup();
        renderWithProvider(<ConnectedTransactionPanel previewMode={true} />);
        await user.click(
          screen.getByRole("button", { name: "Connect security test wallet" }),
        );

        const destInput = await screen.findByLabelText("Destination Address");
        const amountInput = screen.getByLabelText("Amount (XLM)");
        const memoInput = screen.getByLabelText("Memo (optional)");

        fireEvent.change(destInput, { target: { value: VALID_DESTINATION } });
        fireEvent.change(amountInput, { target: { value: "5" } });
        fireEvent.change(memoInput, { target: { value: payload } });

        await user.click(screen.getByRole("button", { name: "Send XLM" }));

        const dialog = await screen.findByRole("dialog");
        expect(dialog).toHaveTextContent(payload);
        assertNoExecutableDomInjection(document.body);

        if (payload.includes("<")) {
          expect(dialog.innerHTML).toContain("&lt;");
          expect(dialog.innerHTML).not.toContain("<script");
          expect(dialog.innerHTML).not.toContain("<img");
          expect(dialog.innerHTML).not.toContain("<svg/onload");
        }
      },
    );

    it.each(["<script>alert('tpl')</script>", "{{.constructor}}", "<img src=x onerror=alert(1)>"])(
      "safely escapes malicious transaction template names in dropdown: %s",
      async (payload) => {
        const user = userEvent.setup();
        const { container } = renderWithProvider(
          <ConnectedTransactionPanel previewMode={true} />,
        );
        await user.click(
          screen.getByRole("button", { name: "Connect security test wallet" }),
        );

        const destInput = await screen.findByLabelText("Destination Address");
        const amountInput = screen.getByLabelText("Amount (XLM)");
        fireEvent.change(destInput, { target: { value: VALID_DESTINATION } });
        fireEvent.change(amountInput, { target: { value: "5" } });

        await user.click(screen.getByTestId("save-template-button"));
        const nameInput = screen.getByLabelText("Template Name");
        fireEvent.change(nameInput, { target: { value: payload } });
        await user.click(screen.getByTestId("confirm-save-template-button"));

        const dropdown = screen.getByTestId("templates-dropdown");
        expect(dropdown).toHaveTextContent(payload);
        assertNoExecutableDomInjection(container);
      },
    );
  });

  describe("TransactionHistory and TxRow escaping", () => {
    it.each([
      "<script>alert(1)</script>",
      "<img src=x>",
      "{{.constructor}}",
      "${alert(1)}",
    ])("escapes malicious memo content in TxRow without executing HTML: %s", (payload) => {
      const tx: Transaction = {
        hash: "a".repeat(64),
        ledger: 50001,
        createdAt: "2026-07-26T10:00:00Z",
        successful: true,
        operationCount: 1,
        feePaid: "100",
        memo: payload,
      };

      const { container } = render(<TxRow tx={tx} networkName="testnet" />);
      assertNoExecutableDomInjection(container);

      const memoEl = Array.from(container.querySelectorAll("[title]")).find(
        (el) => el.getAttribute("title") === payload,
      );
      expect(memoEl).toBeDefined();
      expect(memoEl?.getAttribute("title")).toBe(payload);

      if (payload.includes("<")) {
        expect(container.innerHTML).toContain("&lt;");
      }
    });

    it("never produces a javascript: href even if a transaction hash contains a protocol payload", () => {
      const tx: Transaction = {
        hash: "javascript:alert(1)",
        ledger: 50002,
        createdAt: "2026-07-26T10:00:00Z",
        successful: true,
        operationCount: 1,
        feePaid: "100",
      };

      const { container } = render(<TxRow tx={tx} networkName="testnet" />);
      const link = container.querySelector("a");
      expect(link).not.toBeNull();
      expect(link?.getAttribute("href")).toMatch(
        /^https:\/\/stellar\.expert\/explorer\/testnet\/tx\//,
      );
      expect(link?.getAttribute("href")).not.toMatch(/^javascript:/i);
    });

    it.each([
      "<script>alert(1)</script>",
      "{{.constructor}}",
      "' OR '1'='1'; DROP TABLE transactions;--",
      "([a-z]+)+$",
      "[unclosed",
    ])(
      "handles malicious search input in TransactionHistory without crashing or injecting DOM: %s",
      async (query) => {
        const user = userEvent.setup();
        const client = createMockClient();
        const { container } = renderWithProvider(
          <ConnectedTransactionHistory />,
          { client },
        );

        await user.click(
          screen.getByRole("button", { name: "Connect history test wallet" }),
        );
        await waitFor(() => {
          expect(screen.getAllByRole("article").length).toBeGreaterThan(0);
        });

        const searchInput = screen.getByLabelText(
          "Search transactions by memo, recipient, amount, hash or status",
        );
        fireEvent.change(searchInput, { target: { value: query } });

        await waitFor(() => {
          expect(screen.getByTestId("search-result-count")).toBeInTheDocument();
        });
        assertNoExecutableDomInjection(container);
      },
    );
  });

  describe("ErrorBoundary message escaping", () => {
    it.each([
      '<script>alert("xss")</script>',
      "<img src=x onerror=alert(1)>",
      "{{.constructor}}",
      "{{constructor.constructor('return this')()}}",
    ])(
      "escapes malicious error messages rendered in ErrorBoundary fallback: %s",
      (payload) => {
        vi.spyOn(console, "error").mockImplementation(() => {});

        function ThrowingChild(): never {
          throw new Error(payload);
        }

        const { container } = render(
          <ErrorBoundary>
            <ThrowingChild />
          </ErrorBoundary>,
        );

        expect(screen.getByText("Something went wrong")).toBeInTheDocument();
        expect(screen.getByText(payload)).toBeInTheDocument();
        assertNoExecutableDomInjection(container);

        if (payload.includes("<")) {
          expect(container.innerHTML).toContain("&lt;");
        }
      },
    );
  });

  describe("SeedPhraseInput injection handling", () => {
    it.each(["<script>alert(1)</script>", "{{.constructor}}", "javascript:alert(1)"])(
      "rejects and escapes malicious seed word payloads: %s",
      (payload) => {
        const words = [payload, ...Array<string>(11).fill("abandon")];
        const validationError = validateSeedWords(words, 12);
        expect(validationError).toContain("is not in the BIP-39 word list");

        const { container } = render(<SeedPhraseInput wordCount={12} />);
        fireEvent.change(screen.getByLabelText("Seed word 1"), {
          target: { value: payload },
        });
        for (let i = 2; i <= 12; i++) {
          fireEvent.change(screen.getByLabelText(`Seed word ${i}`), {
            target: { value: "abandon" },
          });
        }
        fireEvent.click(
          screen.getByRole("button", { name: "Verify Seed Phrase" }),
        );

        const alert = screen.getByTestId("seed-phrase-error");
        expect(alert.textContent).toContain("is not in the BIP-39 word list");
        assertNoExecutableDomInjection(container);

        if (payload.includes("<")) {
          expect(alert.innerHTML).toContain("&lt;");
        }
      },
    );
  });

  describe("Validation and utility injection guards", () => {
    it.each([...XSS_PAYLOADS, ...INJECTION_PAYLOADS])(
      "rejects malicious input in Stellar address validators: %s",
      (payload) => {
        expect(validateStellarAddress(payload)).toBe(false);
        expect(validateAddress(payload).valid).toBe(false);
      },
    );

    it.each([
      "<script>alert(1)</script>@example.com",
      "user@example.com<script>",
      "' OR '1'='1@example.com",
      "{{constructor.constructor('return this')()}}@example.com",
      "user@{{.constructor}}.com",
      "javascript:alert(1)@example.com",
    ])("rejects malicious input in validateEmail: %s", (payload) => {
      expect(validateEmail(payload).valid).toBe(false);
    });

    it.each([...XSS_PAYLOADS, ...INJECTION_PAYLOADS])(
      "rejects malicious input in numeric/amount parsers: %s",
      (payload) => {
        expect(validateNumericRange(payload, 0, 1000).valid).toBe(false);
        expect(xlmToStroops(payload)).toBeNull();
      },
    );

    it.each([...XSS_PAYLOADS, ...INJECTION_PAYLOADS])(
      "never reflects raw malicious payloads from friendlyError: %s",
      (payload) => {
        const result = friendlyError(payload);
        expect(result).not.toContain("<script");
        expect(result).not.toContain("<img");
        expect(result).not.toContain("{{");
        expect(result).not.toContain("DROP TABLE");
      },
    );

    it("handles prototype-pollution keys and injection queries safely in transaction search", () => {
      const txs: Transaction[] = [
        {
          hash: "b".repeat(64),
          ledger: 9000,
          createdAt: "2026-07-26T10:00:00Z",
          successful: true,
          operationCount: 1,
          feePaid: "100",
          memo: "Normal payment",
        },
      ];

      for (const payload of [...XSS_PAYLOADS, ...INJECTION_PAYLOADS]) {
        expect(() =>
          matchesTransactionSearch(txs[0], { query: payload }),
        ).not.toThrow();
        expect(searchTransactions(txs, { query: payload })).toEqual([]);
      }

      // Ensure Object.prototype was never polluted by prototype-key queries.
      expect(
        (Object.prototype as Record<string, unknown>).polluted,
      ).toBeUndefined();
    });
  });
});
