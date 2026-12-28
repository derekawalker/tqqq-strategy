import type { AccountSettings } from "./accounts";

export interface Level {
  n: number;
  buyPrice: number;
  sellPrice: number;
  shares: number;
  cost: number;
  purchased: boolean;
}

/**
 * Match an order or fill to a level by share count. Returns -1 if no level has that
 * share count. When multiple levels share the same count, price is the tiebreaker —
 * against the side's own price (buys vs buyPrice, sells vs sellPrice). With a small
 * sell percentage a level's sell lands almost exactly on the next-higher level's buy,
 * so comparing against both prices would hand one level's sells to its neighbour.
 */
export function matchLevel(levels: Level[], side: "BUY" | "SELL", shares: number, price: number): number {
  let best = -1;
  let bestDiff = Infinity;
  for (let i = 0; i < levels.length; i++) {
    if (levels[i].shares !== shares) continue;
    const diff = Math.abs((side === "BUY" ? levels[i].buyPrice : levels[i].sellPrice) - price);
    if (diff < bestDiff) {
      best = i;
      bestDiff = diff;
    }
  }
  return best;
}

/** Order limits are the level's price rounded to the cent; allow a cent of slack. */
const ORDER_PRICE_TOLERANCE = 0.011;

/** How many level steps an off-grid order may sit from the level its share count names. */
const MAX_SHARE_MATCH_STEPS = 3;

/**
 * Match by price first, then share count. An order resting at a level's own price belongs to
 * that level whatever its size: changing the starting cash resizes every level but leaves
 * prices alone, so orders placed before the change carry the old share counts (which may
 * even equal some other level's new count). Only when no level sits at the order's price,
 * e.g. after re-anchoring the grid, does the share count decide.
 */
function matchPriceThenShares(levels: Level[], side: "BUY" | "SELL", shares: number, price: number): number {
  let best = -1;
  let bestDiff = ORDER_PRICE_TOLERANCE;
  for (let i = 0; i < levels.length; i++) {
    const diff = Math.abs((side === "BUY" ? levels[i].buyPrice : levels[i].sellPrice) - price);
    if (diff < bestDiff) {
      best = i;
      bestDiff = diff;
    }
  }
  return best !== -1 ? best : matchLevel(levels, side, shares, price);
}

/**
 * Match a working order to its level, or -1. Unlike a fill, an open order says exactly where
 * it will execute, so a share-count match far from its price is a coincidence: accepting it
 * would put a $53 order on a $30 level and drag the "next level" row down with it.
 */
export function matchOrder(levels: Level[], side: "BUY" | "SELL", shares: number, price: number): number {
  const idx = matchPriceThenShares(levels, side, shares, price);
  if (idx === -1 || levels.length < 2) return idx;
  const step = levels[0].buyPrice - levels[1].buyPrice;
  const levelPrice = side === "BUY" ? levels[idx].buyPrice : levels[idx].sellPrice;
  return Math.abs(levelPrice - price) <= step * MAX_SHARE_MATCH_STEPS ? idx : -1;
}

/**
 * The level the current price sits in: the one with the highest buy price at or
 * below `price`. Buy prices step by 1% of the initial lot price but each sell is only
 * sellPercentage above its own (lower) buy, so [buy, sell] bands leave gaps deeper in
 * the ladder — using the next level's buy as the upper bound covers them. Returns -1
 * when the price is below the whole ladder.
 */
export function levelForPrice(levels: Level[], price: number): number {
  for (let i = 0; i < levels.length; i++) {
    if (price >= levels[i].buyPrice) return i;
  }
  return -1;
}

export interface LevelOrderCounts {
  /** Counts keyed by level index for orders that matched a level. */
  byLevel: Map<number, { buys: number; sells: number }>;
  /** Counts keyed by share count for orders that matched no level. */
  unmatched: Map<number, { buys: number; sells: number }>;
  /** Order share counts that differ from their level's, keyed by level index. */
  offSize: Map<number, Set<number>>;
}

/**
 * Bucket working orders per level. Each order is assigned to exactly one level —
 * see matchOrder — so two levels that happen to share a share count don't
 * both claim the same order.
 */
export function countOrdersByLevel(
  levels: Level[],
  orders: { side: "BUY" | "SELL"; shares: number; limitPrice: number }[],
): LevelOrderCounts {
  const byLevel = new Map<number, { buys: number; sells: number }>();
  const unmatched = new Map<number, { buys: number; sells: number }>();
  const offSize = new Map<number, Set<number>>();
  for (const o of orders) {
    const idx = matchOrder(levels, o.side, o.shares, o.limitPrice);
    if (idx !== -1 && levels[idx].shares !== o.shares) {
      offSize.set(idx, (offSize.get(idx) ?? new Set<number>()).add(o.shares));
    }
    const map = idx === -1 ? unmatched : byLevel;
    const key = idx === -1 ? o.shares : idx;
    const c = map.get(key) ?? { buys: 0, sells: 0 };
    if (o.side === "BUY") c.buys++;
    else c.sells++;
    map.set(key, c);
  }
  return { byLevel, unmatched, offSize };
}

export interface FillOrder {
  side: "BUY" | "SELL";
  shares: number;
  fillPrice: number;
  limitPrice?: number;
}

/**
 * Match a fill to its level. Prefers the order's limit price, which is the level's own
 * price: a limit that fills with price improvement (a gap through several levels at the
 * open) can execute nearer a neighbouring level with the same share count. Price comes
 * before share count (see matchPriceThenShares) so lots bought before a starting-cash change stay on
 * the level they were bought at instead of jumping to a deeper one with that share count.
 */
export function matchFill(levels: Level[], o: FillOrder): number {
  return matchPriceThenShares(levels, o.side, o.shares, o.limitPrice ?? o.fillPrice);
}

