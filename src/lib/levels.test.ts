import { describe, it, expect } from "vitest";
import { computeLevels, computeNextGridLevel0, matchLevel, matchOrder, matchFill, computeCurrentLevel, countOrdersByLevel, duplicateOrderKeys, levelForPrice, levelOfFill, cumulativeShares, expectedShares, nextTradePrices, summarizeLevels } from "./levels";

// ── computeLevels ─────────────────────────────────────────────────────────────

describe("computeLevels", () => {
  const levels = computeLevels(200000, 70, 5, 0.95);

  it("generates 88 levels", () => {
    expect(levels).toHaveLength(88);
  });

  it("level 0 buy price equals initialLotPrice", () => {
    expect(levels[0].buyPrice).toBe(70);
  });

  it("each level buy price decreases by 1% of initialLotPrice from the previous", () => {
    // Formula is linear: buyPrice = initialLotPrice * (1 - 0.01 * n)
    for (let i = 1; i < levels.length; i++) {
      expect(levels[i].buyPrice).toBeCloseTo(70 - 0.01 * i * 70, 5);
    }
  });

  it("sell price is buyPrice * (1 + sellPercentage/100)", () => {
    for (const l of levels) {
      expect(l.sellPrice).toBeCloseTo(l.buyPrice * 1.05, 5);
    }
  });

  it("level n property matches array index", () => {
    levels.forEach((l, i) => expect(l.n).toBe(i));
  });

  it("allocated cash sums to approximately levelStartingCash", () => {
    const total = levels.reduce((sum, l) => sum + l.cost, 0);
    expect(total).toBeGreaterThan(190000);
    expect(total).toBeLessThan(210000);
  });
});

// ── matchLevel ────────────────────────────────────────────────────────────────

describe("matchLevel", () => {
  const levels = computeLevels(200000, 70, 5, 0.95);

  it("matches an exact buy price fill", () => {
    const idx = matchLevel(levels, "BUY", levels[0].shares, levels[0].buyPrice);
    expect(idx).toBe(0);
  });

  it("matches an exact sell price fill", () => {
    const idx = matchLevel(levels, "SELL", levels[0].shares, levels[0].sellPrice);
    expect(idx).toBe(0);
  });

  it("matches even when fill price is far from the level price", () => {
    // Price is no longer a hard filter — only shares must match. Price is a tiebreaker.
    const idx = matchLevel(levels, "BUY", levels[5].shares, levels[5].buyPrice + 5);
    expect(idx).toBe(5);
  });

  it("returns -1 when share count matches no level", () => {
    const idx = matchLevel(levels, "BUY", 999999, levels[0].buyPrice);
    expect(idx).toBe(-1);
  });

  it("uses price as a tiebreaker when multiple levels share the same share count", () => {
    // Find two adjacent levels with the same rounded share count (common due to rounding)
    const dupes = levels.filter((l) => levels.filter((x) => x.shares === l.shares).length > 1);
    if (dupes.length < 2) return; // no duplicates in this config — skip
    const [a, b] = dupes;
    // Fill exactly at a's buyPrice → should resolve to a
    expect(matchLevel(levels, "BUY", a.shares, a.buyPrice)).toBe(a.n);
    // Fill exactly at b's buyPrice → should resolve to b
    expect(matchLevel(levels, "BUY", b.shares, b.buyPrice)).toBe(b.n);
  });

  it("compares sells to sell prices, even when a sell sits on the next level's buy", () => {
    // 1.05% sells: level 4 sells at $78.30, a hair above level 3's $78.2984 buy, and
    // levels 0–4 all hold 2 shares. Level 4's sells must not land on level 3.
    const tight = computeLevels(2255.68, 80.72, 1.05, 0.925);
    expect(tight[3].shares).toBe(tight[4].shares);
    expect(matchLevel(tight, "SELL", tight[4].shares, 78.3)).toBe(4);
    expect(matchLevel(tight, "BUY", tight[3].shares, 78.3)).toBe(3);
  });
});

// ── matchFill ─────────────────────────────────────────────────────────────────

