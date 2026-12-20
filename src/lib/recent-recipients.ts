// Addresses the user has sent to, newest first, offered as suggestions in the
// destination field. Browser only (localStorage).

export const RECENT_RECIPIENTS_STORAGE_KEY = "sorokit:recent-recipients";
export const MAX_RECENT_RECIPIENTS = 10;

export function loadRecentRecipients(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_RECIPIENTS_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === "string")
      .slice(0, MAX_RECENT_RECIPIENTS);
  } catch {
    return [];
  }
}

/** Puts `address` first, drops any older copy and keeps the last 10. Returns the new list. */
export function addRecentRecipient(address: string): string[] {
  const next = [address, ...loadRecentRecipients().filter((a) => a !== address)].slice(
    0,
    MAX_RECENT_RECIPIENTS,
  );
  try {
    localStorage.setItem(RECENT_RECIPIENTS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // storage unavailable
  }
  return next;
}
