import { describe, it, expect } from "vitest";
import { feesByOrder, mergePartialFills, parseExpiredOptionOrder, parseFilledOrder, parseTransaction } from "./parse";

function order(id: number, shares: number, limit: string, minute: number, fill = limit, action = "Buy to Open") {
  return {
    id,
    status: "Filled",
    price: limit,
    quantity: String(shares),
    "terminal-at": `2026-10-01T14:${String(minute).padStart(2, "0")}:00Z`,
    legs: [
      {
        "instrument-type": "Equity",
        symbol: "TQQQ",
        action,
        fills: [{ quantity: String(shares), "fill-price": fill }],
      },
    ],
  };
}

const lots = (orders: ReturnType<typeof order>[]) =>
  mergePartialFills(orders).map((o) => parseFilledOrder(o, "T1"));

describe("mergePartialFills", () => {
  it("joins pieces of one order into a single lot", () => {
    const out = lots([order(1, 1, "80.00", 0), order(2, 221, "80.00", 2)]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ shares: 222, limitPrice: 80, fillPrice: 80 });
  });

  it("keeps neighbouring levels separate when a gap fills them together", () => {
    const out = lots([order(1, 222, "80.00", 0, "78.50"), order(2, 213, "79.20", 0, "78.50")]);
    expect(out.map((o) => [o?.shares, o?.limitPrice])).toEqual([[222, 80], [213, 79.2]]);
  });

  it("keeps duplicates, opposite sides and later fills separate", () => {
    expect(lots([order(1, 222, "80.00", 0), order(2, 222, "80.00", 1)])).toHaveLength(2);
    expect(lots([order(1, 1, "80.00", 0), order(2, 221, "80.00", 1, "80.00", "Sell to Close")])).toHaveLength(2);
    expect(lots([order(1, 1, "80.00", 0), order(2, 221, "80.00", 30)])).toHaveLength(2);
  });
});

describe("parseExpiredOptionOrder", () => {
  // Trimmed from a real response: the option is on the transaction itself, with no legs
  const tx = (o: object) => ({
    id: 7, "transaction-type": "Receive Deliver", "transaction-sub-type": "Expiration", "instrument-type": "Equity Option",
    symbol: "TQQQ  261223C00054000", quantity: "10.0", "executed-at": "2026-12-23T21:00:00.000Z", ...o,
  });

  it("reads an expiration and which side it closed", () => {
    expect(parseExpiredOptionOrder(tx({ action: "Sell to Close" }), "T1")).toMatchObject({
      symbol: "TQQQ  261223C00054000", contracts: 10, side: "bought",
    });
    expect(parseExpiredOptionOrder(tx({ action: "Buy to Close" }), "T1")).toMatchObject({ side: "sold" });
  });

  it("reads assignments and exercises, but not the shares they deliver", () => {
    expect(parseExpiredOptionOrder(tx({ "transaction-sub-type": "Assignment" }), "T1")).toMatchObject({ side: "sold", how: "assigned" });
    expect(parseExpiredOptionOrder(tx({ "transaction-sub-type": "Exercise" }), "T1")).toMatchObject({ side: "bought", how: "exercised" });
    expect(parseExpiredOptionOrder(tx({ "transaction-sub-type": "Buy to Open", "instrument-type": "Equity", symbol: "TQQQ" }), "T1")).toBeNull();
  });
});

describe("feesByOrder", () => {
  const trade = (orderId: number, commission: string) => ({
    "order-id": orderId, symbol: "TQQQ", commission, "commission-effect": "Debit", "clearing-fees": "0.1", "clearing-fees-effect": "Debit",
    "regulatory-fees": "0.0", "regulatory-fees-effect": "None",
  });
  it("adds up every fill of an order", () => {
    expect(feesByOrder([trade(1, "1.0"), trade(1, "1.0"), trade(2, "0.0")]).get("1|TQQQ")).toBeCloseTo(-2.2);
  });
});

describe("parseTransaction", () => {
  it("keeps every fund's and stock's dividends, with their sign", () => {
    const tx = { id: 1, "transaction-type": "Money Movement", "transaction-sub-type": "Dividend", symbol: "SGOV", "net-value": "8.41", "net-value-effect": "Credit", "executed-at": "2026-11-10T22:00:00.000Z" };
    expect(parseTransaction(tx, "T1")).toMatchObject({ category: "dividend", amount: 8.41, symbol: "SGOV" });
    expect(parseTransaction({ ...tx, "net-value-effect": "Debit" }, "T1")).toMatchObject({ amount: -8.41 });
  });
});