describe("matchFill", () => {
  // Levels 20 and 21 both hold 23 shares
  const levels = computeLevels(90691, 87.61, 1.05, 0.95);

  it("matches on the limit price when a gap fill executes near a neighbouring level", () => {
    // Level 20's $70.09 buy limit filled at $69.04 on a gap down — nearer level 21's $69.21
    const fill = { side: "BUY" as const, shares: 23, fillPrice: 69.04, limitPrice: 70.09 };
    expect(levels[20].shares).toBe(levels[21].shares);
    expect(matchFill(levels, fill)).toBe(20);
  });

  it("falls back to the fill price without a limit price", () => {
    expect(matchFill(levels, { side: "BUY", shares: 23, fillPrice: 69.04 })).toBe(21);
  });
});

// ── computeCurrentLevel ───────────────────────────────────────────────────────

describe("computeCurrentLevel", () => {
  const levels = computeLevels(200000, 70, 5, 0.95);

  it("returns -1 with no orders", () => {
    expect(computeCurrentLevel(levels, [])).toBe(-1);
  });

  it("returns the highest bought level index", () => {
    const orders = [
      { side: "BUY" as const, shares: levels[2].shares, fillPrice: levels[2].buyPrice },
      { side: "BUY" as const, shares: levels[1].shares, fillPrice: levels[1].buyPrice },
      { side: "BUY" as const, shares: levels[0].shares, fillPrice: levels[0].buyPrice },
    ];
    expect(computeCurrentLevel(levels, orders)).toBe(2);
  });

  it("returns -1 after selling the only owned level", () => {
    // Buy L0, then sell L0 — most recent action for L0 is SELL
    const orders = [
      { side: "SELL" as const, shares: levels[0].shares, fillPrice: levels[0].sellPrice },
      { side: "BUY" as const, shares: levels[0].shares, fillPrice: levels[0].buyPrice },
    ];
    expect(computeCurrentLevel(levels, orders)).toBe(-1);
  });

  it("recognises a re-buy after a sell (the sell-then-rebuy regression)", () => {
    // Sequence (newest first): re-buy L1, re-buy L2, sell L1
    // The sell cap must not fire because L1 was re-bought after the sell.
    const orders = [
      { side: "BUY" as const, shares: levels[2].shares, fillPrice: levels[2].buyPrice },
      { side: "BUY" as const, shares: levels[1].shares, fillPrice: levels[1].buyPrice },
      { side: "SELL" as const, shares: levels[1].shares, fillPrice: levels[1].sellPrice },
    ];
    expect(computeCurrentLevel(levels, orders)).toBe(2);
  });
});

// ── countOrdersByLevel ────────────────────────────────────────────────────────

describe("countOrdersByLevel", () => {
  const levels = computeLevels(200000, 70, 5, 0.95);

  // Find two levels that share the same share count (they exist with a 0.95
  // reduction factor); otherwise construct them manually.
  function twoLevelsSameShares() {
    for (let i = 0; i < levels.length - 1; i++) {
      for (let j = i + 1; j < levels.length; j++) {
        if (levels[i].shares === levels[j].shares) return [i, j] as const;
      }
    }
    throw new Error("no duplicate share counts in fixture");
  }

  it("assigns an order only to the level whose price is closest", () => {
    const [i, j] = twoLevelsSameShares();
    const { byLevel, unmatched } = countOrdersByLevel(levels, [
      { side: "BUY", shares: levels[i].shares, limitPrice: levels[i].buyPrice },
      { side: "SELL", shares: levels[j].shares, limitPrice: levels[j].sellPrice },
    ]);
    expect(byLevel.get(i)).toEqual({ buys: 1, sells: 0 });
    expect(byLevel.get(j)).toEqual({ buys: 0, sells: 1 });
    expect(unmatched.size).toBe(0);
  });

  it("does not show one order on two levels with the same share count", () => {
    const [i, j] = twoLevelsSameShares();
    const { byLevel } = countOrdersByLevel(levels, [
      { side: "BUY", shares: levels[i].shares, limitPrice: levels[i].buyPrice },
    ]);
    expect(byLevel.get(i)).toEqual({ buys: 1, sells: 0 });
    expect(byLevel.has(j)).toBe(false);
  });

  it("groups orders matching no level under unmatched by share count", () => {
    const bogusShares = 999999;
    const { byLevel, unmatched } = countOrdersByLevel(levels, [
      { side: "BUY", shares: bogusShares, limitPrice: 50 },
      { side: "SELL", shares: bogusShares, limitPrice: 55 },
    ]);
    expect(byLevel.size).toBe(0);
    expect(unmatched.get(bogusShares)).toEqual({ buys: 1, sells: 1 });
  });

  it("counts multiple orders on the same level", () => {
    const { byLevel } = countOrdersByLevel(levels, [
      { side: "BUY", shares: levels[3].shares, limitPrice: levels[3].buyPrice },
      { side: "BUY", shares: levels[3].shares, limitPrice: levels[3].buyPrice },
      { side: "SELL", shares: levels[3].shares, limitPrice: levels[3].sellPrice },
    ]);
    expect(byLevel.get(3)).toEqual({ buys: 2, sells: 1 });
  });
});

