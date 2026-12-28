import { matchFill, type FillOrder, type Level } from "./levels";

/** How far above its buy a sell may be and still count as that lot's exit. */
const MAX_LOT_GAIN = 0.1;

/**
 * What each sell's shares cost per share, by orderId. A sell belongs to the still-open buy of
 * the same size closest below its price. Real fills come first because the current ladder can't
 * price old trades: changing the starting cash, sell % or lot price moves or resizes every level.
 *
 * With no such buy (shares transferred in or topped up), the sell's level price stands in. Sells
 * matching neither, such as a manual bulk sale, are left out.
 */
export function sellCosts(
  fills: (FillOrder & { orderId: string | number; time: string })[],
  levels: Level[],
): Map<string | number, number> {
  const open = new Map<number, number[]>(); // unsold buy prices by share count
  const costs = new Map<string | number, number>();
  const oldestFirst = fills
    .map((f, i) => ({ f, i, t: Date.parse(f.time) }))
    .sort((a, b) => a.t - b.t || b.i - a.i); // fills arrive newest first

  for (const { f } of oldestFirst) {
    const lots = open.get(f.shares) ?? [];
    if (f.side === "BUY") {
      open.set(f.shares, [...lots, f.fillPrice]);
      continue;
    }
    let best = -1;
    lots.forEach((price, i) => {
      if (price >= f.fillPrice || f.fillPrice > price * (1 + MAX_LOT_GAIN)) return;
      if (best === -1 || price > lots[best]) best = i;
    });
    if (best !== -1) {
      costs.set(f.orderId, lots[best]);
      open.set(f.shares, lots.filter((_, i) => i !== best));
      continue;
    }
    const level = levels[matchFill(levels, f)];
    if (level) costs.set(f.orderId, level.buyPrice);
  }
  return costs;
}
