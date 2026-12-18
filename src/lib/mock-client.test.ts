import { describe, expect, it, vi } from "vitest";

describe("mock-client", () => {
  it("verifies MOCK_ADDRESS is a valid Stellar address format", async () => {
    // Dynamically import to ensure fresh or standard load
    const { createMockClient } = await import("./mock-client");
    const client = createMockClient();
    const addressRes = await client.wallet.connect();
    const address = addressRes.data?.address;

    expect(address).toBeDefined();
    expect(address).toMatch(/^G[A-Z2-7]{55}$/);
  });

  it("verifies switchNetwork returns an error for invalid networks", async () => {
    const { createMockClient } = await import("./mock-client");
    const client = createMockClient();

    const res = await client.network.switchNetwork(
      "invalid" as unknown as Parameters<typeof client.network.switchNetwork>[0],
    );
    expect(res.data).toBeNull();
    expect(res.error).toBe("Invalid network: invalid");
  });

  it("verifies two separate imports produce identical MOCK_HISTORY transaction hashes (determinism)", async () => {
    // First import and fetch history
    const mod1 = await import("./mock-client");
    const client1 = mod1.createMockClient();
    const res1 = await client1.transaction.getHistory("address", 1, 10);
    const hashes1 = res1.data?.map(tx => tx.hash);

    // Reset modules and re-import
    vi.resetModules();

    const mod2 = await import("./mock-client");
    const client2 = mod2.createMockClient();
    const res2 = await client2.transaction.getHistory("address", 1, 10);
    const hashes2 = res2.data?.map(tx => tx.hash);

    expect(hashes1).toEqual(hashes2);
  });

  it("verifies getHistory respects the limit parameter", async () => {
    const { createMockClient } = await import("./mock-client");
    const client = createMockClient();

    const limit = 3;
    const res = await client.transaction.getHistory("address", 1, limit);

    expect(res.data).toBeDefined();
    expect(res.data?.length).toBe(limit);
    expect(res.total).toBe(25);
  });

  it("verifies getHistory correctly paginates across multiple pages with page and limit", async () => {
    const { createMockClient } = await import("./mock-client");
    const client = createMockClient();

    const pageSize = 10;
    const page1 = await client.transaction.getHistory("address", 1, pageSize);
    const page2 = await client.transaction.getHistory("address", 2, pageSize);
    const page3 = await client.transaction.getHistory("address", 3, pageSize);
    const page4 = await client.transaction.getHistory("address", 4, pageSize);

    expect(page1.data).toHaveLength(10);
    expect(page2.data).toHaveLength(10);
    expect(page3.data).toHaveLength(5);
    expect(page4.data).toHaveLength(0);

    expect(page1.total).toBe(25);
    expect(page2.total).toBe(25);
    expect(page3.total).toBe(25);

    // Verify page slices do not overlap
    const page1Hashes = page1.data?.map((tx) => tx.hash);
    const page2Hashes = page2.data?.map((tx) => tx.hash);
    const page3Hashes = page3.data?.map((tx) => tx.hash);

    expect(page1Hashes?.some((h) => page2Hashes?.includes(h))).toBe(false);
    expect(page2Hashes?.some((h) => page3Hashes?.includes(h))).toBe(false);
  });

  it("verifies getHistory defaults to page 1 and all items when page/limit not provided", async () => {
    const { createMockClient, MOCK_HISTORY } = await import("./mock-client");
    const client = createMockClient();

    const res = await client.transaction.getHistory("address");
    expect(res.data).toHaveLength(MOCK_HISTORY.length);
    expect(res.total).toBe(MOCK_HISTORY.length);
  });

  it("verifies getHistory paginates correctly across multiple pages", async () => {
    const { createMockClient, MOCK_HISTORY } = await import("./mock-client");
    const client = createMockClient();

    const limit = 2;
    const page1 = await client.transaction.getHistory("address", 1, limit);
    const page2 = await client.transaction.getHistory("address", 2, limit);

    expect(page1.data?.length).toBe(limit);
    expect(page2.data?.length).toBe(limit);
    expect(page1.data?.map((tx) => tx.hash)).not.toEqual(
      page2.data?.map((tx) => tx.hash),
    );
    expect(page1.data?.[0].hash).toBe(MOCK_HISTORY[0].hash);
    expect(page2.data?.[0].hash).toBe(MOCK_HISTORY[limit].hash);
    expect(page1.total).toBe(MOCK_HISTORY.length);
  });

  // Issue #573 — the Soroban screen must be functional against the mock
  // client: invokeContract/simulateContract return real result data (never
  // "Not implemented") and getEvents returns actual events.
  it("verifySoroban invokeContract resolves with result data, not 'Not implemented'", async () => {
    const { createMockClient, MOCK_ADDRESS: mockAddress } = await import("./mock-client");
    const client = createMockClient();

    const res = await client.soroban.invokeContract({
      contractId: "C123",
      method: "transfer",
      args: [],
      sourceAccount: mockAddress,
    });

    expect(res.error).toBeNull();
    expect(res.status).toBe("success");
    expect(res.data).not.toBeNull();
    expect(res.data).not.toBe("Not implemented");
    expect(res.data).toHaveProperty("success", true);
    expect(res.data).toHaveProperty("txHash");
  });

  it.each([
    { type: "string", args: ["hello"] },
    { type: "number", args: [42] },
    {
      type: "address",
      args: [{ address: "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWNA" }],
    },
    { type: "array", args: [[1, 2, 3]] },
  ])("returns the expected invokeContract response for a $type argument", async ({ args }) => {
    const { createMockClient, MOCK_ADDRESS } = await import("./mock-client");
    const client = createMockClient();

    const response = await client.soroban.invokeContract({
      contractId: "C123",
      method: "transfer",
      args,
      sourceAccount: MOCK_ADDRESS,
    });

    expect(response).toEqual({
      data: {
        success: true,
        result: { status: "ok", output: "mock-invoke-output" },
        txHash: expect.stringMatching(/^[0-9a-f]{64}$/i),
      },
      error: null,
      status: "success",
    });
  });

  it("verifySoroban simulateContract resolves with result data", async () => {
    const { createMockClient } = await import("./mock-client");
    const client = createMockClient();

    const res = await client.soroban.simulateContract({
      contractId: "C123",
      method: "balance",
      args: [{ address: "GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWNA" }],
    });

    expect(res.error).toBeNull();
    expect(res.status).toBe("success");
    expect(res.data).not.toBeNull();
  });

  it("verifySoroban getEvents returns event data for a contract", async () => {
    const { createMockClient } = await import("./mock-client");
    const client = createMockClient();

    const res = await client.soroban.getEvents("C123", 10);

    expect(res.error).toBeNull();
    expect(Array.isArray(res.data)).toBe(true);
    expect(res.data!.length).toBeGreaterThan(0);
  });

  describe("account.claimBalance coverage (#773)", () => {
    it("returns correct TxResult shape for valid claim balance ID", async () => {
      const { createMockClient } = await import("./mock-client");
      const client = createMockClient();

      const res = await client.account.claimBalance("cb-12345");
      expect(res.error).toBeNull();
      expect(res.data).not.toBeNull();
      expect(res.data).toHaveProperty("hash");
      expect(res.data).toHaveProperty("ledger", 12345);
      expect(res.data).toHaveProperty("successful", true);
      expect(res.data?.hash).toMatch(/^[0-9a-f]{64}$/);
    });

    it("returns error response for invalid claim balance ID", async () => {
      const { createMockClient } = await import("./mock-client");
      const client = createMockClient();

      const res = await client.account.claimBalance("invalid");
      expect(res.data).toBeNull();
      expect(res.error).toContain("Invalid claimable balance ID");
    });
  });

  describe("batch namespace methods coverage (#773)", () => {
    it("submitBatch returns correct BatchResult shape for valid entries", async () => {
      const { createMockClient, MOCK_ADDRESS: mockAddress } = await import("./mock-client");
      const client = createMockClient();

      const res = await client.batch.submitBatch({
        entries: [
          { address: "GCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC", amount: "10.0" },
          { address: "GDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD", amount: "20.0" },
        ],
        sourceAccount: mockAddress,
      });

      expect(res.error).toBeNull();
      expect(res.batchId).toMatch(/^batch-mock-/);
      expect(res.data).not.toBeNull();
      expect(res.data?.totalEntries).toBe(2);
      expect(res.data?.successful).toBe(2);
      expect(res.data?.failed).toBe(0);
      expect(res.data?.entries).toHaveLength(2);
      expect(res.data?.entries[0].status).toBe("confirmed");
    });

    it("submitBatch returns error for empty entries or invalid source account", async () => {
      const { createMockClient, MOCK_ADDRESS: mockAddress } = await import("./mock-client");
      const client = createMockClient();

      const emptyRes = await client.batch.submitBatch({
        entries: [],
        sourceAccount: mockAddress,
      });
      expect(emptyRes.data).toBeNull();
      expect(emptyRes.error).toBe("Batch entries cannot be empty");

      const invalidAccRes = await client.batch.submitBatch({
        entries: [{ address: "GCCC...", amount: "5.0" }],
        sourceAccount: "invalid",
      });
      expect(invalidAccRes.data).toBeNull();
      expect(invalidAccRes.error).toBe("Invalid source account");
    });

    it("getBatchStatus returns BatchProgress shape and progresses on repeated calls", async () => {
      const { createMockClient, MOCK_ADDRESS: mockAddress } = await import("./mock-client");
      const client = createMockClient();

      const submitRes = await client.batch.submitBatch({
        entries: [{ address: "GCCC...", amount: "10.0" }],
        sourceAccount: mockAddress,
      });
      const batchId = submitRes.batchId;

      // Call 1
      const status1 = await client.batch.getBatchStatus(batchId);
      expect(status1.error).toBeNull();
      expect(status1.data?.batchId).toBe(batchId);
      expect(status1.data?.completed).toBe(4);
      expect(status1.data?.total).toBe(10);
      expect(status1.data?.percentage).toBe(40);
      expect(status1.data?.status).toBe("processing");

      // Call 2: progresses further
      const status2 = await client.batch.getBatchStatus(batchId);
      expect(status2.data?.completed).toBe(8);
      expect(status2.data?.percentage).toBe(80);
      expect(status2.data?.status).toBe("processing");

      // Call 3: reaches completed status
      const status3 = await client.batch.getBatchStatus(batchId);
      expect(status3.data?.completed).toBe(10);
      expect(status3.data?.percentage).toBe(100);
      expect(status3.data?.status).toBe("completed");
    });

    it("getBatchStatus returns error for invalid batch ID", async () => {
      const { createMockClient } = await import("./mock-client");
      const client = createMockClient();

      const res = await client.batch.getBatchStatus("invalid");
      expect(res.data).toBeNull();
      expect(res.error).toContain("Batch not found");
    });
  });

  describe("consistent seed-based ID generation (#1313)", () => {
    it("returns identical IDs for repeated identical calls on the same client", async () => {
      const { createMockClient, MOCK_ADDRESS } = await import("./mock-client");
      const client = createMockClient({ seed: 42 });

      const claim1 = await client.account.claimBalance("cb-consistent-1");
      const claim2 = await client.account.claimBalance("cb-consistent-1");
      expect(claim1.data?.hash).toBe(claim2.data?.hash);

      const txParams = {
        to: "GCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC",
        amount: "25",
        asset: "XLM",
      };
      const tx1 = await client.transaction.submit(txParams);
      const tx2 = await client.transaction.submit(txParams);
      expect(tx1.data?.hash).toBe(tx2.data?.hash);

      const invokeParams = {
        contractId: "C123",
        method: "transfer",
        args: ["hello"],
        sourceAccount: MOCK_ADDRESS,
      };
      const inv1 = await client.soroban.invokeContract(invokeParams);
      const inv2 = await client.soroban.invokeContract(invokeParams);
      expect(inv1.data?.txHash).toBe(inv2.data?.txHash);

      const batchParams = {
        entries: [
          { address: "GCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC", amount: "10" },
          { address: "GDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD", amount: "20" },
        ],
        sourceAccount: MOCK_ADDRESS,
      };
      const batch1 = await client.batch.submitBatch(batchParams);
      const batch2 = await client.batch.submitBatch(batchParams);
      expect(batch1.batchId).toBe(batch2.batchId);
      expect(batch1.data?.entries.map((e) => e.txHash)).toEqual(
        batch2.data?.entries.map((e) => e.txHash),
      );
    });

    it("produces identical IDs across separate clients with the same numeric or string seed", async () => {
      const { createMockClient } = await import("./mock-client");

      const clientA = createMockClient({ seed: "test-suite-alpha" });
      const clientB = createMockClient({ seed: "test-suite-alpha" });

      const txA = await clientA.transaction.submit({
        to: "GCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC",
        amount: "100",
        asset: "USDC",
      });
      const txB = await clientB.transaction.submit({
        to: "GCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC",
        amount: "100",
        asset: "USDC",
      });
      expect(txA.data?.hash).toBe(txB.data?.hash);

      const historyA = await clientA.transaction.getHistory("GADDR", 1, 5);
      const historyB = await clientB.transaction.getHistory("GADDR", 1, 5);
      expect(historyA.data?.map((t) => t.hash)).toEqual(
        historyB.data?.map((t) => t.hash),
      );
    });

    it("produces different IDs for different seeds", async () => {
      const { createMockClient } = await import("./mock-client");

      const clientA = createMockClient({ seed: 1001 });
      const clientB = createMockClient({ seed: 2002 });

      const resA = await clientA.account.claimBalance("cb-shared");
      const resB = await clientB.account.claimBalance("cb-shared");

      expect(resA.data?.hash).not.toBe(resB.data?.hash);
    });

    it("avoids ID collisions across many distinct calls", async () => {
      const { createMockClient, MOCK_ADDRESS } = await import("./mock-client");
      const client = createMockClient({ seed: 777 });

      const hashes = new Set<string>();
      const totalCalls = 100;

      for (let i = 0; i < totalCalls; i++) {
        const res = await client.account.claimBalance(`cb-unique-${i}`);
        expect(res.data?.hash).toMatch(/^[0-9a-f]{64}$/);
        hashes.add(res.data!.hash);
      }

      const batchRes = await client.batch.submitBatch({
        entries: Array.from({ length: 20 }, (_, idx) => ({
          address: `GADDR${idx}`,
          amount: String(idx + 1),
        })),
        sourceAccount: MOCK_ADDRESS,
      });

      for (const entry of batchRes.data?.entries ?? []) {
        expect(entry.txHash).toMatch(/^[0-9a-f]{64}$/);
        hashes.add(entry.txHash!);
      }

      expect(hashes.size).toBe(totalCalls + 20);
    });
  });
});

