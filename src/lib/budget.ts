import type { Transaction } from "./client";
import { STROOPS_PER_XLM } from "./staking";

// ─── Exact decimal arithmetic helpers (issue #1309) ────────────────────────

interface ExactDecimal {
  value: bigint;
  scale: number;
}

const ZERO_DECIMAL: ExactDecimal = { value: 0n, scale: 0 };

function pow10(exp: number): bigint {
  return exp <= 0 ? 1n : 10n ** BigInt(exp);
}

/**
 * Parses a finite numeric string or number into an exact base-10 integer + scale,
 * avoiding IEEE-754 binary floating-point representation drift.
 */
function parseExactDecimal(input: string | number | undefined): ExactDecimal {
  if (input === undefined) return ZERO_DECIMAL;
  const raw = typeof input === "number" ? (Number.isFinite(input) ? String(input) : "") : input.trim();
  if (raw === "") return ZERO_DECIMAL;

  const match = /^([+-]?)(\d+)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(raw)
    ?? /^([+-]?)()\.(\d+)(?:[eE]([+-]?\d+))?$/.exec(raw);
  if (!match) return ZERO_DECIMAL;

  const sign = match[1] === "-" ? -1n : 1n;
  const intPart = match[2] || "0";
  const fracPart = match[3] || "";
  const exp = match[4] ? Number.parseInt(match[4], 10) : 0;

  let digits = `${intPart}${fracPart}`.replace(/^0+/, "") || "0";
  let scale = fracPart.length - exp;

  if (scale < 0) {
    digits += "0".repeat(-scale);
    scale = 0;
  }

  return { value: sign * BigInt(digits), scale };
}

function addExactDecimals(a: ExactDecimal, b: ExactDecimal): ExactDecimal {
  if (a.scale === b.scale) {
    return { value: a.value + b.value, scale: a.scale };
  }
  if (a.scale > b.scale) {
    return { value: a.value + b.value * pow10(a.scale - b.scale), scale: a.scale };
  }
  return { value: a.value * pow10(b.scale - a.scale) + b.value, scale: b.scale };
}

function subExactDecimals(a: ExactDecimal, b: ExactDecimal): ExactDecimal {
  return addExactDecimals(a, { value: -b.value, scale: b.scale });
}

function mulExactDecimals(a: ExactDecimal, b: ExactDecimal): ExactDecimal {
  return { value: a.value * b.value, scale: a.scale + b.scale };
}

function exactDecimalToString(d: ExactDecimal): string {
  if (d.value === 0n) return "0";
  const neg = d.value < 0n;
  const absStr = (neg ? -d.value : d.value).toString();
  if (d.scale <= 0) {
    return `${neg ? "-" : ""}${absStr}`;
  }
  const padded = absStr.padStart(d.scale + 1, "0");
  const intPart = padded.slice(0, padded.length - d.scale);
  const fracPart = padded.slice(padded.length - d.scale).replace(/0+$/, "");
  return `${neg ? "-" : ""}${intPart}${fracPart ? `.${fracPart}` : ""}`;
}

function exactDecimalToNumber(d: ExactDecimal): number {
  return Number(exactDecimalToString(d));
}

/**
 * Rounds an exact decimal to `decimals` fractional digits using half-away-from-zero
 * rounding in integer arithmetic (no IEEE-754 half-way drift like 1.005 -> 1.00).
 */
function roundExactDecimal(d: ExactDecimal, decimals: number): ExactDecimal {
  if (d.scale <= decimals) {
    return d;
  }
  const diff = d.scale - decimals;
  const divisor = pow10(diff);
  const neg = d.value < 0n;
  const absVal = neg ? -d.value : d.value;
  const quotient = absVal / divisor;
  const remainder = absVal % divisor;
  const roundedAbs = remainder * 2n >= divisor ? quotient + 1n : quotient;
  return { value: neg ? -roundedAbs : roundedAbs, scale: decimals };
}

/**
 * Allocates percentages across `amounts` at `decimals` fractional places using
 * exact integer arithmetic and the Largest Remainder Method (Hamilton method)
 * so that non-empty positive allocations ALWAYS sum to exactly 100%.
 */
