import type { AccountSeriesPoint } from "./balanceHistory";

export interface DatedAmount {
  date: string; // YYYY-MM-DD
  amount: number;
}

export interface MonthValue {
  /** Snapshot the month is measured from: the last one before it, or the first ever recorded. */
  from: AccountSeriesPoint;
  to: AccountSeriesPoint;
  /** True when recording began partway through this month, so it covers only part of it. */
  partial: boolean;
  /** to − from. Always equals earned + price + moved. */
  change: number;
  /** Realized sales, options, dividends and interest. */
  earned: number;
  /** Deposits, withdrawals and shares transferred. */
  moved: number;
  /** True when some of `moved` was inferred from a jump rather than recorded by the broker. */
  movedEstimated: boolean;
  /** What's left: the change in price of whatever was held, open options included. */
  price: number;
}

/**
 * Schwab transfers don't reach the app, so a move bigger than the market could cause counts as
 * money moved. TQQQ has never moved this much in a day.
 */
const TRANSFER_JUMP = 0.4;

/** Money moved in or out across a run of snapshots (oldest first): what the broker recorded, plus jumps too big to be prices. */
export function moneyMoved(
  points: AccountSeriesPoint[],
  transfers: DatedAmount[],
): { moved: number; movedEstimated: boolean } {
  let moved = 0;
  let movedEstimated = false;
  for (let i = 1; i < points.length; i++) {
    const [prev, cur] = [points[i - 1], points[i]];
    const recorded = transfers
      .filter((t) => t.date > prev.date && t.date <= cur.date)
      .reduce((s, t) => s + t.amount, 0);
    const rest = cur.value - prev.value - recorded;
    moved += recorded;
    if (prev.value > 0 && Math.abs(rest) > prev.value * TRANSFER_JUMP) {
      moved += rest;
      movedEstimated = true;
    }
  }
  return { moved, movedEstimated };
}

/** Split one month's change in account value into earned, moved and price. Null without two snapshots. */
export function monthValue(
  series: AccountSeriesPoint[], // oldest first
  month: string, // YYYY-MM
  income: DatedAmount[],
  transfers: DatedAmount[],
): MonthValue | null {
  const inMonth = series.filter((p) => p.date.slice(0, 7) === month);
  const before = series.filter((p) => p.date.slice(0, 7) < month).at(-1);
  const points = before ? [before, ...inMonth] : inMonth;
  const from = points[0];
  const to = points.at(-1);
  if (inMonth.length === 0 || !from || !to || from === to) return null;

  const { moved, movedEstimated } = moneyMoved(points, transfers);

  const earned = income
    .filter((e) => e.date.slice(0, 7) === month && (before || e.date > from.date))
    .reduce((s, e) => s + e.amount, 0);
  const change = to.value - from.value;
  return { from, to, partial: !before, change, earned, moved, movedEstimated, price: change - moved - earned };
}
