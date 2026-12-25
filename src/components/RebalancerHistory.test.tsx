import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  buildRebalanceRecord,
  createInitialExecution,
  formatUsd,
  type RebalanceRecord,
  type SwapStatus,
  type SwapSuggestion,
} from "@/lib/rebalancer";

import { RebalancerHistory } from "./RebalancerHistory";

// Helper to create a record easily
function createRecord(id: string, dateStr: string, totalFeeUsd: number) {
  const exec = createInitialExecution(1);
  exec.startedAt = dateStr;
  exec.swapStatuses = ["success"];
  exec.txHashes = ["hash1"];
  
  return buildRebalanceRecord(
    id,
    [
      {
        from: "XLM",
        to: "USDC",
        fromAmount: 10,
        toAmountExpected: 1,
        slippagePct: 0.1,
        feeStroops: 100,
        swapFeePct: 0.3,
        totalCostUsd: 0.05,
      }
    ],
    exec,
    { XLM: 60, USDC: 40 },
    { XLM: 50, USDC: 50 },
    totalFeeUsd
  );
}

const SWAP: SwapSuggestion = {
  from: "XLM",
  to: "USDC",
  fromAmount: 10,
  toAmountExpected: 1,
  slippagePct: 0.1,
  feeStroops: 100,
  swapFeePct: 0.3,
  totalCostUsd: 0.05,
};

/** Build a record with control over allocations and the per-swap outcomes. */
function createDetailedRecord({
  before = { XLM: 60, USDC: 40 },
  after = { XLM: 50, USDC: 50 },
  statuses = ["success"],
  txHashes = ["hash1"],
}: {
  before?: Record<string, number>;
  after?: Record<string, number>;
  statuses?: SwapStatus[];
  txHashes?: (string | null)[];
} = {}): RebalanceRecord {
  return buildRebalanceRecord(
    "detailed",
    statuses.map(() => SWAP),
    {
      ...createInitialExecution(statuses.length),
      startedAt: "2026-01-15T12:30:00Z",
      swapStatuses: statuses,
      txHashes,
    },
    before,
    after,
    1.23,
  );
}

/** The Before/After column, located from its visible label. */
function allocationColumn(label: "Before" | "After"): HTMLElement {
  return screen.getByText(label).parentElement as HTMLElement;
}

describe("RebalancerHistory", () => {
  it("renders empty state when there are no records", () => {
    render(<RebalancerHistory records={[]} />);
    expect(screen.getByText("No rebalance history yet")).toBeInTheDocument();
    expect(screen.getByText(/Run a rebalance/i)).toBeInTheDocument();
  });

  it("renders records in newest-first sort order", () => {
    const olderRecord = createRecord("r1", "2026-01-10T12:00:00Z", 1.0);
    const newerRecord = createRecord("r2", "2026-01-15T12:00:00Z", 2.0);

    render(<RebalancerHistory records={[olderRecord, newerRecord]} />);
    
    const rows = screen.getAllByRole("article");
    expect(rows).toHaveLength(2);

    const firstRowDate = new Date("2026-01-15T12:00:00Z").toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    });
    
    const secondRowDate = new Date("2026-01-10T12:00:00Z").toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    });

    expect(rows[0]).toHaveTextContent(firstRowDate);
    expect(rows[1]).toHaveTextContent(secondRowDate);
  });

  it("does not reorder the records array passed by the caller", () => {
    const records = [
      createRecord("r1", "2026-01-10T12:00:00Z", 1.0),
      createRecord("r2", "2026-01-15T12:00:00Z", 2.0),
    ];

    render(<RebalancerHistory records={records} />);

    expect(records.map((r) => r.id)).toEqual(["r1", "r2"]);
  });

  it("shows each allocation in the column it belongs to", () => {
    render(
      <RebalancerHistory
        records={[
          createDetailedRecord({
            before: { XLM: 70, USDC: 30 },
            after: { XLM: 45.25, USDC: 54.75 },
          }),
        ]}
      />,
    );

    expect(allocationColumn("Before")).toHaveTextContent(/^BeforeXLM70\.0%USDC30\.0%$/);
    // Largest allocation first, so USDC leads after the rebalance.
    expect(allocationColumn("After")).toHaveTextContent(/^AfterUSDC54\.8%XLM45\.3%$/);
  });

  it("shows only the three largest allocations and counts the rest", () => {
    render(
      <RebalancerHistory
        records={[
          createDetailedRecord({
            before: { AQUA: 5, XLM: 40, yBTC: 10, USDC: 30, EURC: 15 },
            after: { XLM: 40, USDC: 35, EURC: 25 },
          }),
        ]}
      />,
    );

    const before = allocationColumn("Before");
    expect(before).toHaveTextContent(/^BeforeXLM40\.0%USDC30\.0%EURC15\.0%\+2 more$/);
    expect(within(before).queryByText("AQUA")).not.toBeInTheDocument();
    expect(within(before).queryByText("yBTC")).not.toBeInTheDocument();
    // Exactly three assets: nothing is hidden, so no overflow label.
    expect(allocationColumn("After")).not.toHaveTextContent("more");
  });

  it("displays correct total fee", () => {
    const record = createRecord("r1", "2026-01-15T12:30:00Z", 1.23);
    render(<RebalancerHistory records={[record]} />);
    expect(screen.getByText(formatUsd(1.23))).toBeInTheDocument();
  });

  it("displays swap count", () => {
    const record = createRecord("r1", "2026-01-15T12:30:00Z", 1.23);
    render(<RebalancerHistory records={[record]} />);
    
    // We can query the number 1 next to Swaps
    // The component structure is: label "Swaps", value "1"
    const row = screen.getByRole("article");
    expect(row).toHaveTextContent("Swaps1");
  });

  it("marks a fully executed rebalance as completed", () => {
    render(
      <RebalancerHistory
        records={[
          createDetailedRecord({
            statuses: ["success", "skipped"],
            txHashes: ["hash1", null],
          }),
        ]}
      />,
    );

    const row = screen.getByRole("article", { name: /successful$/ });
    expect(within(row).getByText("Completed")).toBeInTheDocument();
    expect(row).toHaveTextContent("Swaps2");
    expect(row).toHaveTextContent("Tx1 confirmed");
  });

  it("marks a rebalance with a failed swap as partial", () => {
    render(
      <RebalancerHistory
        records={[
          createDetailedRecord({
            statuses: ["success", "failed"],
            txHashes: ["hash1", null],
          }),
        ]}
      />,
    );

    const row = screen.getByRole("article", { name: /failed$/ });
    expect(within(row).getByText("Partial")).toBeInTheDocument();
    expect(within(row).queryByText("Completed")).not.toBeInTheDocument();
  });

  it("omits the transaction metric when nothing was confirmed", () => {
    render(
      <RebalancerHistory
        records={[createDetailedRecord({ statuses: ["failed"], txHashes: [null] })]}
      />,
    );

    expect(screen.queryByText("Tx")).not.toBeInTheDocument();
    expect(screen.queryByText(/confirmed/)).not.toBeInTheDocument();
  });
});
