import type { ExpiredOptionOrder, FilledOptionOrder, OptionPosition } from "@/lib/schwab/parse";

export interface RealizedOptionTrade {
  id: string;
  symbol: string;
  strike: number;
  contracts: number;
  openPrice: number; // per share
  closePrice: number | null; // per share, null if it closed without a trade
  how?: "assigned" | "exercised"; // how it closed without a trade, if not by expiring
  net: number; // profit after fees
  fees: number; // zero or negative
  time: string; // when it closed or expired
}

interface Close {
  id: string;
  contracts: number;
  price: number | null;
  /** Signed proceeds and fees per contract. Zero for an expiration. */
  totalPer: number;
  feePer: number;
  time: string;
  side?: "sold" | "bought";
  how?: "assigned" | "exercised";
}

const parseStrike = (symbol: string): number => {
  const m = symbol.match(/^.{6}\d{6}[CP](\d{8})$/);
  return m ? parseInt(m[1], 10) / 1000 : 0;
};

const oldestFirst = <T extends { time: string }>(list: T[]): T[] =>
  [...list].sort((a, b) => Date.parse(a.time) - Date.parse(b.time));

/** Match closes to opens, oldest first. Returns the contracts of each close left unmatched. */
function pair(opens: FilledOptionOrder[], closes: Close[], trades: RealizedOptionTrade[]): Close[] {
  const open = oldestFirst(opens).map((order) => ({ order, remaining: order.contracts }));
  const leftover: Close[] = [];
  for (const close of oldestFirst(closes)) {
    let remaining = close.contracts;
    while (remaining > 0 && open.length > 0) {
      const { order } = open[0];
      const matched = Math.min(remaining, open[0].remaining);
      const fees = (order.fees / order.contracts + close.feePer) * matched;
      trades.push({
        id: `${close.id}-${order.orderId}`,
        symbol: order.symbol,
        strike: parseStrike(order.symbol),
        contracts: matched,
        openPrice: order.fillPrice,
        closePrice: close.price,
        ...(close.how && { how: close.how }),
        net: (order.total / order.contracts + close.totalPer) * matched + fees,
        fees,
        time: close.time,
      });
      remaining -= matched;
      open[0].remaining -= matched;
      if (open[0].remaining === 0) open.shift();
    }
    if (remaining > 0) leftover.push({ ...close, contracts: remaining });
  }
  return leftover;
}

/** Closed TQQQ option trades, sold and bought. QQQ and VIX options aren't ladder income. */
export function realizedOptionTrades(
  fills: FilledOptionOrder[],
  expirations: ExpiredOptionOrder[],
): RealizedOptionTrade[] {
  const trades: RealizedOptionTrade[] = [];
  const tqqq = fills.filter((o) => o.underlyingSymbol === "TQQQ");
  for (const symbol of new Set(tqqq.map((o) => o.symbol))) {
    const of = (instruction: FilledOptionOrder["instruction"]) =>
      tqqq.filter((o) => o.symbol === symbol && o.instruction === instruction);
    const closing = (instruction: FilledOptionOrder["instruction"]): Close[] =>
      of(instruction).map((o) => ({
        id: String(o.orderId), contracts: o.contracts, price: o.fillPrice,
        totalPer: o.total / o.contracts, feePer: o.fees / o.contracts, time: o.time,
      }));
    const expired: Close[] = expirations
      .filter((e) => e.symbol === symbol)
      .map((e) => ({
        id: `exp-${e.activityId}`, contracts: Math.abs(e.contracts), price: null, totalPer: 0, feePer: 0, time: e.time,
        side: e.side, how: e.how,
      }));

    // Schwab doesn't say whether an expired contract was sold or bought: whatever is still open is
    // what expired, so those go to sold contracts first and the rest to bought ones. An assigned
    // or exercised contract keeps its premium here; the shares carry the strike as their cost.
    const maybeSold = expired.filter((c) => c.side !== "bought");
    const unmatched = pair(of("SELL_TO_OPEN"), [...closing("BUY_TO_CLOSE"), ...maybeSold], trades);
    const expiredLong = [
      ...expired.filter((c) => c.side === "bought"),
      ...unmatched.filter((c) => c.price === null && c.side === undefined),
    ];
    pair(of("BUY_TO_OPEN"), [...closing("SELL_TO_CLOSE"), ...expiredLong], trades);
  }
  return trades;
}

/** Profit so far on an open position, sold or bought, before closing fees. */
export function openOptionProfit(p: OptionPosition): number {
  const value = Math.abs(p.marketValue);
  return p.shortQty > 0
    ? p.averagePrice * p.shortQty * 100 - value
    : value - p.averagePrice * p.longQty * 100;
}
