/**
 * Staking library — pure types, calculation utilities, and mock data.
 *
 * All functions are side-effect-free so they can be tested in isolation.
 * No direct blockchain logic lives here — everything is wired through
 * the SorokitClient staking namespace at runtime.
 */

// ─── Types ────────────────────────────────────────────────────────────────────

/** On-chain staking network (e.g. Stellar validator set) */
export type StakingNetwork = "mainnet" | "testnet";

/** Status reported by the validator */
export type ValidatorStatus = "active" | "jailed" | "inactive";

/** A single validator in the registry */
export interface Validator {
  /** Unique validator identifier (e.g. public key or node ID) */
  id: string;
  /** Human-readable name */
  name: string;
  /** URL of the validator's logo image */
  logoUrl?: string;
  /** Commission rate as a percentage 0–100 */
  commissionPct: number;
  /** Annualised percentage yield offered to delegators */
  apyPct: number;
  /**
   * Nominal (simple, non-compounded) annual reward rate as a percentage. Set
   * this when the upstream source reports an APR: the displayed APY is then
   * derived from it with compounding, and `apyPct` is ignored.
   */
  aprPct?: number;
  /** Reward periods per year used to compound `aprPct`. Defaults to daily. */
  compoundingPeriodsPerYear?: number;
  /** Historical uptime as a percentage 0–100 */
  uptimePct: number;
  /**
   * Total uptime checks (pings) recorded for this validator. A newly
   * registered validator has 0, in which case uptime cannot be computed yet.
   */
  pingCount?: number;
  /** Number of recorded pings that succeeded. Used with `pingCount`. */
  successfulPings?: number;
  /** Total amount staked with this validator (in XLM) */
  totalStaked: string;
  /** Number of unique delegators */
  delegatorCount: number;
  /** Current operational status */
  status: ValidatorStatus;
  /** Rank by total stake (lower = larger) */
  rank: number;
  /** Validator's self-bond amount (in XLM) */
  selfBond: string;
  /** Optional website URL */
  website?: string;
  /** Optional description */
  description?: string;
}

/** A user's delegation to a specific validator */
export interface Delegation {
  /** Matches Validator.id */
  validatorId: string;
  /** Delegated amount in XLM */
  amount: string;
  /** Pending (not-yet-claimable) reward in XLM */
  pendingReward: string;
  /** Claimable reward in XLM */
  claimableReward: string;
  /** ISO-8601 timestamp of the most recent delegation change */
  delegatedAt: string;
  /** Unbonding amount (XLM), if an undelegation is in progress */
  unbondingAmount?: string;
  /** ISO-8601 timestamp when unbonding completes */
  unbondingEndsAt?: string;
}

/** A single reward payout event */
export interface RewardEvent {
  id: string;
  /** ISO-8601 date (YYYY-MM-DD) */
  date: string;
  /** Amount earned in XLM */
  amount: string;
  /** Validator that generated the reward */
  validatorId: string;
  /** Transaction hash for the payout */
  txHash?: string;
  /** Historical XLM price in USD at the time of distribution */
  priceUsd?: number;
  /** Estimated USD value of the reward at the time of distribution */
  usdValue?: number;
}

/** Aggregated daily reward bucket for the history chart */
export interface DailyReward {
  /** ISO date string YYYY-MM-DD */
  date: string;
  /** Total XLM earned across all validators that day */
  totalXlm: number;
}

/** Pending reward schedule entry */
export interface RewardScheduleEntry {
  /** Estimated ISO-8601 date */
  estimatedDate: string;
  /** Estimated XLM amount */
  estimatedAmount: string;
  /** Associated validator */
  validatorId: string;
}

/** Claim result returned after a successful on-chain claim */
export interface ClaimResult {
  txHash: string;
  amount: string;
  validatorId: string;
  claimedAt: string;
}

/** Delegation change request (adjust/undelegate) */
export interface DelegationChangeRequest {
  validatorId: string;
  /** "delegate" increases; "undelegate" decreases */
  type: "delegate" | "undelegate";
  /** Amount to add or remove in XLM */
  amount: string;
}

