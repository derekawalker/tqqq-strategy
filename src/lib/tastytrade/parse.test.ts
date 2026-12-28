import { describe, it, expect } from "vitest";
import { mergePartialFills, parseFilledOrder } from "./parse";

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
