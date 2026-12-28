import { useState, useEffect } from "react";
import { useApp } from "@/lib/context/AppContext";
import type { Candle } from "@/lib/chartCandles";

type Range = "1d" | "1w" | "1m";

const candleCache: Partial<Record<Range, { tick: number; data: Candle[] }>> = {};

/**
 * TQQQ candles for a range, refetched on each quote refresh. The last candles stay up while a
 * refetch runs or after one fails, so `loading` is only true before the first answer.
 */
export function useChartCandles(range: Range) {
  const { quoteTick } = useApp();
  const [result, setResult] = useState<{ range: Range; data: Candle[] | null; failed: boolean } | null>(null);

  useEffect(() => {
    if (candleCache[range]?.tick === quoteTick) return;
    let cancelled = false;
    fetch(`/api/chart?range=${range}`)
      .then((r) => r.json())
      .then((data) => {
        if (!Array.isArray(data)) throw new Error("No candles");
        candleCache[range] = { tick: quoteTick, data };
        if (!cancelled) setResult({ range, data, failed: false });
      })
      .catch(() => {
        if (!cancelled) setResult({ range, data: candleCache[range]?.data ?? null, failed: true });
      });
    return () => { cancelled = true; };
  }, [quoteTick, range]);

  const current = result?.range === range ? result : null;
  const candles = current?.data ?? candleCache[range]?.data ?? null;
  return { candles: candles ?? [], loading: candles === null && !current?.failed, failed: current?.failed ?? false };
}