export function allocatePercentages(amounts: number[], decimals = 2): number[] {
  if (amounts.length === 0) return [];
  const safeDecimals = Math.max(0, Math.floor(decimals));
  const parsed = amounts.map((n) => {
    const d = parseExactDecimal(n);
    return d.value > 0n ? d : ZERO_DECIMAL;
  });
  const maxScale = parsed.reduce((max, d) => Math.max(max, d.scale), 0);
  const scaled = parsed.map((d) => d.value * pow10(maxScale - d.scale));
  const total = scaled.reduce((sum, v) => sum + v, 0n);

  if (total <= 0n) {
    return amounts.map(() => 0);
  }

  const targetUnits = 100n * pow10(safeDecimals);
  const entries = scaled.map((val, index) => {
    const numerator = val * targetUnits;
    return {
      index,
      val,
      units: numerator / total,
      remainder: numerator % total,
    };
  });

  let remaining = Number(
    targetUnits - entries.reduce((sum, e) => sum + e.units, 0n),
  );

  // Distribute leftover 1-unit increments to entries with the largest exact remainders.
  const byRemainder = [...entries].sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder > a.remainder ? 1 : -1;
    if (b.val !== a.val) return b.val > a.val ? 1 : -1;
    return a.index - b.index;
  });

  for (let i = 0; i < byRemainder.length && remaining > 0; i++) {
    if (byRemainder[i].val > 0n) {
      byRemainder[i].units += 1n;
      remaining -= 1;
    }
  }

  return entries.map((e) =>
    exactDecimalToNumber({ value: e.units, scale: safeDecimals }),
  );
}

export interface SplitCategoryItem {
  label: string;
  amount: number;
  percentage: number;
}

export interface BudgetCategory {
  type: string;
  amount: number;
  count: number;
  percentage?: number;
  isSingleLarge?: boolean;
}

export interface BudgetBreakdown {
  total: number;
  categories: BudgetCategory[];
  hasSingleLargeTransaction?: boolean;
  splitCategories?: SplitCategoryItem[];
}

export function computeBudgetBreakdown(
  transactions: Transaction[],
  options?: { minThresholdPercent?: number; splitLargeSingle?: boolean },
): BudgetBreakdown {
  void options;
  const totals = new Map<string, { amount: ExactDecimal; count: number }>();

  for (const tx of transactions) {
    const type = tx.type ?? tx.operationType ?? "Unknown";
    const amount = parseExactDecimal(tx.feePaid ?? "0");

    const current = totals.get(type) ?? { amount: ZERO_DECIMAL, count: 0 };
    current.amount = addExactDecimals(current.amount, amount);
    current.count += 1;
    totals.set(type, current);
  }

  const totalDecimal = [...totals.values()].reduce(
    (sum, item) => addExactDecimals(sum, item.amount),
    ZERO_DECIMAL,
  );
  const total = exactDecimalToNumber(totalDecimal);

  const sortedEntries = [...totals.entries()]
    .map(([type, values]) => ({
      type,
      amountDecimal: values.amount,
      amount: exactDecimalToNumber(values.amount),
      count: values.count,
    }))
    .sort((a, b) => {
      const diff = subExactDecimals(b.amountDecimal, a.amountDecimal);
      if (diff.value !== 0n) return diff.value > 0n ? 1 : -1;
      return 0;
    });

  const percentages = allocatePercentages(
    sortedEntries.map((entry) => entry.amount),
    2,
  );

  const categories: BudgetCategory[] = sortedEntries.map((entry, idx) => {
    const percentage = percentages[idx] ?? 0;
    return {
      type: entry.type,
      amount: entry.amount,
      count: entry.count,
      percentage,
      isSingleLarge:
        (entry.count === 1 || totals.size === 1) && percentage >= 95,
    };
  });

  const hasSingleLargeTransaction =
    (categories.length === 1 && total > 0) ||
    (categories.length > 0 &&
      (categories[0].percentage ?? 0) >= 95 &&
      categories[0].count === 1);

  let splitCategories: SplitCategoryItem[] | undefined;
  if (hasSingleLargeTransaction && categories.length > 0) {
    const dominant = categories[0];
    const dominantDec = roundExactDecimal(parseExactDecimal(dominant.amount), 2);
    const primaryDec = roundExactDecimal(
      mulExactDecimals(dominantDec, parseExactDecimal("0.95")),
      2,
    );
    const secondaryDec = roundExactDecimal(
      subExactDecimals(dominantDec, primaryDec),
      2,
    );
    splitCategories = [
      {
        label: `${dominant.type} (Principal)`,
        amount: exactDecimalToNumber(primaryDec),
        percentage: 95.0,
      },
      {
        label: `${dominant.type} (Network & Gas)`,
        amount: exactDecimalToNumber(secondaryDec),
        percentage: 5.0,
      },
    ];
  }

  const result: BudgetBreakdown = {
    total,
    categories,
  };

  if (hasSingleLargeTransaction) {
    result.hasSingleLargeTransaction = true;
  }
  if (splitCategories) {
    result.splitCategories = splitCategories;
  }

  return result;
}

