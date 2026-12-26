import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useSorokit } from "@/context/useSorokit";

import { TransactionPanel } from "./TransactionPanel";

vi.mock("@/context/useSorokit", () => ({
  useSorokit: vi.fn(),
}));

const DESTINATION = "GCEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5CHCGSNFHEYVXM3XOJMDS674JZ";
const OTHER_ADDRESS = "GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ";
const FIRST_ACCOUNT = "GBRPYHIL2CI3WHGSUJGY6O7SROQOMJG7QBCACN4QPKUOQNXJDGONXHPA";

const submit = vi.fn();
const client = {
  transaction: {
    submit,
    estimateFee: vi.fn(),
  },
};

function connectAs(address: string) {
  vi.mocked(useSorokit).mockReturnValue({
    address,
    client,
    isConnected: true,
    balances: [{ asset: "XLM", balance: "100" }],
  } as unknown as ReturnType<typeof useSorokit>);
}

function fillPayment(destination: string) {
  fireEvent.change(screen.getByLabelText("Destination Address"), {
    target: { value: destination },
  });
  fireEvent.change(screen.getByLabelText("Amount (XLM)"), {
    target: { value: "10" },
  });
}

async function openReview() {
  fireEvent.click(screen.getByTestId("submit-transaction"));
  return screen.findByRole("dialog", { name: /confirm transaction/i });
}

describe("TransactionPanel review details", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    submit.mockResolvedValue({ data: { hash: "h1", ledger: 1 }, error: null });
    client.transaction.estimateFee.mockResolvedValue({
      data: { baseFee: "100", recommended: "100" },
      error: null,
    });
    connectAs(FIRST_ACCOUNT);
  });

  it("uses the newly connected account as the sender after an account switch (#1252)", async () => {
    const { rerender } = render(<TransactionPanel />);
    fillPayment(DESTINATION);

    connectAs(OTHER_ADDRESS);
    rerender(<TransactionPanel />);

    const dialog = await openReview();
    expect(dialog).toHaveTextContent("GA7QYNF7...UJVSGZ");
    expect(dialog).not.toHaveTextContent("GBRPYHIL...ONXHPA");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /confirm & sign/i }));
    });
    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({ source: OTHER_ADDRESS }),
    );
  });

  it("shows the current recipient in the review after the destination is corrected (#1254)", async () => {
    render(<TransactionPanel />);
    fillPayment(DESTINATION);

    expect(await openReview()).toHaveTextContent(
      "Send 10 XLM to GCEZWKCA...S674JZ",
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    fillPayment(OTHER_ADDRESS);

    const dialog = await openReview();
    expect(dialog).toHaveTextContent("Send 10 XLM to GA7QYNF7...UJVSGZ");
    expect(dialog).not.toHaveTextContent("GCEZWKCA...S674JZ");
    expect(submit).not.toHaveBeenCalled();
  });
});