// ── matchOrder ────────────────────────────────────────────────────────────────

describe("matchOrder", () => {
  // Same grid before and after adding funds: prices hold, every share count grows
  const before = computeLevels(100000, 70, 1.05, 0.95);
  const after = computeLevels(120000, 70, 1.05, 0.95);
  const cents = (n: number) => Math.round(n * 100) / 100;

  it("keeps every old order on its own level after funds are added", () => {
    for (const l of before) {
      expect(matchOrder(after, "BUY", l.shares, cents(l.buyPrice))).toBe(l.n);
      expect(matchOrder(after, "SELL", l.shares, cents(l.sellPrice))).toBe(l.n);
    }
  });

  it("falls back to share count when no level sits at the order's price", () => {
    expect(matchOrder(after, "BUY", after[5].shares, after[5].buyPrice + 0.3)).toBe(5);
    expect(matchOrder(after, "BUY", 999999, 69.7)).toBe(-1);
  });

  it("leaves an off-grid order unmatched rather than on a distant level with its share count", () => {
    // Priced between levels 39 and 40, sized like level 64
    const price = after[39].buyPrice - 0.3;
    expect(matchOrder(after, "BUY", after[64].shares, price)).toBe(-1);
  });

  it("keeps the current level when funds are added after the buys", () => {
    const fills = before.slice(0, 40).reverse().map((l) => ({
      side: "BUY" as const, shares: l.shares, fillPrice: l.buyPrice - 0.004, limitPrice: cents(l.buyPrice),
    }));
    expect(computeCurrentLevel(after, fills)).toBe(39);
    // Level 39 sells at its old size
    const sell = { side: "SELL" as const, shares: before[39].shares, fillPrice: before[39].sellPrice, limitPrice: cents(before[39].sellPrice) };
    expect(computeCurrentLevel(after, [sell, ...fills])).toBe(38);
  });

  it("reports the old quantity as off-size, and correctly sized orders as not", () => {
    const { byLevel, unmatched, offSize } = countOrdersByLevel(after, [
      { side: "BUY", shares: before[2].shares, limitPrice: cents(before[2].buyPrice) },
      { side: "BUY", shares: after[3].shares, limitPrice: cents(after[3].buyPrice) },
    ]);
    expect(byLevel.get(2)).toEqual({ buys: 1, sells: 0 });
    expect(unmatched.size).toBe(0);
    expect([...offSize]).toEqual([[2, new Set([before[2].shares])]]);
  });
});

// ── levelForPrice ─────────────────────────────────────────────────────────────