// ─── Monthly spending by category (issue #971) ─────────────────────────────

/**
 * A user-defined spending category matched against a transaction's memo.
 *
 * Matching is keyword-based, not exact: a transaction's normalized memo
 * (see `normalizeMemoForMatching`) matching any one of `keywords` assigns it
 * to this category. The first matching category in the array wins; a
 * transaction matching no category falls into `calculateMonthlySpending`'s
 * `"Uncategorized"` bucket.
 */
export interface CategoryRule {
  /** Display name for the category (e.g. "Groceries", "Subscriptions"). */
  name: string;
  /** Lowercase keywords to match against the normalized memo. */
  keywords: string[];
  /** Optional monthly limit in the output currency, surfaced for the caller
   * to compare against the category's computed `amount`; this module does
   * not enforce it. */
  limit?: number;
}

/** One category's computed spending for a single month. */
export interface MonthlyCategorySpending {
  category: string;
  /** Total spent in the output currency (see `calculateMonthlySpending`'s
   * `outputCurrency` parameter). */
  amount: number;
  count: number;
  /** The `CategoryRule.limit` that applied, if any. */
  limit?: number;
}

/** One calendar month's full spending breakdown. */
export interface MonthlySpending {
  /** The month, as `YYYY-MM` in UTC (matches the UTC bucketing this module
   * uses throughout, so a caller never has to reconcile a different
   * timezone's idea of which month a transaction fell in). */
  month: string;
  total: number;
  categories: MonthlyCategorySpending[];
}

const UNCATEGORIZED = "Uncategorized";

/**
 * The UTC calendar month a timestamp falls in, as `YYYY-MM`.
 *
 * Deliberately UTC rather than the host's local timezone (issue #971): a
 * transaction timestamped at 2026-01-31T23:30:00 local time in a UTC+1
 * timezone is already 2026-02-01 in UTC, and bucketing by local time (e.g.
 * via `Date`'s plain, timezone-sensitive `getFullYear`/`getMonth`) would put
 * the same transaction in a different month depending on which machine, or
 * which viewer's browser, ran the calculation -- corrupting a total near a
 * month boundary for anyone not in the timezone the data happened to be
 * computed in. Every date operation in this module goes through the UTC
 * (`getUTC*`) accessors instead, with no local-timezone-sensitive call
 * anywhere in it.
 */
export function monthKeyUtc(isoTimestamp: string): string {
  const d = new Date(isoTimestamp);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1; // getUTCMonth() is 0-indexed.
  return `${year}-${String(month).padStart(2, "0")}`;
}

/**
 * Normalizes a transaction memo for category-keyword matching: lowercased,
 * with punctuation, hashtags, and non-letter/digit symbols (emoji in
 * particular) stripped out, whitespace collapsed to single spaces.
 *
 * A memo like `"🍔 Lunch! #food"`, matched verbatim-lowercased against a
 * keyword like `"lunch"`, fails: `"🍔 lunch! #food"` does not contain the
 * substring `"lunch"` surrounded the way a keyword match expects, since
 * neither the emoji nor the `#`/`!` punctuation is part of any real keyword
 * (issue #971). This strips anything that is not a letter, digit, or
 * internal whitespace, rather than only handling the specific hashtag/emoji
 * cases named in the issue: any other punctuation or symbol a memo might
 * contain is normalized the same way, for the same reason.
 */
