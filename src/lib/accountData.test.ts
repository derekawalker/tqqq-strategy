import { describe, it, expect } from "vitest";
import { applyOptionMarks, combineAccounts, dataForAccount, mergeBrokerData, optionMarksOf, type AccountSlice } from "./accountData";

function slice(accountNumber: string, day: number, tqqqShares: number): AccountSlice {
  const time = `2026-10-0${day}T14:00:00Z`;
  return {
    accountNumber,
    filled: [{ orderId: day, accountNumber, side: "BUY", shares: 1, fillPrice: 80, total: 80, fees: 0, time }],
    filledOptions: [],
    expiredOptions: [],
    working: [{ orderId: day, accountNumber, side: "BUY", shares: 1, limitPrice: 80, enteredTime: time, status: "WORKING" }],
    tqqqShares,
    tqqqAvgPrice: 80,
    options: [],
    balance: null,
    transactions: [],
  };
}

describe("account data", () => {
  const schwab = combineAccounts([slice("S1", 1, 10), slice("S2", 3, 20)]);
  const tasty = combineAccounts([slice("T1", 2, 30)]);

  it("merges brokers newest first, whichever loaded first", () => {
    const expected = ["S2", "T1", "S1"];
    for (const all of [mergeBrokerData(schwab, tasty), mergeBrokerData(tasty, schwab)]) {
      expect(all.filledOrders.map((o) => o.accountNumber)).toEqual(expected);
      expect(all.workingOrders.map((o) => o.accountNumber)).toEqual(expected);
      expect(all.tqqqShares).toEqual({ S1: 10, S2: 20, T1: 30 });
    }
  });

  it("drops missing balances", () => {
    expect(schwab.balances).toEqual([]);
  });

  it("picks out one account", () => {
    const own = dataForAccount(mergeBrokerData(schwab, tasty), "T1");
    expect(own.filledOrders.map((o) => o.accountNumber)).toEqual(["T1"]);
    expect(own.tqqqShares).toEqual({ T1: 30 });
    expect(dataForAccount(schwab, null).filledOrders).toEqual([]);
  });

  it("values options at new prices, sold ones as a liability", () => {
    const option = (symbol: string, shortQty: number, longQty: number) => ({
      accountNumber: "T1", symbol, underlyingSymbol: "TQQQ", putCall: "PUT" as const, strike: 80,
      expiry: "2026-12-31", shortQty, longQty, marketValue: 1, averagePrice: 2, openedAt: null,
    });
    const data = { ...tasty, optionPositions: [option("sold", 2, 0), option("bought", 0, 3), option("unquoted", 1, 0)] };
    const out = applyOptionMarks(data, { sold: 1.5, bought: 0.5 });
    expect(out.optionPositions.map((p) => p.marketValue)).toEqual([-300, 150, 1]);
    expect(optionMarksOf(out)).toMatchObject({ sold: 1.5, bought: 0.5 });
  });
});
