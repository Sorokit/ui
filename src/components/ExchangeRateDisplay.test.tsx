import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ExchangeRateDisplay,
  type ExchangeRateResponse,
} from "./ExchangeRateDisplay";

describe("ExchangeRateDisplay", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("displays the formatted exchange rate for a valid positive API response", async () => {
    const fetchRate = vi.fn(
      async (): Promise<ExchangeRateResponse> => ({ rate: 0.12345 }),
    );

    render(
      <ExchangeRateDisplay
        baseAsset="XLM"
        quoteAsset="USDC"
        fetchRate={fetchRate}
        precision={4}
      />,
    );

    expect(screen.getByTestId("exchange-rate-loading")).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId("exchange-rate-value")).toHaveTextContent(
        "1 XLM = 0.1235 USDC",
      );
    });
    expect(screen.queryByTestId("exchange-rate-fallback")).not.toBeInTheDocument();
    expect(screen.queryByTestId("exchange-rate-error")).not.toBeInTheDocument();
  });

  it("handles a zero rate API response with fallback display and zero notice", async () => {
    const fetchRate = vi.fn(
      async (): Promise<ExchangeRateResponse> => ({ rate: 0 }),
    );

    render(
      <ExchangeRateDisplay
        baseAsset="XLM"
        quoteAsset="USD"
        fetchRate={fetchRate}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("exchange-rate-fallback")).toHaveTextContent(
        "Rate unavailable",
      );
    });
    expect(screen.getByTestId("exchange-rate-zero-notice")).toHaveTextContent(
      "XLM/USD rate returned zero",
    );
    expect(screen.queryByTestId("exchange-rate-value")).not.toBeInTheDocument();
  });

  it("handles a null API response gracefully with fallback display", async () => {
    const fetchRate = vi.fn(async (): Promise<ExchangeRateResponse | null> => null);

    render(
      <ExchangeRateDisplay
        baseAsset="XLM"
        quoteAsset="EUR"
        fetchRate={fetchRate}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("exchange-rate-fallback")).toHaveTextContent(
        "Rate unavailable",
      );
    });
    expect(screen.queryByTestId("exchange-rate-value")).not.toBeInTheDocument();
    expect(screen.queryByTestId("exchange-rate-error")).not.toBeInTheDocument();
  });

  it("handles a response object with a null rate field", async () => {
    const fetchRate = vi.fn(
      async (): Promise<ExchangeRateResponse> => ({ rate: null }),
    );

    render(
      <ExchangeRateDisplay
        baseAsset="XLM"
        quoteAsset="USDC"
        fetchRate={fetchRate}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("exchange-rate-fallback")).toHaveTextContent(
        "Rate unavailable",
      );
    });
    expect(screen.queryByTestId("exchange-rate-value")).not.toBeInTheDocument();
  });

  it("shows a timeout error and fallback display when the API request exceeds timeoutMs", async () => {
    vi.useFakeTimers();

    const fetchRate = vi.fn(
      () => new Promise<ExchangeRateResponse>(() => {
        // Intentionally never resolves to simulate a stalled network request
      }),
    );

    render(
      <ExchangeRateDisplay
        baseAsset="XLM"
        quoteAsset="USDC"
        fetchRate={fetchRate}
        timeoutMs={1000}
      />,
    );

    expect(screen.getByTestId("exchange-rate-loading")).toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(1000);
      await Promise.resolve();
    });

    expect(screen.getByTestId("exchange-rate-error")).toHaveTextContent(
      /timed out/i,
    );
    expect(screen.getByTestId("exchange-rate-fallback")).toHaveTextContent(
      "Rate unavailable",
    );
    expect(screen.queryByTestId("exchange-rate-value")).not.toBeInTheDocument();
  });

  it("shows error alert and custom fallback display when the API rejects", async () => {
    const fetchRate = vi.fn(async () => {
      throw new Error("Upstream price feed unavailable");
    });

    render(
      <ExchangeRateDisplay
        baseAsset="XLM"
        quoteAsset="BTC"
        fetchRate={fetchRate}
        fallbackText="Live quote offline"
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId("exchange-rate-error")).toHaveTextContent(
        "Upstream price feed unavailable",
      );
    });
    expect(screen.getByTestId("exchange-rate-fallback")).toHaveTextContent(
      "Live quote offline",
    );
  });

  it("falls back safely for negative, NaN, and Infinity rates", async () => {
    for (const invalidRate of [-1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const fetchRate = vi.fn(
        async (): Promise<ExchangeRateResponse> => ({ rate: invalidRate }),
      );

      const { unmount } = render(
        <ExchangeRateDisplay
          baseAsset="XLM"
          quoteAsset="USD"
          fetchRate={fetchRate}
          fallbackText="Invalid quote"
        />,
      );

      await waitFor(() => {
        expect(screen.getByTestId("exchange-rate-fallback")).toHaveTextContent(
          "Invalid quote",
        );
      });
      expect(screen.queryByTestId("exchange-rate-value")).not.toBeInTheDocument();
      unmount();
    }
  });

  it("supports static rate prop for valid, zero, and null values", () => {
    const { rerender } = render(
      <ExchangeRateDisplay baseAsset="XLM" quoteAsset="USD" rate={0.25} precision={2} />,
    );
    expect(screen.getByTestId("exchange-rate-value")).toHaveTextContent(
      "1 XLM = 0.25 USD",
    );

    rerender(
      <ExchangeRateDisplay
        baseAsset="XLM"
        quoteAsset="USD"
        rate={0}
        fallbackText="No rate"
      />,
    );
    expect(screen.getByTestId("exchange-rate-fallback")).toHaveTextContent("No rate");
    expect(screen.getByTestId("exchange-rate-zero-notice")).toBeInTheDocument();

    rerender(
      <ExchangeRateDisplay
        baseAsset="XLM"
        quoteAsset="USD"
        rate={null}
        fallbackText="No rate"
      />,
    );
    expect(screen.getByTestId("exchange-rate-fallback")).toHaveTextContent("No rate");
  });
});
