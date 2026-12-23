import { describe, expect, it } from "vitest";

import {
  deterministicMock,
  DeterministicMockData,
  generateEventId,
  generateHex,
  generateMockEvents,
  generateMockHistory,
  generateTransactionHash,
  resetDeterministicMock,
} from "./deterministic-mock";

describe("deterministic-mock standalone exports", () => {
  it("generateHex produces a hex string of the requested length", () => {
    resetDeterministicMock();
    const hex = generateHex(32);
    expect(hex).toHaveLength(32);
    expect(hex).toMatch(/^[0-9a-f]+$/);
  });

  it("generateTransactionHash and generateEventId delegate to the singleton", () => {
    resetDeterministicMock();
    const expectedHash = new DeterministicMockData(12345).generateTransactionHash();
    resetDeterministicMock();
    expect(generateTransactionHash()).toBe(expectedHash);

    resetDeterministicMock();
    const expectedEventId = new DeterministicMockData(12345).generateEventId();
    resetDeterministicMock();
    expect(generateEventId()).toBe(expectedEventId);
  });

  it("generateMockHistory and generateMockEvents return the requested counts", () => {
    resetDeterministicMock();
    expect(generateMockHistory(3)).toHaveLength(3);
    expect(generateMockEvents(2)).toHaveLength(2);
  });

  it("resetDeterministicMock resets the shared singleton's seed", () => {
    const first = generateHex(16);
    resetDeterministicMock();
    const second = generateHex(16);
    expect(second).toBe(first);
  });

  it("standalone exports share state with the deterministicMock singleton", () => {
    resetDeterministicMock();
    const viaSingleton = deterministicMock.generateHex(8);
    resetDeterministicMock();
    const viaFunction = generateHex(8);
    expect(viaFunction).toBe(viaSingleton);
  });
});
