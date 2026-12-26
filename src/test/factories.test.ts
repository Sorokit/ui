import { beforeEach, describe, expect, it } from "vitest";

import {
  createMockAccount,
  createMockAddress,
  createMockBalance,
  createMockBalances,
  createMockClaimableBalance,
  createMockClaimableBalances,
  createMockContractEvent,
  createMockContractEvents,
  createMockNetworkInfo,
  createMockOperation,
  createMockTransaction,
  createMockTransactions,
  createMockTxHash,
  resetMockFactoryCounters,
} from "./factories";

describe("mock data factories (#1262)", () => {
  beforeEach(() => {
    resetMockFactoryCounters();
  });

  describe("createMockAddress & createMockTxHash", () => {
    it("generates valid-format 56-char G-addresses and 64-char hex hashes", () => {
      const addr1 = createMockAddress();
      const addr2 = createMockAddress();
      expect(addr1).toMatch(/^G[A-Z2-7]{55}$/);
      expect(addr2).toMatch(/^G[A-Z2-7]{55}$/);
      expect(addr1).not.toBe(addr2);

      const hash1 = createMockTxHash();
      const hash2 = createMockTxHash();
      expect(hash1).toMatch(/^[0-9a-f]{64}$/);
      expect(hash2).toMatch(/^[0-9a-f]{64}$/);
      expect(hash1).not.toBe(hash2);
    });

    it("produces deterministic values after resetMockFactoryCounters()", () => {
      const firstTx = createMockTransaction();
      resetMockFactoryCounters();
      const secondTx = createMockTransaction();
      expect(secondTx).toEqual(firstTx);
    });
  });

  describe("createMockTransaction & createMockTransactions", () => {
    it("creates a transaction with valid defaults and applies overrides", () => {
      const tx = createMockTransaction({
        successful: false,
        memo: "Invoice #42",
        feePaid: "250",
        type: "Payment",
      });

      expect(tx.hash).toMatch(/^[0-9a-f]{64}$/);
      expect(tx.successful).toBe(false);
      expect(tx.memo).toBe("Invoice #42");
      expect(tx.feePaid).toBe("250");
      expect(tx.type).toBe("Payment");
      expect(tx.operationCount).toBe(1);
      expect(Number.isNaN(Date.parse(tx.createdAt))).toBe(false);
    });

    it("generates 10 and 100 unique transactions with static or dynamic overrides", () => {
      const ten = createMockTransactions(10, { feePaid: "500" });
      expect(ten).toHaveLength(10);
      expect(new Set(ten.map((t) => t.hash)).size).toBe(10);
      expect(ten.every((t) => t.feePaid === "500")).toBe(true);

      const hundred = createMockTransactions(100, (index) => ({
        successful: index % 2 === 0,
        memo: `tx-${index}`,
      }));
      expect(hundred).toHaveLength(100);
      expect(new Set(hundred.map((t) => t.hash)).size).toBe(100);
      expect(hundred[0].successful).toBe(true);
      expect(hundred[1].successful).toBe(false);
      expect(hundred[99].memo).toBe("tx-99");
    });

    it("returns an empty array when count is 0 or negative", () => {
      expect(createMockTransactions(0)).toEqual([]);
      expect(createMockTransactions(-5)).toEqual([]);
    });
  });

  describe("createMockBalance & createMockBalances", () => {
    it("creates a native XLM balance by default and supports overrides", () => {
      const xlm = createMockBalance();
      expect(xlm).toEqual({
        asset: "XLM",
        balance: "100.0000000",
        assetType: "native",
      });

      const usdc = createMockBalance({
        asset: "USDC",
        assetCode: "USDC",
        assetType: "credit_alphanum4",
        balance: "250.5000000",
      });
      expect(usdc.asset).toBe("USDC");
      expect(usdc.assetType).toBe("credit_alphanum4");
      expect(usdc.balance).toBe("250.5000000");
    });

    it("generates multiple distinct balances", () => {
      const balances = createMockBalances(5);
      expect(balances).toHaveLength(5);
      expect(balances[0].assetType).toBe("native");
      expect(balances[1].assetType).toBe("credit_alphanum4");
      expect(new Set(balances.map((b) => b.asset)).size).toBe(5);
    });
  });

  describe("createMockAccount, createMockClaimableBalance, createMockContractEvent, createMockNetworkInfo, createMockOperation", () => {
    it("creates account data with overrides", () => {
      const account = createMockAccount({ sequence: "999", subentryCount: 3 });
      expect(account.address).toMatch(/^G[A-Z2-7]{55}$/);
      expect(account.sequence).toBe("999");
      expect(account.subentryCount).toBe(3);
    });

    it("creates claimable balances individually and in batches", () => {
      const single = createMockClaimableBalance({ amount: "42.5000000" });
      expect(single.amount).toBe("42.5000000");
      expect(single.claimants).toHaveLength(1);

      const batch = createMockClaimableBalances(4, (i) => ({
        amount: `${(i + 1) * 5}.0`,
      }));
      expect(batch).toHaveLength(4);
      expect(new Set(batch.map((cb) => cb.id)).size).toBe(4);
      expect(batch[3].amount).toBe("20.0");
    });

    it("creates contract events individually and in batches", () => {
      const events = createMockContractEvents(3, { type: "diagnostic" });
      expect(events).toHaveLength(3);
      expect(events.every((e) => e.type === "diagnostic")).toBe(true);
      expect(new Set(events.map((e) => e.id)).size).toBe(3);

      const single = createMockContractEvent({ topics: ["mint"] });
      expect(single.topics).toEqual(["mint"]);
    });

    it("creates network info and operations with overrides", () => {
      const mainnet = createMockNetworkInfo({ name: "mainnet" });
      expect(mainnet.name).toBe("mainnet");
      expect(mainnet.status).toBe("online");

      const op = createMockOperation({ type: "manage_data", success: false });
      expect(op.type).toBe("manage_data");
      expect(op.success).toBe(false);
    });
  });
});
