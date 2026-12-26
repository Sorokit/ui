// Auto-saved copy of the single send form, so a user who navigates away by
// accident can recover it. Browser only (localStorage).

export const TRANSACTION_DRAFT_STORAGE_KEY = "sorokit:transaction-draft";

export interface TransactionDraft {
  destination: string;
  amount: string;
  memoType: string;
  memo: string;
}

export function loadTransactionDraft(): TransactionDraft | null {
  try {
    const raw = localStorage.getItem(TRANSACTION_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TransactionDraft> | null;
    if (!parsed || typeof parsed !== "object") return null;
    const { destination, amount, memoType, memo } = parsed;
    if (
      typeof destination !== "string" ||
      typeof amount !== "string" ||
      typeof memoType !== "string" ||
      typeof memo !== "string"
    ) {
      return null;
    }
    if (!destination && !amount && !memo) return null;
    return { destination, amount, memoType, memo };
  } catch {
    return null;
  }
}

export function saveTransactionDraft(draft: TransactionDraft): void {
  try {
    localStorage.setItem(TRANSACTION_DRAFT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // storage unavailable
  }
}

export function clearTransactionDraft(): void {
  try {
    localStorage.removeItem(TRANSACTION_DRAFT_STORAGE_KEY);
  } catch {
    // storage unavailable
  }
}
