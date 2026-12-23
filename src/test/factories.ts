import type {
  AccountData,
  Balance,
  ClaimableBalance,
  ContractEvent,
  NetworkInfo,
  Operation,
  Transaction,
} from "@/lib/client";

/**
 * Either a static partial override object or a per-item factory callback
 * receiving the zero-based item index.
 */
export type MockOverride<T> = Partial<T> | ((index: number) => Partial<T>);

const BASE32_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const DEFAULT_BASE_TIMESTAMP_MS = Date.parse("2026-07-26T10:00:00.000Z");
const DEFAULT_LEDGER = 100_000;

let addressCounter = 0;
let txCounter = 0;
let claimableCounter = 0;
let eventCounter = 0;
let operationCounter = 0;

/**
 * Reset all internal sequence counters so subsequent factory calls produce
 * identical deterministic identifiers from scratch.
 */
export function resetMockFactoryCounters(): void {
  addressCounter = 0;
  txCounter = 0;
  claimableCounter = 0;
  eventCounter = 0;
  operationCounter = 0;
}

function resolveOverride<T>(
  overrides: MockOverride<T> | undefined,
  index: number,
): Partial<T> | undefined {
  if (!overrides) return undefined;
  return typeof overrides === "function" ? overrides(index) : overrides;
}

/**
 * Generate a deterministic 56-character Stellar G-address string using only
 * RFC 4648 base32 characters (`A-Z`, `2-7`).
 */
export function createMockAddress(index?: number): string {
  const seq = index ?? addressCounter++;
  let encoded = "";
  let remaining = Math.abs(seq) + 1;
  while (remaining > 0) {
    encoded = BASE32_CHARS[remaining % BASE32_CHARS.length] + encoded;
    remaining = Math.floor(remaining / BASE32_CHARS.length);
  }
  return `G${encoded.padStart(55, "A").slice(-55)}`;
}

/**
 * Generate a deterministic 64-character lowercase hexadecimal transaction hash.
 */
export function createMockTxHash(index?: number): string {
  const seq = index ?? txCounter++;
  const hex = Math.abs(seq).toString(16);
  return hex.padStart(64, "0").slice(-64);
}

/**
 * Create a mock Stellar `Transaction` with deterministic defaults and optional
 * field overrides.
 */
export function createMockTransaction(
  overrides: Partial<Transaction> = {},
): Transaction {
  const seq = txCounter++;
  return {
    hash: createMockTxHash(seq),
    ledger: DEFAULT_LEDGER + seq,
    createdAt: new Date(DEFAULT_BASE_TIMESTAMP_MS - seq * 60_000).toISOString(),
    successful: true,
    operationCount: 1,
    feePaid: "100",
    ...overrides,
  };
}

/**
 * Generate an array of `count` mock `Transaction` records.
 * Accepts either a static partial override object or a mapper `(index) => Partial<Transaction>`.
 */
export function createMockTransactions(
  count: number,
  overrides?: MockOverride<Transaction>,
): Transaction[] {
  if (count <= 0) return [];
  return Array.from({ length: count }, (_, index) =>
    createMockTransaction(resolveOverride(overrides, index)),
  );
}

/**
 * Create a mock `Balance` record (defaults to native XLM).
 */
export function createMockBalance(overrides: Partial<Balance> = {}): Balance {
  return {
    asset: "XLM",
    balance: "100.0000000",
    assetType: "native",
    ...overrides,
  };
}

/**
 * Generate an array of `count` mock `Balance` records.
 * Index 0 defaults to native XLM; subsequent entries default to unique
 * `credit_alphanum4` assets unless overridden.
 */
export function createMockBalances(
  count: number,
  overrides?: MockOverride<Balance>,
): Balance[] {
  if (count <= 0) return [];
  return Array.from({ length: count }, (_, index) => {
    const base: Partial<Balance> =
      index === 0
        ? {
            asset: "XLM",
            balance: "100.0000000",
            assetType: "native",
          }
        : {
            asset: `AST${index}`,
            assetCode: `AST${index}`,
            assetType: "credit_alphanum4",
            assetIssuer: createMockAddress(index),
            balance: `${(index + 1) * 10}.0000000`,
          };
    return createMockBalance({
      ...base,
      ...resolveOverride(overrides, index),
    });
  });
}

/**
 * Create a mock `AccountData` object with deterministic defaults.
 */
export function createMockAccount(
  overrides: Partial<AccountData> = {},
): AccountData {
  return {
    address: createMockAddress(0),
    sequence: "123456789",
    subentryCount: 0,
    ...overrides,
  };
}

/**
 * Create a mock `ClaimableBalance` with an unconditional claimant predicate by default.
 */
export function createMockClaimableBalance(
  overrides: Partial<ClaimableBalance> = {},
): ClaimableBalance {
  const seq = claimableCounter++;
  const sponsor = overrides.sponsor ?? createMockAddress(seq + 10);
  const id = `00000000${seq.toString(16).padStart(64, "0")}`;
  return {
    id,
    asset: "native",
    amount: "10.0000000",
    sponsor,
    claimants: [{ destination: sponsor, predicate: { unconditional: true } }],
    ...overrides,
  };
}

/**
 * Generate an array of `count` mock `ClaimableBalance` records.
 */
export function createMockClaimableBalances(
  count: number,
  overrides?: MockOverride<ClaimableBalance>,
): ClaimableBalance[] {
  if (count <= 0) return [];
  return Array.from({ length: count }, (_, index) =>
    createMockClaimableBalance(resolveOverride(overrides, index)),
  );
}

/**
 * Create a mock Soroban `ContractEvent`.
 */
export function createMockContractEvent(
  overrides: Partial<ContractEvent> = {},
): ContractEvent {
  const seq = eventCounter++;
  return {
    id: `evt-${seq.toString(16).padStart(32, "0")}`,
    contractId: `C${seq.toString(36).toUpperCase().padStart(55, "A").slice(-55)}`,
    type: "contract",
    ledger: DEFAULT_LEDGER + seq,
    createdAt: new Date(DEFAULT_BASE_TIMESTAMP_MS - seq * 5_000).toISOString(),
    topics: ["transfer"],
    value: "1000",
    ...overrides,
  };
}

/**
 * Generate an array of `count` mock `ContractEvent` records.
 */
export function createMockContractEvents(
  count: number,
  overrides?: MockOverride<ContractEvent>,
): ContractEvent[] {
  if (count <= 0) return [];
  return Array.from({ length: count }, (_, index) =>
    createMockContractEvent(resolveOverride(overrides, index)),
  );
}

/**
 * Create a mock `NetworkInfo` record (defaults to Stellar testnet).
 */
export function createMockNetworkInfo(
  overrides: Partial<NetworkInfo> = {},
): NetworkInfo {
  return {
    name: "testnet",
    passphrase: "Test SDF Network ; September 2015",
    rpcUrl: "https://soroban-testnet.stellar.org",
    horizonUrl: "https://horizon-testnet.stellar.org",
    status: "online",
    ...overrides,
  };
}

/**
 * Create a mock Stellar `Operation` record.
 */
export function createMockOperation(
  overrides: Partial<Operation> = {},
): Operation {
  const seq = operationCounter++;
  return {
    id: `op-${seq.toString(16).padStart(16, "0")}`,
    txHash: createMockTxHash(seq),
    type: "payment",
    source: createMockAddress(0),
    destination: createMockAddress(1),
    amount: "10.0000",
    asset: "XLM",
    fee: "100",
    success: true,
    createdAt: new Date(DEFAULT_BASE_TIMESTAMP_MS - seq * 60_000).toISOString(),
    ...overrides,
  };
}