describe("levelForPrice", () => {
  const levels = computeLevels(100000, 87.68, 1, 0.95);

  it("returns the level whose buy/sell band contains the price", () => {
    expect(levelForPrice(levels, 67.9)).toBe(23);
  });

  it("covers the gap between a level's sell and the next level's buy", () => {
    // Level 23 sells at ~68.19 but level 22 only buys at ~68.39
    expect(levels[23].sellPrice).toBeLessThan(levels[22].buyPrice);
    const inGap = (levels[23].sellPrice + levels[22].buyPrice) / 2;
    expect(levelForPrice(levels, inGap)).toBe(23);
  });

  it("assigns an exact buy price to that level", () => {
    expect(levelForPrice(levels, levels[22].buyPrice)).toBe(22);
  });

  it("uses level 0 above the top of the ladder and -1 below the bottom", () => {
    expect(levelForPrice(levels, 200)).toBe(0);
    expect(levelForPrice(levels, 1)).toBe(-1);
  });
});

// ── computeNextGridLevel0 ─────────────────────────────────────────────────────

describe("computeNextGridLevel0", () => {
  // Level 0 buys at $50 and sells 1.64% higher, at $50.82
  const levels = computeLevels(200000, 50, 1.64, 0.95);

  it("anchors the new grid 10 cents above the old level 0's sell price", () => {
    const next = computeNextGridLevel0(levels, 200000, 1.64, 0.95)!;
    expect(next.n).toBe(0);
    expect(next.buyPrice).toBe(50.92);
    expect(next.sellPrice).toBeCloseTo(50.92 * 1.0164, 5);
  });

  it("sizes the lot from the new starting cash, not the old grid's", () => {
    const same = computeNextGridLevel0(levels, 200000, 1.64, 0.95)!;
    const bigger = computeNextGridLevel0(levels, 250000, 1.64, 0.95)!;
    // Same cash at a higher anchor buys fewer shares than the old level 0
    expect(same.shares).toBeLessThan(levels[0].shares);
    expect(bigger.shares).toBe(computeLevels(250000, 50.92, 1.64, 0.95)[0].shares);
    expect(bigger.shares).toBeGreaterThan(same.shares);
  });

  it("returns null without cash or levels", () => {
    expect(computeNextGridLevel0(levels, 0, 1.64, 0.95)).toBeNull();
    expect(computeNextGridLevel0([], 200000, 1.64, 0.95)).toBeNull();
  });
});

describe("levelOfFill and cumulativeShares", () => {
  const levels = computeLevels(100000, 50, 1.64, 0.95);
  const fill = { side: "BUY" as const, shares: levels[3].shares, fillPrice: levels[3].buyPrice, time: "2026-10-05T14:00:00Z" };

  it("names the level a fill belongs to", () => {
    expect(levelOfFill(levels, null, fill)).toBe(3);
    expect(levelOfFill(levels, new Date("2026-10-01"), fill)).toBe(3);
  });

  it("gives no level to fills from before the reset or that match nothing", () => {
    expect(levelOfFill(levels, new Date("2026-11-01"), fill)).toBeNull();
    expect(levelOfFill(levels, null, { ...fill, shares: 99999, fillPrice: 12.345 })).toBeNull();
  });

  it("adds shares up from level 0", () => {
    const total = cumulativeShares(levels);
    expect(total[0]).toBe(levels[0].shares);
    expect(total[2]).toBe(levels[0].shares + levels[1].shares + levels[2].shares);
  });
});

