/**
 * Unified daily action queue: aggregates short-option exit signals, near-spot
 * ladder buys/sells into one ordered checklist so the
 * dashboard answers "what do I need to do today?" without visiting three
 * separate pages. Pure — the UI layer supplies already-fetched data and maps
 * `kind` to an icon/href.
 */

import { fmtMoney } from "./format";
import { matchOrder, type Level } from "./levels";
import type { OptionPosition } from "./schwab/parse";
import type { WorkingOrder } from "./schwab/parse";

export type QueueSource = "options" | "ladder";

export type QueueActionKind =
  | "option-close-profit"
  | "ladder-buy-due"
  | "ladder-sell-due";

export interface QueueAction {
  kind: QueueActionKind;
  source: QueueSource;
  priority: number;
  /** Days until this step is due (0 = act now). */
  daysAway: number;
  title: string;
  /** Holds the amounts, so privacy mode can hide it whole. */
  detail: string;
  color: string;
  href: string;
}

/** Close at 50–65% of max profit captured. */
export const OPTION_PROFIT_CAPTURE_PCT = 0.5;

/**
 * Exit-mechanics signal for the short TQQQ option book (covered calls / CSPs).
 * These are tied to ladder levels and mostly get held to expiration or
 * assignment by design — so this only flags the profit-take line, not a DTE
 * management window.
 */
export function optionQueueActions(shortOptions: OptionPosition[]): QueueAction[] {
  const actions: QueueAction[] = [];
  for (const pos of shortOptions) {
    if (pos.shortQty <= 0) continue;
    const credit = pos.averagePrice * pos.shortQty * 100;
    const costToClose = Math.abs(pos.marketValue);
    const capturedPct = credit > 0 ? (credit - costToClose) / credit : 0;
    const label = `${pos.underlyingSymbol} $${pos.strike} ${pos.putCall === "PUT" ? "put" : "call"}`;

    if (capturedPct >= OPTION_PROFIT_CAPTURE_PCT) {
      actions.push({
        kind: "option-close-profit",
        source: "options",
        priority: 1,
        daysAway: 0,
        title: `${label} — ${(capturedPct * 100).toFixed(0)}% captured, close & redeploy`,
        detail: `Credit ${fmtMoney(credit, false, 0)}, cost to close ${fmtMoney(costToClose, false, 0)}. Past the 50% capture line — diminishing theta from here isn't worth the remaining gamma risk.`,
        color: "teal",
        href: "/options",
      });
    }
  }
  return actions;
}

/** How close (as a fraction of price) a level counts as "near spot" / actionable now. */
const LADDER_NEAR_PCT = 0.02;
/**
 * Flag ladder buy/sell levels within LADDER_NEAR_PCT of the current price that
 * don't already have a matching working order — i.e., a rung the ladder
 * should be acting on that isn't queued at the broker yet.
 */
export function ladderQueueActions(
  levels: Level[],
  ownedLevelIndices: Set<number>,
  currentPrice: number,
  workingOrders: WorkingOrder[],
): QueueAction[] {
  if (currentPrice <= 0) return [];
  const actions: QueueAction[] = [];
  const band = currentPrice * LADDER_NEAR_PCT;
  // The same matching the working orders page uses, so the two never disagree
  const covered = new Set(
    workingOrders.map((o) => `${o.side}-${levels[matchOrder(levels, o.side, o.shares, o.limitPrice)]?.n}`),
  );

  for (const level of levels) {
    const owned = ownedLevelIndices.has(level.n);
    if (!owned && Math.abs(level.buyPrice - currentPrice) <= band && level.buyPrice >= currentPrice - band) {
      if (!covered.has(`BUY-${level.n}`)) {
        actions.push({
          kind: "ladder-buy-due",
          source: "ladder",
          priority: 3,
          daysAway: 0,
          title: `Ladder buy due — level ${level.n}`,
          detail: `${level.shares} sh at $${level.buyPrice.toFixed(2)} — ${level.buyPrice > currentPrice ? "above the current price, so it would fill right away" : "no matching working order found"}.`,
          color: "teal",
          href: "/working-orders",
        });
      }
    }
    if (owned && Math.abs(level.sellPrice - currentPrice) <= band) {
      if (!covered.has(`SELL-${level.n}`)) {
        actions.push({
          kind: "ladder-sell-due",
          source: "ladder",
          priority: 3,
          daysAway: 0,
          title: `Ladder sell due — level ${level.n}`,
          detail: `${level.shares} sh at $${level.sellPrice.toFixed(2)} — no matching working order found.`,
          color: "teal",
          href: "/working-orders",
        });
      }
    }
  }
  return actions;
}

/** Merge and sort all sources into one chronological, urgency-tiebroken queue. */
export function buildActionQueue(...groups: QueueAction[][]): QueueAction[] {
  return groups.flat().sort((a, b) => a.daysAway - b.daysAway || a.priority - b.priority);
}
