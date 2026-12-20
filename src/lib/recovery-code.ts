/**
 * Time-limited emergency recovery codes (#1256).
 *
 * If the wallet extension breaks, the user loses the easy way to see which
 * account they were using here. A recovery code is a one-time, time-limited
 * secret they save somewhere safe while things still work; redeeming it later
 * restores the account address so they can continue the recovery steps
 * (reinstall/import, or co-signer recovery).
 *
 * Security model:
 * - The code is 16 characters from a 32-symbol alphabet (80 bits of entropy),
 *   generated with `crypto.getRandomValues`.
 * - Only a salted SHA-256 hash of the code is stored, never the code itself.
 * - A code is single-use and stops working after its expiry.
 * - A recovery code is NOT a signing key: it cannot move funds or sign
 *   transactions. It only proves the holder saved the code for this account.
 */

export const RECOVERY_CODE_STORAGE_KEY = "sorokit-recovery-code";

const HOUR_MS = 60 * 60 * 1000;
export const RECOVERY_CODE_TTL_OPTIONS = {
  "1h": HOUR_MS,
  "24h": 24 * HOUR_MS,
  "7d": 7 * 24 * HOUR_MS,
} as const;
export const DEFAULT_RECOVERY_CODE_TTL_MS = RECOVERY_CODE_TTL_OPTIONS["24h"];
/** Upper bound on validity, so a forgotten code doesn't stay live forever. */
export const MAX_RECOVERY_CODE_TTL_MS = 30 * 24 * HOUR_MS;

/** No I, O, 0 or 1, so a handwritten code can't be misread. 32 symbols. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 16;
const GROUP_SIZE = 4;

export interface StoredRecoveryCode {
  address: string;
  /** Hex SHA-256 of `salt + normalized code`. */
  hash: string;
  /** Hex random salt. */
  salt: string;
  createdAt: number;
  expiresAt: number;
}

export interface GeneratedRecoveryCode {
  /** Formatted code, e.g. `ABCD-EFGH-JKLM-NPQR`. Shown to the user once. */
  code: string;
  address: string;
  expiresAt: number;
}

export type RedeemResult =
  | { status: "ok"; address: string }
  | { status: "expired" }
  | { status: "invalid" }
  | { status: "none" };

export class RecoveryCodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RecoveryCodeError";
  }
}

function getCrypto(): Crypto {
  const c = globalThis.crypto;
  if (!c?.getRandomValues || !c.subtle) {
    throw new RecoveryCodeError("Secure random generation is not available in this browser.");
  }
  return c;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function hashCode(normalized: string, salt: string): Promise<string> {
  const digest = await getCrypto().subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${salt}:${normalized}`),
  );
  return toHex(new Uint8Array(digest));
}

/** Uppercases and strips spaces/dashes so pasted or handwritten codes match. */
export function normalizeRecoveryCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function formatRecoveryCode(normalized: string): string {
  return normalized.match(new RegExp(`.{1,${GROUP_SIZE}}`, "g"))?.join("-") ?? "";
}

function readStored(storage: Storage): StoredRecoveryCode | null {
  const raw = storage.getItem(RECOVERY_CODE_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredRecoveryCode>;
    if (
      typeof parsed.address === "string" &&
      typeof parsed.hash === "string" &&
      typeof parsed.salt === "string" &&
      typeof parsed.createdAt === "number" &&
      typeof parsed.expiresAt === "number"
    ) {
      return parsed as StoredRecoveryCode;
    }
  } catch {
    // Corrupt entry: treated as no code below.
  }
  return null;
}

/**
 * Generates a new recovery code for `address`, replacing any previous one.
 * The plain code is returned once and never persisted.
 */
export async function generateRecoveryCode(
  address: string,
  {
    ttlMs = DEFAULT_RECOVERY_CODE_TTL_MS,
    now = Date.now(),
    storage = globalThis.localStorage,
  }: { ttlMs?: number; now?: number; storage?: Storage } = {},
): Promise<GeneratedRecoveryCode> {
  if (!address.trim()) {
    throw new RecoveryCodeError("Connect a wallet before generating a recovery code.");
  }
  if (!Number.isFinite(ttlMs) || ttlMs <= 0 || ttlMs > MAX_RECOVERY_CODE_TTL_MS) {
    throw new RecoveryCodeError("Recovery code validity must be between 1 ms and 30 days.");
  }
  const c = getCrypto();
  // 256 is a multiple of 32, so `byte % 32` is uniformly distributed.
  const normalized = Array.from(
    c.getRandomValues(new Uint8Array(CODE_LENGTH)),
    (b) => ALPHABET[b % ALPHABET.length],
  ).join("");
  const salt = toHex(c.getRandomValues(new Uint8Array(16)));
  const record: StoredRecoveryCode = {
    address: address.trim(),
    hash: await hashCode(normalized, salt),
    salt,
    createdAt: now,
    expiresAt: now + ttlMs,
  };
  storage.setItem(RECOVERY_CODE_STORAGE_KEY, JSON.stringify(record));
  return { code: formatRecoveryCode(normalized), address: record.address, expiresAt: record.expiresAt };
}

/** Metadata about the saved code (never the code itself), or null if none is live. */
export function getActiveRecoveryCode(
  { now = Date.now(), storage = globalThis.localStorage }: { now?: number; storage?: Storage } = {},
): Pick<StoredRecoveryCode, "address" | "createdAt" | "expiresAt"> | null {
  const stored = readStored(storage);
  if (!stored || now >= stored.expiresAt) return null;
  return { address: stored.address, createdAt: stored.createdAt, expiresAt: stored.expiresAt };
}

/**
 * Checks `input` against the saved code. On success the code is consumed
 * (single use) and the account address it was issued for is returned. An
 * expired code is deleted so it can never be redeemed later.
 */
export async function redeemRecoveryCode(
  input: string,
  { now = Date.now(), storage = globalThis.localStorage }: { now?: number; storage?: Storage } = {},
): Promise<RedeemResult> {
  const stored = readStored(storage);
  if (!stored) return { status: "none" };
  if (now >= stored.expiresAt) {
    storage.removeItem(RECOVERY_CODE_STORAGE_KEY);
    return { status: "expired" };
  }
  const normalized = normalizeRecoveryCode(input);
  if (normalized.length !== CODE_LENGTH) return { status: "invalid" };
  if ((await hashCode(normalized, stored.salt)) !== stored.hash) return { status: "invalid" };
  storage.removeItem(RECOVERY_CODE_STORAGE_KEY);
  return { status: "ok", address: stored.address };
}

export function clearRecoveryCode(storage: Storage = globalThis.localStorage): void {
  storage.removeItem(RECOVERY_CODE_STORAGE_KEY);
}