describe("summarizeLevels ownership", () => {
  const settings = { levelStartingCash: 200000, initialLotPrice: 70, sellPercentage: 5, reductionFactor: 0.95, levelResetDate: null };
  const levels = computeLevels(200000, 70, 5, 0.95);
  const fill = (side: "BUY" | "SELL", n: number, day: number) => {
    const price = side === "BUY" ? levels[n].buyPrice : levels[n].sellPrice;
    return { side, shares: levels[n].shares, fillPrice: price, limitPrice: price, time: `2026-10-0${day}T14:00:00Z` };
  };

  it("expects every level through the current one, including levels with no buy on record", () => {
    // Newest first: level 1 never bought, level 2 last sold, then level 4 bought
    const summary = summarizeLevels(settings, [fill("BUY", 4, 5), fill("BUY", 3, 4), fill("SELL", 2, 3), fill("BUY", 2, 2), fill("BUY", 0, 1)])!;
    expect(summary.currentLevel).toBe(4);
    expect(summary.ownedLevels.map((l) => l.n)).toEqual([0, 1, 2, 3, 4]);
    expect(expectedShares(summary)).toBe(cumulativeShares(levels)[4]);
  });

  it("is not pulled back up by an old sell once deeper levels are bought", () => {
    const fills = [fill("BUY", 6, 5), fill("BUY", 5, 4), fill("SELL", 3, 3), fill("BUY", 3, 2)];
    expect(summarizeLevels(settings, fills)!.currentLevel).toBe(6);
    // Selling 6, then 5, lands on 4 although 3 and 4 have no current buy on record
    expect(summarizeLevels(settings, [fill("SELL", 5, 7), fill("SELL", 6, 6), ...fills])!.currentLevel).toBe(4);
  });

  it("ignores a small top-up whose share count happens to equal a deep level's", () => {
    const deep = levels[60];
    const topUp = { side: "BUY" as const, shares: deep.shares, fillPrice: levels[4].buyPrice - 0.3, time: "2026-10-09T14:00:00Z" };
    const held = [fill("BUY", 4, 5), fill("BUY", 3, 4)];
    expect(summarizeLevels(settings, [topUp, ...held])!.currentLevel).toBe(4);
  });

  it("handles several sells from one gap up in any order", () => {
    const buys = [fill("BUY", 3, 1), fill("BUY", 2, 1), fill("BUY", 1, 1), fill("BUY", 0, 1)];
    expect(summarizeLevels(settings, [fill("SELL", 3, 2), fill("SELL", 2, 2), ...buys])!.currentLevel).toBe(1);
    expect(summarizeLevels(settings, [fill("SELL", 2, 2), fill("SELL", 3, 2), ...buys])!.currentLevel).toBe(1);
  });

  it("expects nothing when no level is owned", () => {
    expect(expectedShares(summarizeLevels(settings, [])!)).toBe(0);
  });
});

describe("duplicateOrderKeys", () => {
  const levels = computeLevels(200000, 70, 5, 0.95);
  const buy = (n: number, status: string) => ({ side: "BUY" as const, shares: levels[n].shares, limitPrice: levels[n].buyPrice, status });

  it("flags two open orders on one side of a level, whatever the broker calls them", () => {
    expect([...duplicateOrderKeys(levels, [buy(3, "Live"), buy(3, "Routed"), buy(4, "Live")])]).toEqual(["BUY-L3"]);
    expect([...duplicateOrderKeys(levels, [buy(3, "WORKING"), buy(3, "WORKING")])]).toEqual(["BUY-L3"]);
  });

  it("ignores Schwab orders waiting on a parent", () => {
    const orders = [buy(3, "WORKING"), buy(3, "AWAITING_PARENT_ORDER"), buy(3, "PENDING_ACTIVATION")];
    expect(duplicateOrderKeys(levels, orders).size).toBe(0);
  });

  it("falls back to share count without a ladder", () => {
    expect([...duplicateOrderKeys([], [buy(3, "Live"), buy(3, "Live")])]).toEqual([`BUY-S${levels[3].shares}`]);
  });
});

describe("reduction factor of 1", () => {
  it("splits the cash evenly instead of dividing by zero", () => {
    const levels = computeLevels(88000, 50, 5, 1);
    expect(levels[0].shares).toBe(20);
    expect(levels.every((l) => Number.isFinite(l.shares))).toBe(true);
  });
});

describe("nextTradePrices", () => {
  const levels = computeLevels(200000, 70, 5, 0.95);
  const at = (currentLevel: number) => nextTradePrices({ levels, currentLevel, ownedLevels: levels.slice(0, currentLevel + 1) });

  it("sells the current level and buys the one below it", () => {
    expect(at(2)).toEqual({ sellPrice: levels[2].sellPrice, buyPrice: levels[3].buyPrice });
  });

  it("buys level 0 when nothing is owned, and nothing past the last level", () => {
    expect(at(-1)).toEqual({ sellPrice: null, buyPrice: levels[0].buyPrice });
    expect(at(87).buyPrice).toBeNull();
  });
});