/** Result of a delegation change */
export interface DelegationChangeResult {
  txHash: string;
  validatorId: string;
  type: "delegate" | "undelegate";
  amount: string;
  completedAt: string;
}

// ─── Sort / filter ────────────────────────────────────────────────────────────

export type ValidatorSortField = "apy" | "commission" | "uptime" | "totalStaked" | "rank";
export type SortDirection = "asc" | "desc";

export interface ValidatorFilter {
  query: string;
  minApy?: number;
  maxCommission?: number;
  minUptime?: number;
  status?: ValidatorStatus | "all";
  sortField: ValidatorSortField;
  sortDirection: SortDirection;
}

// ─── Constants ────────────────────────────────────────────────────────────────

/** Delegation change fee estimate in stroops (100 = 0.00001 XLM base fee) */
export const DELEGATION_BASE_FEE_STROOPS = 100;

/** Stroops per XLM */
export const STROOPS_PER_XLM = 10_000_000;

/** Minimum delegation amount in XLM */
export const MIN_DELEGATION_XLM = 1;

/** Number of days shown in the reward history */
export const REWARD_HISTORY_DAYS = 30;

/** Reward periods per year when none is given: rewards compound daily. */
export const DEFAULT_COMPOUNDING_PERIODS = 365;

/** Default baseline XLM price in USD for historical fiat estimation */
export const DEFAULT_XLM_PRICE_USD = 0.11;

// ─── Pure utility functions ───────────────────────────────────────────────────

/**
 * Sum all delegated amounts (in XLM) across a delegation list.
 */
export function totalDelegatedXlm(delegations: Delegation[]): number {
  return delegations.reduce((sum, d) => sum + parseFloat(d.amount), 0);
}

/**
 * Sum all claimable rewards across delegations.
 */
export function totalClaimableXlm(delegations: Delegation[]): number {
  return delegations.reduce((sum, d) => sum + parseFloat(d.claimableReward), 0);
}

/**
 * Sum all pending (not yet claimable) rewards.
 */
export function totalPendingXlm(delegations: Delegation[]): number {
  return delegations.reduce((sum, d) => sum + parseFloat(d.pendingReward), 0);
}

/**
 * Estimate the delegation change fee in XLM from a stroops base fee.
 */
export function estimateDelegationFeeXlm(baseFeeStroops = DELEGATION_BASE_FEE_STROOPS): number {
  return baseFeeStroops / STROOPS_PER_XLM;
}

/**
 * Format a number as XLM with up to `decimals` decimal places.
 */
export function formatXlm(value: number | string, decimals = 4): string {
  const num = typeof value === "string" ? parseFloat(value) : value;
  if (!isFinite(num)) return "0 XLM";
  return `${num.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  })} XLM`;
}

/**
 * Convert a nominal annual rate (APR, %) into the effective annual yield
 * (APY, %) once rewards are restaked every period:
 * `APY = (1 + periodicRate)^periods - 1`, where `periodicRate = APR / periods`.
 *
 * A 10% APR compounded daily is a 10.5156% APY. Returns 0 for a rate that is
 * not a positive finite number or a period count below 1.
 */
export function calculateApyPct(
  aprPct: number,
  periodsPerYear = DEFAULT_COMPOUNDING_PERIODS,
): number {
  if (!Number.isFinite(aprPct) || aprPct <= 0) return 0;
  if (!Number.isFinite(periodsPerYear) || periodsPerYear < 1) return 0;
  const periodicRate = aprPct / 100 / periodsPerYear;
  return ((1 + periodicRate) ** periodsPerYear - 1) * 100;
}

/**
 * The APY to show for a validator: compounded from `aprPct` when the validator
 * reports a nominal rate, otherwise its already-annualised `apyPct`.
 */
export function resolveValidatorApyPct(
  validator: Pick<Validator, "apyPct" | "aprPct" | "compoundingPeriodsPerYear">,
): number {
  if (validator.aprPct === undefined) return validator.apyPct;
  return calculateApyPct(validator.aprPct, validator.compoundingPeriodsPerYear);
}