/** Side of the most recent fill on each level. `orders` must be sorted newest first. */
function lastFillSides(levels: Level[], orders: FillOrder[]): Map<number, "BUY" | "SELL"> {
  const lastFillSide = new Map<number, "BUY" | "SELL">();
  for (const o of orders) {
    const idx = matchFill(levels, o);
    if (idx !== -1 && !lastFillSide.has(idx)) lastFillSide.set(idx, o.side);
  }
  return lastFillSide;
}

/**
 * Given a list of fills (sorted newest first) and computed levels, returns the
 * current level index (highest owned level), or -1 if nothing is owned.
 */
export function computeCurrentLevel(levels: Level[], orders: FillOrder[]): number {
  const lastFillSide = lastFillSides(levels, orders);

  const ownedIndices = new Set(
    [...lastFillSide.entries()].filter(([, side]) => side === "BUY").map(([i]) => i)
  );

  let currentLevel = ownedIndices.size > 0 ? Math.max(...ownedIndices) : -1;

  for (const o of orders) {
    if (o.side !== "SELL") continue;
    const idx = matchFill(levels, o);
    if (idx === -1) continue;
    if (lastFillSide.get(idx) !== "SELL") continue;
    if (currentLevel >= idx) currentLevel = idx - 1;
    break;
  }

  return currentLevel;
}

export function computeLevels(
  levelStartingCash: number,
  initialLotPrice: number,
  sellPercentage: number, // e.g. 5 for 5%
  reductionFactor: number
): Level[] {
  const R = reductionFactor;
  const K = (1 - R) / (1 - Math.pow(R, 88));

  return Array.from({ length: 88 }, (_, n) => {
    const buyPrice = initialLotPrice * (1 - 0.01 * n);
    const allocated = levelStartingCash * K * Math.pow(R, n);
    const shares = Math.round(allocated / buyPrice);
    const cost = shares * buyPrice;
    const sellPrice = buyPrice * (1 + sellPercentage / 100);
    return { n, buyPrice, sellPrice, shares, cost, purchased: false };
  });
}

export interface LevelsSummary {
  levels: Level[];
  currentLevel: number;
  /** Levels whose most recent fill was a buy, down to the current level. */
  ownedLevels: Level[];
}

/**
 * An account's ladder and what it holds, from its settings and its own fills (newest first).
 * Null when the ladder isn't configured, or is configured so small every level rounds to 0 shares.
 */
export function summarizeLevels(
  s: Pick<
    AccountSettings,
    "levelStartingCash" | "initialLotPrice" | "sellPercentage" | "reductionFactor" | "levelResetDate"
  >,
  fills: (FillOrder & { time: string })[],
): LevelsSummary | null {
  if (!s.levelStartingCash || !s.initialLotPrice || !s.sellPercentage || !s.reductionFactor) return null;
  const levels = computeLevels(s.levelStartingCash, s.initialLotPrice, s.sellPercentage, s.reductionFactor);
  if (levels.every((l) => l.shares === 0)) return null;

  const resetDate = s.levelResetDate;
  const relevant = resetDate ? fills.filter((o) => new Date(o.time) >= resetDate) : fills;
  const currentLevel = computeCurrentLevel(levels, relevant);
  const sides = lastFillSides(levels, relevant);
  const ownedLevels = levels.filter((_, i) => sides.get(i) === "BUY" && i <= currentLevel);
  return { levels, currentLevel, ownedLevels };
}

/** The level a fill belongs to, or null if none matches or it predates the current grid. */
export function levelOfFill(levels: Level[], resetDate: Date | null, fill: FillOrder & { time: string }): number | null {
  if (resetDate && new Date(fill.time) < resetDate) return null;
  const idx = matchFill(levels, fill);
  return idx === -1 ? null : levels[idx].n;
}

/** Shares held if every level down to each one is owned, by level index. */
export function cumulativeShares(levels: Level[]): number[] {
  let total = 0;
  return levels.map((l) => (total += l.shares));
}

/** Cost of the levels waiting on an open buy order: each unowned level once, even with duplicates. */
export function pendingBuyCost(
  { levels, ownedLevels }: LevelsSummary,
  workingOrders: { side: "BUY" | "SELL"; shares: number; limitPrice: number }[],
): number {
  const owned = new Set(ownedLevels.map((l) => l.n));
  const pending = new Set<number>();
  for (const o of workingOrders) {
    if (o.side !== "BUY") continue;
    const idx = matchOrder(levels, "BUY", o.shares, o.limitPrice);
    if (idx !== -1 && !owned.has(idx)) pending.add(idx);
  }
  return [...pending].reduce((sum, i) => sum + levels[i].cost, 0);
}

/** Dollars the next grid's level-0 buy sits above the old level-0 sell. */
export const NEXT_GRID_OFFSET = 0.1;

/**
 * Level 0 of the grid that replaces this one. When level 0's sell fills the ladder is
 * flat and resets: the new grid anchors NEXT_GRID_OFFSET above that sell price (to the
 * cent, since it becomes an order's limit), keeping the new buy clear of the sell it
 * waits on, and is sized from `startingCash`. Returns null when there's nothing to size.
 */
export function computeNextGridLevel0(
  levels: Level[],
  startingCash: number,
  sellPercentage: number,
  reductionFactor: number
): Level | null {
  if (levels.length === 0 || !(startingCash > 0)) return null;
  const anchor = Math.round((levels[0].sellPrice + NEXT_GRID_OFFSET) * 100) / 100;
  const next = computeLevels(startingCash, anchor, sellPercentage, reductionFactor)[0];
  return next.shares > 0 ? next : null;
}
