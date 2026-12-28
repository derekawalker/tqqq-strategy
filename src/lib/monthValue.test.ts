import { describe, it, expect } from "vitest";
import { monthValue } from "./monthValue";

const at = (date: string, value: number) => ({ date, value });

describe("monthValue", () => {
  it("splits the month into earned, moved and price", () => {
    const series = [at("2026-10-30", 100_000), at("2026-11-10", 88_000), at("2026-11-30", 85_000)];
    const v = monthValue(series, "2026-11", [{ date: "2026-11-05", amount: 1_500 }, { date: "2026-10-05", amount: 999 }], [{ date: "2026-11-09", amount: -10_000 }])!;
    expect(v).toMatchObject({ change: -15_000, earned: 1_500, moved: -10_000, price: -6_500, partial: false, movedEstimated: false });
  });

  it("counts an impossible one-day jump as money moved, not a price gain", () => {
    const series = [at("2026-11-29", 80_000), at("2026-12-27", 82_000), at("2026-12-28", 188_000)];
    const v = monthValue(series, "2026-12", [{ date: "2026-12-10", amount: 500 }], [])!;
    expect(v).toMatchObject({ moved: 106_000, movedEstimated: true, price: 1_500 });
  });

  it("leaves a crash day as a price change", () => {
    expect(monthValue([at("2026-10-31", 100), at("2026-11-05", 70)], "2026-11", [], [])!.price).toBe(-30);
  });

  it("measures the first month from its first snapshot", () => {
    const v = monthValue([at("2026-06-14", 100), at("2026-06-30", 110)], "2026-06", [{ date: "2026-06-02", amount: 50 }, { date: "2026-06-20", amount: 4 }], [])!;
    expect(v).toMatchObject({ partial: true, earned: 4, price: 6 });
  });

  it("returns null without two snapshots to compare", () => {
    expect(monthValue([at("2026-06-14", 100)], "2026-06", [], [])).toBeNull();
    expect(monthValue([at("2026-06-14", 100)], "2026-08", [], [])).toBeNull();
  });
});
