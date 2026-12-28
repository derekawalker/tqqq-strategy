import { describe, it, expect } from "vitest";
import { lastDayCandles } from "./chartCandles";

const at = (iso: string) => ({ time: new Date(iso).getTime(), close: 50 });

describe("lastDayCandles", () => {
  it("keeps the last session and drops the days before it", () => {
    const thursday = at("2026-12-17T15:00:00Z");
    const friday = [at("2026-12-18T14:30:00Z"), at("2026-12-18T21:00:00Z")];
    expect(lastDayCandles([thursday, ...friday])).toEqual(friday);
  });

  it("returns nothing for no candles", () => {
    expect(lastDayCandles([])).toEqual([]);
  });
});
