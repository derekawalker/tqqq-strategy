import YahooFinance from "yahoo-finance2";
import { lastDayCandles, type Candle } from "@/lib/chartCandles";
import { getCached, setCached } from "@/lib/ttlCache";

const yf = new YahooFinance({ suppressNotices: ["yahooSurvey"] });

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const range = searchParams.get("range") ?? "1w";
  // 1D reaches back past a long weekend, then keeps the last session below
  const days = range === "1d" ? 5 : range === "1w" ? 7 : 30;
  const interval = range === "1d" ? "5m" : range === "1w" ? "30m" : "1d";

  // Several cards mount their own chart at once (dashboard minis, the chart
  // page), each its own Yahoo round trip. Cache per range, scaled to the bar size so a 5m chart still moves.
  const cacheKey = `chart:${range}`;
  const ttlMs = interval === "5m" ? 60_000 : interval === "30m" ? 5 * 60_000 : 30 * 60_000;
  const cached = getCached<Candle[]>(cacheKey, ttlMs);
  if (cached) return Response.json(cached);

  try {
    const result = await yf.chart("TQQQ", {
      period1: new Date(Date.now() - days * 24 * 60 * 60 * 1000),
      interval,
    });

    const all: Candle[] = (result.quotes ?? [])
      .filter((q) => q.close != null)
      .map((q) => ({ time: (q.date as Date).getTime(), close: q.close as number }));

    const candles = range === "1d" ? lastDayCandles(all) : all;
    setCached(cacheKey, candles);
    return Response.json(candles);
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown";
    return Response.json({ error: message }, { status: 500 });
  }
}