/**
 * Reward earned on `principal` after `days` at a given APY. An APY already
 * includes compounding, so the matching daily rate is `(1 + APY)^(1/365) - 1`
 * rather than `APY / 365`; a full 365 days returns exactly the quoted APY.
 */
export function projectCompoundedReward(
  principal: number,
  apyPct: number,
  days: number,
): number {
  if (![principal, apyPct, days].every((n) => Number.isFinite(n) && n > 0)) return 0;
  return principal * ((1 + apyPct / 100) ** (days / 365) - 1);
}

/**
 * Resolve a validator's uptime percentage, or `null` when there is no data to
 * base it on yet — a newly registered validator with 0 recorded pings, or an
 * upstream value that isn't a finite number. Never returns NaN, so callers
 * can't end up rendering "NaN%".
 */
export function computeUptimePct(
  validator: Pick<Validator, "uptimePct" | "pingCount" | "successfulPings">,
): number | null {
  const { uptimePct, pingCount, successfulPings } = validator;
  if (pingCount !== undefined) {
    if (!Number.isFinite(pingCount) || pingCount <= 0) return null;
    if (successfulPings !== undefined && Number.isFinite(successfulPings)) {
      const pct = (successfulPings / pingCount) * 100;
      return Math.min(100, Math.max(0, pct));
    }
  }
  return Number.isFinite(uptimePct) ? uptimePct : null;
}

/**
 * Format a percentage value to one decimal place.
 */
export function formatPct(value: number): string {
  return `${value.toFixed(1)}%`;
}

/**
 * Aggregate raw reward events into daily buckets over the last `days` days.
 * Entries are sorted ascending by date.
 */
export function aggregateDailyRewards(
  events: RewardEvent[],
  days = REWARD_HISTORY_DAYS,
): DailyReward[] {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  cutoff.setHours(0, 0, 0, 0);

  const buckets: Record<string, number> = {};

  for (const event of events) {
    const d = new Date(event.date);
    if (d < cutoff) continue;
    const key = event.date.slice(0, 10);
    buckets[key] = (buckets[key] ?? 0) + parseFloat(event.amount);
  }

  return Object.entries(buckets)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, totalXlm]) => ({ date, totalXlm }));
}

/**
 * Total XLM earned over a DailyReward series.
 */
export function totalRewardHistoryXlm(history: DailyReward[]): number {
  return history.reduce((s, d) => s + d.totalXlm, 0);
}

/**
 * Deterministically estimate the historical XLM price in USD for a given date.
 * Uses a mild sinusoidal curve around `DEFAULT_XLM_PRICE_USD` when no explicit
 * price feed is provided.
 */
export function estimateHistoricalXlmPriceUsd(dateStr: string): number {
  const time = new Date(dateStr).getTime();
  if (Number.isNaN(time)) return DEFAULT_XLM_PRICE_USD;
  const dayIndex = Math.floor(time / 86_400_000);
  const variance = Math.sin(dayIndex * 0.45) * 0.015;
  return Number((DEFAULT_XLM_PRICE_USD + variance).toFixed(4));
}

/**
 * Estimate the historical USD value of a reward event at the time of distribution.
 */
export function estimateRewardUsdValue(event: RewardEvent): {
  priceUsd: number;
  usdValue: number;
} {
  const amount = parseFloat(event.amount);
  const validAmount = Number.isFinite(amount) ? amount : 0;
  const priceUsd =
    event.priceUsd != null && Number.isFinite(event.priceUsd)
      ? event.priceUsd
      : estimateHistoricalXlmPriceUsd(event.date);
  const usdValue =
    event.usdValue != null && Number.isFinite(event.usdValue)
      ? event.usdValue
      : Number((validAmount * priceUsd).toFixed(4));
  return { priceUsd, usdValue };
}

/**
 * Filter and sort validators based on a ValidatorFilter.
 */
