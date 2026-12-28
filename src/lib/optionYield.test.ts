import { describe, it, expect } from "vitest";
import { estimatePutSale, feeToClose, GOOD_SALE_YIELD_PCT, GOOD_SALE_MAX_DELTA } from "./optionYield";

describe("estimatePutSale", () => {
  it("annualized yield is premium / (strike collateral), annualized over dte", () => {
    const spot = 80, strike = 72, dte = 30, iv = 0.6;
    const econ = estimatePutSale(spot, strike, dte, iv);
    const expectedYield = (econ.premiumPerContract / 100 / strike) * (365 / dte) * 100;
    expect(econ.annualizedYieldPct).toBeCloseTo(expectedYield, 6);
  });

  it("delta magnitude shrinks for deeper OTM (lower) strikes", () => {
    const nearMoney = estimatePutSale(80, 76, 14, 0.6);
    const farOtm = estimatePutSale(80, 55, 14, 0.6);
    expect(farOtm.delta).toBeLessThan(nearMoney.delta);
  });

  it("a deep, cheap put is never flagged a good sale", () => {
    const cheap = estimatePutSale(80, 40, 14, 0.2);
    expect(cheap.annualizedYieldPct).toBeLessThan(GOOD_SALE_YIELD_PCT);
    expect(cheap.goodSale).toBe(false);
  });

  it("never flags a rich put whose delta is too high", () => {
    const rich = estimatePutSale(80, 78, 14, 1.2);
    expect(rich.annualizedYieldPct).toBeGreaterThan(GOOD_SALE_YIELD_PCT);
    expect(rich.delta).toBeGreaterThan(GOOD_SALE_MAX_DELTA);
    expect(rich.goodSale).toBe(false);
  });

  it("returns zero yield with no days left", () => {
    expect(estimatePutSale(80, 72, 0, 0.6).annualizedYieldPct).toBe(0);
  });
});

describe("feeToClose", () => {
  it("uses each broker's own fees", () => {
    expect(feeToClose("schwab", 2, 0.5)).toBeCloseTo(1.3);
    expect(feeToClose("schwab", 2, 0.05)).toBe(0);
    expect(feeToClose("tastytrade", 2, 0.05)).toBeCloseTo(0.24);
  });
});
