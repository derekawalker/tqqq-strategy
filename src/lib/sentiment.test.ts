import { describe, it, expect } from "vitest";
import { fmtDate } from "./format";
import {
  SCORE_MIN,
  SCORE_MAX,
  CONFIDENT_MIN,
  CAUTIOUS_MIN,
  classifyRegime,
  computeSeries,
  backtestRegimes,
  daysInRegime,
  completedDays,
  regimeHint,
  type SeriesInput,
} from "./sentiment";

describe("score range", () => {
  it("is derived from the seven signal tier tables", () => {
    // vs200 +2, vs50 +2, vix +1, momentum +2, stress +1, slope +1, term +1
    expect(SCORE_MAX).toBe(10);
    // vs200 -2, vs50 -2, vix -3, momentum -2, stress -3, slope -2, term -2
    expect(SCORE_MIN).toBe(-16);
  });
});

describe("classifyRegime", () => {
  it("classifies on raw thresholds with no prior regime", () => {
    expect(classifyRegime(CONFIDENT_MIN)).toBe("Confident");
    expect(classifyRegime(CAUTIOUS_MIN)).toBe("Cautious");
    expect(classifyRegime(CAUTIOUS_MIN - 1)).toBe("Fearful");
  });

  it("applies hysteresis so it doesn't whipsaw at the boundary", () => {
    // Sitting at Confident, a one-point dip below the entry threshold holds.
    expect(classifyRegime(CONFIDENT_MIN - 1, "Confident")).toBe("Confident");
    // Two points below flips to Cautious.
    expect(classifyRegime(CONFIDENT_MIN - 2, "Confident")).toBe("Cautious");
    // Sitting at Fearful, a one-point rise above the exit threshold holds.
    expect(classifyRegime(CAUTIOUS_MIN + 1, "Fearful")).toBe("Fearful");
    // Two points above leaves Fearful.
    expect(classifyRegime(CAUTIOUS_MIN + 2, "Fearful")).toBe("Cautious");
  });
});

// Build a synthetic series: a long calm uptrend, then a sharp selloff.
function syntheticInput(): SeriesInput {
  const dates: string[] = [];
  const closes: number[] = [];
  const vix: (number | null)[] = [];
  const vix3m: (number | null)[] = [];
  const start = new Date("2022-01-03T00:00:00Z");

  // 260 calm up-days, then 30 crash days.
  for (let i = 0; i < 290; i++) {
    const d = new Date(start.getTime() + i * 86_400_000);
    dates.push(d.toISOString().slice(0, 10));
    if (i < 260) {
      closes.push(100 + i * 0.5); // steady grind up
      vix.push(13);
      vix3m.push(16); // contango (calm)
    } else {
      const k = i - 260;
      closes.push(230 - k * 4); // sharp drop
      vix.push(40);
      vix3m.push(32); // backwardation (stress)
    }
  }
  return { dates, closes, vix, vix3m };
}

describe("computeSeries", () => {
  const series = computeSeries(syntheticInput());

  it("produces one scored day per input bar", () => {
    expect(series).toHaveLength(290);
  });

  it("reads Confident during the calm uptrend", () => {
    const calm = series[259]; // last calm day
    expect(calm.regime).toBe("Confident");
    expect(calm.total).toBeGreaterThan(0);
  });

  it("reads Fearful during the crash", () => {
    const crash = series[series.length - 1];
    expect(crash.regime).toBe("Fearful");
    expect(crash.total).toBeLessThan(0);
    expect(crash.scores.term).toBeLessThan(0); // backwardation penalised
  });
});

describe("label changes", () => {
  const series = computeSeries(syntheticInput());

  it("wait for three closes in a row", () => {
    const change = series.findIndex((d, i) => i > 259 && d.regime !== "Confident");
    expect(series[change - 1].pending?.days).toBe(2);
    expect(series[change - 2].pending?.days).toBe(1);
    expect(series[change - 3].pending).toBeNull();
    expect(series[change].pending).toBeNull();
  });

  it("explain what it takes using the real thresholds", () => {
    // From Fearful, a score of +1 isn't enough: it takes +2
    expect(regimeHint("Fearful", null)).toContain("+2 or higher");
    expect(classifyRegime(2, "Fearful")).toBe("Cautious");
    expect(regimeHint("Confident", null)).toContain("2 or lower");
    expect(classifyRegime(2, "Confident")).toBe("Cautious");
    expect(regimeHint("Confident", { regime: "Fearful", days: 1 })).toBe("Leaning Fearful: 1 of 3 closes needed to change.");
  });
});

describe("completedDays", () => {
  const bars = [{ date: "2026-12-24" }, { date: "2026-12-28" }];
  it("leaves out today until the market has closed", () => {
    expect(completedDays(bars, new Date("2026-12-28T17:00:00Z"))).toHaveLength(1); // noon ET
    expect(completedDays(bars, new Date("2026-12-28T21:30:00Z"))).toHaveLength(2); // 4:30pm ET
    expect(completedDays(bars, new Date("2026-12-29T02:00:00Z"))).toHaveLength(2); // 9pm ET, next day UTC
  });
});

describe("backtestRegimes", () => {
  it("separates forward returns by regime in a trending series", () => {
    const series = computeSeries(syntheticInput());
    const bt = backtestRegimes(series, 10);
    const on = bt.stats.find((s) => s.regime === "Confident");
    const off = bt.stats.find((s) => s.regime === "Fearful");
    expect(on).toBeDefined();
    expect(off).toBeDefined();
    // Up-trend days look forward into more up-trend; crash days into more crash.
    expect(on!.avgReturn).toBeGreaterThan(off!.avgReturn);
    // Every regime reports a non-negative annualised forward volatility.
    expect(on!.avgVol).toBeGreaterThanOrEqual(0);
    expect(off!.avgVol).toBeGreaterThanOrEqual(0);
  });
});

describe("daysInRegime", () => {
  it("counts the trailing run of the current regime", () => {
    const series = computeSeries(syntheticInput());
    const held = daysInRegime(series);
    expect(held).toBeGreaterThan(0);
    expect(held).toBeLessThanOrEqual(30); // crash lasted 30 days
  });
});

describe("fmtDate", () => {
  it("shows a bare date as that day in any time zone", () => {
    expect(fmtDate("2026-12-24")).toBe("Dec 24, 2026");
  });
});
