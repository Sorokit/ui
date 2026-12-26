import { beforeEach, describe, expect, it } from "vitest";

import {
  clearRecoveryCode,
  DEFAULT_RECOVERY_CODE_TTL_MS,
  formatRecoveryCode,
  generateRecoveryCode,
  getActiveRecoveryCode,
  MAX_RECOVERY_CODE_TTL_MS,
  normalizeRecoveryCode,
  RECOVERY_CODE_STORAGE_KEY,
  RecoveryCodeError,
  redeemRecoveryCode,
} from "./recovery-code";

const ADDRESS = "GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H";
const NOW = Date.UTC(2026, 0, 1);
const CODE_PATTERN = /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;

describe("recovery-code (#1256)", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe("generateRecoveryCode", () => {
    it("returns a grouped 16-character code without ambiguous characters", async () => {
      const { code, address } = await generateRecoveryCode(ADDRESS, { now: NOW });
      expect(code).toMatch(CODE_PATTERN);
      expect(address).toBe(ADDRESS);
    });

    it("produces a different code each time", async () => {
      const codes = new Set<string>();
      for (let i = 0; i < 20; i += 1) {
        codes.add((await generateRecoveryCode(ADDRESS, { now: NOW })).code);
      }
      expect(codes.size).toBe(20);
    });

    it("defaults to a 24-hour validity", async () => {
      const { expiresAt } = await generateRecoveryCode(ADDRESS, { now: NOW });
      expect(expiresAt).toBe(NOW + DEFAULT_RECOVERY_CODE_TTL_MS);
      expect(DEFAULT_RECOVERY_CODE_TTL_MS).toBe(24 * 60 * 60 * 1000);
    });

    it("honours a custom validity", async () => {
      const { expiresAt } = await generateRecoveryCode(ADDRESS, { now: NOW, ttlMs: 60_000 });
      expect(expiresAt).toBe(NOW + 60_000);
    });

    it.each([0, -1, Number.NaN, MAX_RECOVERY_CODE_TTL_MS + 1])(
      "rejects an invalid validity of %s",
      async (ttlMs) => {
        await expect(generateRecoveryCode(ADDRESS, { ttlMs })).rejects.toBeInstanceOf(
          RecoveryCodeError,
        );
      },
    );

    it("requires an account address", async () => {
      await expect(generateRecoveryCode("  ")).rejects.toThrow(/connect a wallet/i);
      expect(localStorage.getItem(RECOVERY_CODE_STORAGE_KEY)).toBeNull();
    });

    it("stores only a salted hash, never the code itself", async () => {
      const { code } = await generateRecoveryCode(ADDRESS, { now: NOW });
      const raw = localStorage.getItem(RECOVERY_CODE_STORAGE_KEY)!;
      expect(raw).not.toContain(code);
      expect(raw).not.toContain(normalizeRecoveryCode(code));

      const stored = JSON.parse(raw);
      expect(stored).toEqual({
        address: ADDRESS,
        hash: expect.stringMatching(/^[0-9a-f]{64}$/),
        salt: expect.stringMatching(/^[0-9a-f]{32}$/),
        createdAt: NOW,
        expiresAt: NOW + DEFAULT_RECOVERY_CODE_TTL_MS,
      });
    });

    it("replaces the previous code", async () => {
      const first = await generateRecoveryCode(ADDRESS, { now: NOW });
      const second = await generateRecoveryCode(ADDRESS, { now: NOW });
      expect(await redeemRecoveryCode(first.code, { now: NOW })).toEqual({ status: "invalid" });
      expect(await redeemRecoveryCode(second.code, { now: NOW })).toEqual({
        status: "ok",
        address: ADDRESS,
      });
    });
  });

  describe("redeemRecoveryCode", () => {
    it("recovers the account address with a valid code", async () => {
      const { code } = await generateRecoveryCode(ADDRESS, { now: NOW });
      expect(await redeemRecoveryCode(code, { now: NOW + 1000 })).toEqual({
        status: "ok",
        address: ADDRESS,
      });
    });

    it("accepts lowercase input with spaces instead of dashes", async () => {
      const { code } = await generateRecoveryCode(ADDRESS, { now: NOW });
      const sloppy = ` ${code.toLowerCase().replace(/-/g, " ")} `;
      expect((await redeemRecoveryCode(sloppy, { now: NOW })).status).toBe("ok");
    });

    it("is single use", async () => {
      const { code } = await generateRecoveryCode(ADDRESS, { now: NOW });
      expect((await redeemRecoveryCode(code, { now: NOW })).status).toBe("ok");
      expect(await redeemRecoveryCode(code, { now: NOW })).toEqual({ status: "none" });
    });

    it("works up to the last millisecond before expiry", async () => {
      const { code, expiresAt } = await generateRecoveryCode(ADDRESS, { now: NOW });
      expect((await redeemRecoveryCode(code, { now: expiresAt - 1 })).status).toBe("ok");
    });

    it("rejects an expired code and deletes it", async () => {
      const { code, expiresAt } = await generateRecoveryCode(ADDRESS, { now: NOW });
      expect(await redeemRecoveryCode(code, { now: expiresAt })).toEqual({ status: "expired" });
      expect(localStorage.getItem(RECOVERY_CODE_STORAGE_KEY)).toBeNull();
      // Even turning the clock back can't revive it.
      expect(await redeemRecoveryCode(code, { now: NOW })).toEqual({ status: "none" });
    });

    it.each(["", "ABCD", "ABCD-EFGH-JKLM-NPQ", "ABCD-EFGH-JKLM-NPQRS"])(
      "rejects a malformed code %j",
      async (input) => {
        await generateRecoveryCode(ADDRESS, { now: NOW });
        expect(await redeemRecoveryCode(input, { now: NOW })).toEqual({ status: "invalid" });
      },
    );

    it("rejects a wrong code without consuming the real one", async () => {
      const { code } = await generateRecoveryCode(ADDRESS, { now: NOW });
      const wrong = code[0] === "A" ? `B${code.slice(1)}` : `A${code.slice(1)}`;
      expect(await redeemRecoveryCode(wrong, { now: NOW })).toEqual({ status: "invalid" });
      expect((await redeemRecoveryCode(code, { now: NOW })).status).toBe("ok");
    });

    it("reports when no code has been set up", async () => {
      expect(await redeemRecoveryCode("ABCD-EFGH-JKLM-NPQR")).toEqual({ status: "none" });
    });

    it("treats a corrupt stored entry as no code", async () => {
      localStorage.setItem(RECOVERY_CODE_STORAGE_KEY, "{not json");
      expect(await redeemRecoveryCode("ABCD-EFGH-JKLM-NPQR")).toEqual({ status: "none" });
      localStorage.setItem(RECOVERY_CODE_STORAGE_KEY, JSON.stringify({ address: ADDRESS }));
      expect(await redeemRecoveryCode("ABCD-EFGH-JKLM-NPQR")).toEqual({ status: "none" });
    });
  });

  describe("getActiveRecoveryCode / clearRecoveryCode", () => {
    it("reports the active code's metadata until it expires", async () => {
      const { expiresAt } = await generateRecoveryCode(ADDRESS, { now: NOW });
      expect(getActiveRecoveryCode({ now: NOW })).toEqual({
        address: ADDRESS,
        createdAt: NOW,
        expiresAt,
      });
      expect(getActiveRecoveryCode({ now: expiresAt })).toBeNull();
    });

    it("clears the stored code", async () => {
      const { code } = await generateRecoveryCode(ADDRESS, { now: NOW });
      clearRecoveryCode();
      expect(getActiveRecoveryCode({ now: NOW })).toBeNull();
      expect(await redeemRecoveryCode(code, { now: NOW })).toEqual({ status: "none" });
    });
  });

  describe("formatting helpers", () => {
    it("normalizes and formats codes", () => {
      expect(normalizeRecoveryCode("ab cd-ef_gh")).toBe("ABCDEFGH");
      expect(formatRecoveryCode("ABCDEFGHJKLMNPQR")).toBe("ABCD-EFGH-JKLM-NPQR");
      expect(formatRecoveryCode("")).toBe("");
    });
  });
});