export function filterValidators(
  validators: Validator[],
  filter: ValidatorFilter,
): Validator[] {
  const q = filter.query.toLowerCase().trim();

  let result = validators.filter((v) => {
    if (q && !v.name.toLowerCase().includes(q) && !v.id.toLowerCase().includes(q)) {
      return false;
    }
    if (filter.minApy != null && resolveValidatorApyPct(v) < filter.minApy) return false;
    if (filter.maxCommission != null && v.commissionPct > filter.maxCommission) return false;
    if (filter.minUptime != null && v.uptimePct < filter.minUptime) return false;
    if (filter.status && filter.status !== "all" && v.status !== filter.status) return false;
    return true;
  });

  result = [...result].sort((a, b) => {
    let cmp = 0;
    switch (filter.sortField) {
      case "apy":
        cmp = resolveValidatorApyPct(a) - resolveValidatorApyPct(b);
        break;
      case "commission":
        cmp = a.commissionPct - b.commissionPct;
        break;
      case "uptime":
        cmp = a.uptimePct - b.uptimePct;
        break;
      case "totalStaked":
        cmp = parseFloat(a.totalStaked) - parseFloat(b.totalStaked);
        break;
      case "rank":
        cmp = a.rank - b.rank;
        break;
    }
    return filter.sortDirection === "desc" ? -cmp : cmp;
  });

  return result;
}

/**
 * Build the default filter state.
 */
export function createDefaultFilter(): ValidatorFilter {
  return {
    query: "",
    minApy: undefined,
    maxCommission: undefined,
    minUptime: undefined,
    status: "all",
    sortField: "apy",
    sortDirection: "desc",
  };
}

/**
 * Validate a delegation amount string.
 * Returns an error message, or null if valid.
 */
export function validateDelegationAmount(
  raw: string,
  availableXlm: number,
  type: "delegate" | "undelegate",
  currentDelegation = 0,
): string | null {
  const val = parseFloat(raw);
  if (!raw || isNaN(val)) return "Enter an amount";
  if (val <= 0) return "Amount must be greater than zero";
  if (val < MIN_DELEGATION_XLM) return `Minimum is ${MIN_DELEGATION_XLM} XLM`;
  if (type === "delegate" && val > availableXlm) return "Insufficient balance";
  if (type === "undelegate" && val > currentDelegation) return "Exceeds delegated amount";
  return null;
}

// ─── Mock data ────────────────────────────────────────────────────────────────

/** Deterministic stub validators for UI development and testing. */
export const MOCK_VALIDATORS: Validator[] = [
  {
    id: "VALIDATOR_ALPHA",
    name: "Alpha Staking",
    logoUrl: "https://api.dicebear.com/7.x/identicon/svg?seed=alpha",
    commissionPct: 5,
    apyPct: 8.4,
    uptimePct: 99.95,
    totalStaked: "12500000",
    delegatorCount: 842,
    status: "active",
    rank: 1,
    selfBond: "250000",
    website: "https://alpha-staking.example",
    description: "Top-tier validator with 5 years of uptime excellence.",
  },
  {
    id: "VALIDATOR_BETA",
    name: "Beta Nodes",
    logoUrl: "https://api.dicebear.com/7.x/identicon/svg?seed=beta",
    commissionPct: 8,
    apyPct: 7.9,
    uptimePct: 99.80,
    totalStaked: "9800000",
    delegatorCount: 631,
    status: "active",
    rank: 2,
    selfBond: "180000",
    website: "https://betanodes.example",
    description: "Enterprise-grade infrastructure based in three data centres.",
  },
  {
    id: "VALIDATOR_GAMMA",
    name: "Gamma Validator",
    logoUrl: "https://api.dicebear.com/7.x/identicon/svg?seed=gamma",
    commissionPct: 3,
    apyPct: 9.1,
    uptimePct: 99.50,
    totalStaked: "7200000",
    delegatorCount: 412,
    status: "active",
    rank: 3,
    selfBond: "100000",
    description: "Community-run validator with the lowest commission on the network.",
  },
  {
    id: "VALIDATOR_DELTA",
    name: "Delta Infrastructure",
    logoUrl: "https://api.dicebear.com/7.x/identicon/svg?seed=delta",
    commissionPct: 10,
    apyPct: 7.2,
    uptimePct: 98.90,
    totalStaked: "5500000",
    delegatorCount: 289,
    status: "active",
    rank: 4,
    selfBond: "75000",
    description: "Institutional validator serving custodians and funds.",
  },
  {
    id: "VALIDATOR_EPSILON",
    name: "Epsilon Network",
    logoUrl: "https://api.dicebear.com/7.x/identicon/svg?seed=epsilon",
    commissionPct: 12,
    apyPct: 6.8,
    uptimePct: 97.20,
    totalStaked: "3100000",
    delegatorCount: 155,
    status: "active",
    rank: 5,
    selfBond: "40000",
  },
  {
    id: "VALIDATOR_ZETA",
    name: "Zeta Node (Jailed)",
    logoUrl: "https://api.dicebear.com/7.x/identicon/svg?seed=zeta",
    commissionPct: 7,
    apyPct: 0,
    uptimePct: 72.00,
    totalStaked: "800000",
    delegatorCount: 44,
    status: "jailed",
    rank: 6,
    selfBond: "10000",
    description: "Currently jailed due to downtime. Avoid delegating.",
  },
];