export function normalizeMemoForMatching(memo: string): string {
  return memo
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The first `CategoryRule` whose keyword matches `memo`, or `null`. */
function matchCategory(memo: string | undefined, categories: CategoryRule[]): CategoryRule | null {
  if (!memo) return null;
  const normalized = normalizeMemoForMatching(memo);
  if (normalized === "") return null;
  return (
    categories.find((category) =>
      category.keywords.some((keyword) => normalized.includes(keyword.toLowerCase())),
    ) ?? null
  );
}

/**
 * Computes one month's total spending, split by `categories`.
 *
 * Only transactions whose UTC month (`monthKeyUtc`) matches `month` are
 * included, and only successful ones: a failed transaction's fee is
 * typically still charged on Stellar, but counting a failed payment toward
 * a spending category it never achieved would overstate what the category
 * actually bought.
 *
 * `feePaid` is always denominated in stroops, the network's native asset:
 * a Stellar transaction's fee is never paid in any other currency,
 * regardless of which asset a Payment operation inside it moves. Every
 * amount this function returns is in `outputCurrency`, converted from
 * stroops via `xlmToOutputCurrencyRate` once, up front, rather than per
 * transaction; a category's `limit`, set by the caller in `outputCurrency`,
 * can then be compared directly against its computed `amount` with no
 * further conversion.
 *
 * @param transactions - Every candidate transaction; filtered internally to
 *   `month` and `successful`.
 * @param month - The UTC calendar month to compute, as `YYYY-MM`.
 * @param categories - Keyword rules to assign each transaction's memo to a
 *   category; a transaction matching none falls into `"Uncategorized"`.
 * @param xlmToOutputCurrencyRate - Units of `outputCurrency` per whole XLM
 *   (e.g. `0.1` if 1 XLM = $0.10). Defaults to `1`, treating whole XLM as
 *   already being in `outputCurrency`, which is almost certainly not the
 *   intended rate for a real budget view; pass the real XLM price to get
 *   actual currency-converted totals. The default exists so a caller that
 *   only cares about the per-category/month grouping, not the currency
 *   conversion, can omit the argument rather than being forced to supply a
 *   rate just to call this function at all.
 * @param outputCurrency - Informational only; included on nothing in the
 *   return value, since every amount is already expressed in it by the
 *   time this returns. Accepted so a caller's rate and its intent stay
 *   self-documenting at the call site.
 */
export function calculateMonthlySpending(
  transactions: Transaction[],
  month: string,
  categories: CategoryRule[],
  xlmToOutputCurrencyRate = 1,
  outputCurrency = "USD",
): MonthlySpending {
  void outputCurrency; // Informational only; see the doc comment above.

  const rateDec = parseExactDecimal(xlmToOutputCurrencyRate);
  const stroopsScale = Math.round(Math.log10(STROOPS_PER_XLM));
  const categoryTotals = new Map<string, { amount: ExactDecimal; count: number }>();

  for (const tx of transactions) {
    if (!tx.successful) continue;
    if (monthKeyUtc(tx.createdAt) !== month) continue;

    const feeStroopsDec = parseExactDecimal(tx.feePaid ?? "0");
    const feeXlmDec: ExactDecimal = {
      value: feeStroopsDec.value,
      scale: feeStroopsDec.scale + stroopsScale,
    };
    const amountDec = mulExactDecimals(feeXlmDec, rateDec);

    const matched = matchCategory(tx.memo, categories);
    const categoryName = matched?.name ?? UNCATEGORIZED;

    const current = categoryTotals.get(categoryName) ?? {
      amount: ZERO_DECIMAL,
      count: 0,
    };
    current.amount = addExactDecimals(current.amount, amountDec);
    current.count += 1;
    categoryTotals.set(categoryName, current);
  }

  const categoryByName = new Map(categories.map((c) => [c.name, c]));
  const totalDec = [...categoryTotals.values()].reduce(
    (sum, item) => addExactDecimals(sum, item.amount),
    ZERO_DECIMAL,
  );
  const monthlyCategories: MonthlyCategorySpending[] = [...categoryTotals.entries()]
    .map(([name, values]) => ({
      category: name,
      amount: exactDecimalToNumber(values.amount),
      count: values.count,
      limit: categoryByName.get(name)?.limit,
    }))
    .sort((a, b) => b.amount - a.amount);

  return {
    month,
    total: exactDecimalToNumber(totalDec),
    categories: monthlyCategories,
  };
}

/**
 * Format an ISO timestamp as a calendar date in UTC ("Jan 1, 2026"). Always
 * UTC so the output never shifts a day for users west of Greenwich.
 */
export function formatUtcDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}

/** Convert an XLM amount to USD at `rate` (USD per 1 XLM), rounded to cents. */
export function convertXlmToUsd(xlm: number, rate: number): number {
  if (!Number.isFinite(xlm) || !Number.isFinite(rate) || xlm < 0 || rate < 0) return 0;
  const product = mulExactDecimals(parseExactDecimal(xlm), parseExactDecimal(rate));
  return exactDecimalToNumber(roundExactDecimal(product, 2));
}
