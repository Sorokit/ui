import { act, fireEvent, screen } from "@testing-library/react";
import { useEffect, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithProvider } from "@/__tests__/utils";
import { createMockClient } from "@/lib/mock-client";

import { FEE_FRESH_MS, useFeeData } from "./useFeeData";

interface FeeState {
  fee: { baseFee: string; recommended: string } | null;
  loading: boolean;
  error: string | null;
}

function FeeProbe({
  refreshInterval = 0,
  isVisible = true,
  onState,
}: {
  refreshInterval?: number;
  isVisible?: boolean;
  onState?: (state: FeeState) => void;
}) {
  const { fee, loading, error } = useFeeData(refreshInterval, isVisible);

  useEffect(() => {
    onState?.({ fee, loading, error });
  }, [fee, loading, error, onState]);

  return (
    <div data-testid="fee">
      {fee ? `${fee.baseFee}/${fee.recommended}` : loading ? "loading" : "none"}
    </div>
  );
}

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
}

describe("useFeeData (#955 visibility pause)", () => {
  beforeEach(() => {
    setVisibility("visible");
  });

  it("loads fee data on mount", async () => {
    vi.useFakeTimers();
    const client = createMockClient();
    const estimateFee = vi.spyOn(client.transaction, "estimateFee");

    renderWithProvider(<FeeProbe />, { client });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(estimateFee).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("fee")).toHaveTextContent("100/1000");
  });

  it("polls on the requested interval while visible", async () => {
    vi.useFakeTimers();
    const client = createMockClient();
    const estimateFee = vi.spyOn(client.transaction, "estimateFee");

    renderWithProvider(<FeeProbe refreshInterval={5000} />, { client });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(estimateFee).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(estimateFee).toHaveBeenCalledTimes(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(estimateFee).toHaveBeenCalledTimes(3);
  });

  it("pauses polling while the tab is hidden and refreshes on return", async () => {
    vi.useFakeTimers();
    const client = createMockClient();
    const estimateFee = vi.spyOn(client.transaction, "estimateFee");

    renderWithProvider(<FeeProbe refreshInterval={5000} />, { client });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(estimateFee).toHaveBeenCalledTimes(1);

    // Background the tab: the polling interval should be torn down.
    act(() => {
      setVisibility("hidden");
      document.dispatchEvent(new Event("visibilitychange"));
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(estimateFee).toHaveBeenCalledTimes(1);

    // Foregrounding refreshes immediately and re-arms the interval.
    act(() => {
      setVisibility("visible");
      document.dispatchEvent(new Event("visibilitychange"));
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(estimateFee).toHaveBeenCalledTimes(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(estimateFee).toHaveBeenCalledTimes(3);
  });

  it("does not poll while the caller reports the component invisible", async () => {
    vi.useFakeTimers();
    const client = createMockClient();
    const estimateFee = vi.spyOn(client.transaction, "estimateFee");

    renderWithProvider(
      <FeeProbe refreshInterval={5000} isVisible={false} />,
      { client },
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });

    expect(estimateFee).not.toHaveBeenCalled();
  });

  it("picks up polling again when the component becomes visible", async () => {
    vi.useFakeTimers();
    const client = createMockClient();
    const estimateFee = vi.spyOn(client.transaction, "estimateFee");

    function ToggleProbe() {
      const [visible, setVisible] = useState(false);
      return (
        <>
          <button onClick={() => setVisible(true)}>show</button>
          <FeeProbe refreshInterval={5000} isVisible={visible} />
        </>
      );
    }

    renderWithProvider(<ToggleProbe />, { client });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(estimateFee).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "show" }));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(estimateFee).toHaveBeenCalledTimes(1);
  });
});

describe("useFeeData memoization (#1307)", () => {
  type Result = ReturnType<typeof useFeeData>;

  beforeEach(() => {
    setVisibility("visible");
    vi.useFakeTimers();
  });

  const flush = (ms = 0) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });

  function feeClient() {
    const client = createMockClient();
    const estimateFee = vi.spyOn(client.transaction, "estimateFee");
    const setFee = (baseFee: string, recommended: string) =>
      estimateFee.mockResolvedValue({ data: { baseFee, recommended }, error: null });
    setFee("100", "1000");
    return { client, estimateFee, setFee };
  }

  it("returns the same object when the consumer re-renders with unchanged data", async () => {
    const { client } = feeClient();
    const results: Result[] = [];
    function Probe() {
      const [count, setCount] = useState(0);
      const result = useFeeData();
      useEffect(() => {
        results.push(result);
      });
      return <button onClick={() => setCount(count + 1)}>rerender</button>;
    }
    renderWithProvider(<Probe />, { client });
    await flush();

    const before = results.at(-1);
    const commits = results.length;
    fireEvent.click(screen.getByRole("button", { name: "rerender" }));
    expect(results.length).toBeGreaterThan(commits);
    expect(results.at(-1)).toBe(before);
  });

  it("does not loop when an effect depends on the whole result and sets state", async () => {
    const { client, estimateFee } = feeClient();
    let renders = 0;
    function Probe() {
      const result = useFeeData();
      const [, setSeen] = useState<object | null>(null);
      useEffect(() => {
        renders++;
        // A new object each run: only a stable `result` stops the cycle.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setSeen({ result });
      }, [result]);
      return null;
    }
    renderWithProvider(<Probe />, { client });
    await flush();

    expect(renders).toBeLessThan(10);
    expect(estimateFee).toHaveBeenCalledTimes(1);
  });

  it("keeps the fee reference across polls until a price changes", async () => {
    const { client, estimateFee, setFee } = feeClient();
    const onFee = vi.fn();
    function Probe() {
      const { fee } = useFeeData(5000);
      useEffect(() => {
        if (fee) onFee(fee);
      }, [fee]);
      return null;
    }
    renderWithProvider(<Probe />, { client });
    await flush();
    await flush(10_000);
    expect(estimateFee).toHaveBeenCalledTimes(3);
    expect(onFee).toHaveBeenCalledTimes(1);

    setFee("200", "1000");
    await flush(5000);
    expect(onFee).toHaveBeenCalledTimes(2);
    expect(onFee).toHaveBeenLastCalledWith({ baseFee: "200", recommended: "1000" });
  });

  it("reuses a fresh estimate for a late-mounting consumer, then refetches once stale", async () => {
    const { client, estimateFee } = feeClient();
    function Probe() {
      const [extra, setExtra] = useState(0);
      const { load } = useFeeData();
      return (
        <>
          <button onClick={() => setExtra(extra + 1)}>mount another</button>
          <button onClick={() => void load()}>refresh</button>
          {Array.from({ length: extra }, (_, i) => (
            <FeeProbe key={i} />
          ))}
        </>
      );
    }
    renderWithProvider(<Probe />, { client });
    await flush();

    fireEvent.click(screen.getByRole("button", { name: "mount another" }));
    await flush();
    expect(screen.getByTestId("fee")).toHaveTextContent("100/1000");
    expect(estimateFee).toHaveBeenCalledTimes(1);

    // A manual refresh always goes to the network.
    fireEvent.click(screen.getByRole("button", { name: "refresh" }));
    await flush();
    expect(estimateFee).toHaveBeenCalledTimes(2);

    await flush(FEE_FRESH_MS);
    fireEvent.click(screen.getByRole("button", { name: "mount another" }));
    await flush();
    expect(estimateFee).toHaveBeenCalledTimes(3);
  });
});