/** Stub delegations for the connected wallet. */
export const MOCK_DELEGATIONS: Delegation[] = [
  {
    validatorId: "VALIDATOR_ALPHA",
    amount: "5000",
    pendingReward: "3.4210",
    claimableReward: "12.8750",
    delegatedAt: "2024-11-15T10:30:00Z",
  },
  {
    validatorId: "VALIDATOR_GAMMA",
    amount: "2500",
    pendingReward: "1.9800",
    claimableReward: "6.1200",
    delegatedAt: "2024-12-01T08:00:00Z",
  },
  {
    validatorId: "VALIDATOR_DELTA",
    amount: "1000",
    pendingReward: "0.6100",
    claimableReward: "2.4300",
    delegatedAt: "2025-01-10T14:15:00Z",
    unbondingAmount: "500",
    unbondingEndsAt: "2025-02-10T14:15:00Z",
  },
];

/** Generate stub reward event history for the last 30 days. */
export function generateMockRewardHistory(): RewardEvent[] {
  const events: RewardEvent[] = [];
  const validatorIds = ["VALIDATOR_ALPHA", "VALIDATOR_GAMMA", "VALIDATOR_DELTA"];
  const amounts = [0.18, 0.09, 0.035];
  const now = new Date();

  for (let i = REWARD_HISTORY_DAYS - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const dateStr = d.toISOString().slice(0, 10);

    validatorIds.forEach((vid, idx) => {
      // Simulate small daily variance (±10%)
      const base = amounts[idx];
      const jitter = base * 0.1 * (Math.sin(i * idx + 1) * 0.5 + 0.5);
      const amount = (base + jitter).toFixed(6);
      const priceUsd = estimateHistoricalXlmPriceUsd(dateStr);
      const usdValue = Number((parseFloat(amount) * priceUsd).toFixed(4));
      events.push({
        id: `reward-${dateStr}-${vid}`,
        date: dateStr,
        amount,
        validatorId: vid,
        priceUsd,
        usdValue,
      });
    });
  }

  return events;
}

/** Stub reward schedule (next 7 days of estimated payouts). */
export const MOCK_REWARD_SCHEDULE: RewardScheduleEntry[] = [
  {
    estimatedDate: (() => {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      return d.toISOString().slice(0, 10);
    })(),
    estimatedAmount: "0.42",
    validatorId: "VALIDATOR_ALPHA",
  },
  {
    estimatedDate: (() => {
      const d = new Date();
      d.setDate(d.getDate() + 2);
      return d.toISOString().slice(0, 10);
    })(),
    estimatedAmount: "0.20",
    validatorId: "VALIDATOR_GAMMA",
  },
  {
    estimatedDate: (() => {
      const d = new Date();
      d.setDate(d.getDate() + 3);
      return d.toISOString().slice(0, 10);
    })(),
    estimatedAmount: "0.08",
    validatorId: "VALIDATOR_DELTA",
  },
];
