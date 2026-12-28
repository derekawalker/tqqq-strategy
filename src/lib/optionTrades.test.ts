import { describe, it, expect } from "vitest";
import { openOptionProfit, realizedOptionTrades } from "./optionTrades";
import type { FilledOptionOrder, OptionPosition } from "./schwab/parse";

const SYM = "TQQQ  261218P00045000";
let id = 1;
const fill = (instruction: FilledOptionOrder["instruction"], contracts: number, price: number, day: number, underlyingSymbol = "TQQQ"): FilledOptionOrder => ({
  orderId: id++, accountNumber: "1", instruction, underlyingSymbol, symbol: SYM, contracts, fillPrice: price,
  total: (instruction.startsWith("BUY") ? -1 : 1) * price * contracts * 100, fees: -contracts, time: `2026-12-${String(day).padStart(2, "0")}T15:00:00Z`,
});
const expire = (contracts: number) => ({ activityId: id++, accountNumber: "1", symbol: SYM, contracts, time: "2026-12-18T22:00:00Z" });
const nets = (fills: FilledOptionOrder[], exp: ReturnType<typeof expire>[] = []) => realizedOptionTrades(fills, exp).map((t) => t.net);

describe("realizedOptionTrades", () => {
  it("pays out a sold put that is bought back or expires, less fees", () => {
    expect(nets([fill("SELL_TO_OPEN", 2, 1, 1), fill("BUY_TO_CLOSE", 1, 0.4, 5)], [expire(1)])).toEqual([58, 99]);
  });

  it("counts the loss on a bought put that expires worthless", () => {
    const [t] = realizedOptionTrades([fill("BUY_TO_OPEN", 1, 0.5, 1)], [expire(1)]);
    expect(t).toMatchObject({ net: -51, closePrice: null, strike: 45 });
    // Some brokers sign the quantity by direction
    expect(nets([fill("BUY_TO_OPEN", 1, 0.5, 1)], [expire(-1)])).toEqual([-51]);
  });

  it("doesn't charge an expiration to a bought put that was already sold", () => {
    const fills = [fill("BUY_TO_OPEN", 1, 0.5, 1), fill("SELL_TO_CLOSE", 1, 0.8, 1), fill("SELL_TO_OPEN", 1, 1, 2)];
    expect(nets(fills, [expire(1)]).map(Math.round)).toEqual([99, 28]);
  });

  it("splits an expiration between sold and bought contracts", () => {
    expect(nets([fill("SELL_TO_OPEN", 1, 1, 1), fill("BUY_TO_OPEN", 1, 0.5, 1)], [expire(2)])).toEqual([99, -51]);
  });

  it("uses the side the broker gives, and keeps an assigned put's premium", () => {
    const fills = [fill("SELL_TO_OPEN", 1, 1, 1), fill("BUY_TO_OPEN", 1, 0.5, 1)];
    expect(nets(fills, [{ ...expire(1), side: "bought" } as never])).toEqual([-51]);
    const [t] = realizedOptionTrades(fills, [{ ...expire(1), side: "sold", how: "assigned" }]);
    expect(t).toMatchObject({ net: 99, how: "assigned" });
  });

  it("ignores other underlyings", () => {
    expect(nets([fill("SELL_TO_OPEN", 1, 1, 1, "QQQ")], [expire(1)])).toEqual([]);
  });
});

describe("openOptionProfit", () => {
  const pos = (o: Partial<OptionPosition>) => ({ shortQty: 0, longQty: 0, averagePrice: 1, marketValue: 0, ...o }) as OptionPosition;
  it("gains on a sold option as it gets cheaper, and on a bought one as it gets dearer", () => {
    expect(openOptionProfit(pos({ shortQty: 2, marketValue: -80 }))).toBe(120);
    expect(openOptionProfit(pos({ longQty: 2, marketValue: 260 }))).toBe(60);
    expect(openOptionProfit(pos({ longQty: 1, marketValue: 40 }))).toBe(-60);
  });
});
