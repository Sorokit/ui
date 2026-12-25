import { afterEach, describe, expect, it } from "vitest";

import {
  __resetClientForTests,
  getClient,
  getClientAsync,
  hasClient,
  initClient,
  type SorokitClient,
  waitForClient,
} from "./client";

function makeStubClient(): SorokitClient {
  return {} as unknown as SorokitClient;
}

describe("client initialization timing", () => {
  afterEach(() => {
    __resetClientForTests();
  });

  it("getClient throws before initClient has been called", () => {
    expect(hasClient()).toBe(false);
    expect(() => getClient()).toThrow(/not initialized/i);
  });

  it("waitForClient resolves immediately once the client is already initialized", async () => {
    const client = makeStubClient();
    initClient(client);

    await expect(waitForClient()).resolves.toBeUndefined();
    expect(getClient()).toBe(client);
  });

  it("waitForClient resolves only after initClient is called (slow network / late config)", async () => {
    let waited = false;
    const waiter = waitForClient().then(() => {
      waited = true;
    });

    // Give the waiter a chance to run; it must still be pending here because
    // the client hasn't been initialized yet (simulates a slow-starting
    // network/config load racing against early callers).
    await Promise.resolve();
    expect(waited).toBe(false);
    expect(hasClient()).toBe(false);

    const client = makeStubClient();
    initClient(client);

    await waiter;
    expect(waited).toBe(true);
  });

  it("getClientAsync waits for initialization instead of throwing", async () => {
    const client = makeStubClient();

    const pending = getClientAsync();
    initClient(client);

    await expect(pending).resolves.toBe(client);
  });

  it("getClientAsync resolves immediately when already initialized", async () => {
    const client = makeStubClient();
    initClient(client);

    await expect(getClientAsync()).resolves.toBe(client);
  });
});
