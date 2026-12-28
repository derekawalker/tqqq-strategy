import { describe, it, expect } from "vitest";
import { computeLevels } from "./levels";
import { sellCosts } from "./lotProfit";

const levels = computeLevels(200000, 70, 5, 0.95);
let id = 0;
const fill = (side: "BUY" | "SELL", shares: number, fillPrice: number, day: number) => ({
  orderId: `o${id++}`, side, shares, fillPrice, time: `2026-10-${String(day).padStart(2, "0")}T14:00:00Z`,
});
const newestFirst = <T,>(xs: T[]) => [...xs].reverse();

describe("sellCosts", () => {
  it("uses the price actually paid, whatever the ladder looks like now", () => {
    const buy = fill("BUY", 19, 65.7, 1);
    const sell = fill("SELL", 19, 66.79, 2);
    expect(sellCosts(newestFirst([buy, sell]), levels).get(sell.orderId)).toBe(65.7);
    expect(sellCosts(newestFirst([buy, sell]), []).get(sell.orderId)).toBe(65.7);
  });

  it("pairs each sell with the nearest open lot of its size, and uses a lot once", () => {
    const fills = [fill("BUY", 10, 50, 1), fill("BUY", 10, 49, 2), fill("SELL", 10, 49.5, 3), fill("SELL", 10, 50.5, 4)];
    const costs = sellCosts(newestFirst(fills), []);
    expect(costs.get(fills[2].orderId)).toBe(49);
    expect(costs.get(fills[3].orderId)).toBe(50);
  });

  it("falls back to the level's buy price when the lot has no buy on record", () => {
    const sell = fill("SELL", levels[3].shares, levels[3].sellPrice, 1);
    expect(sellCosts([sell], levels).get(sell.orderId)).toBe(levels[3].buyPrice);
  });

  it("leaves out a sell that matches no lot and no level", () => {
    const sell = fill("SELL", 9999, 61.23, 2);
    expect(sellCosts([sell, fill("BUY", 9999, 30, 1)], levels).size).toBe(0);
  });
});
