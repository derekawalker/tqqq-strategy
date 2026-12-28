export interface Candle {
  time: number; // ms timestamp
  close: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The 24 hours up to the last candle, so a weekend still shows Friday's session. */
export function lastDayCandles(candles: Candle[]): Candle[] {
  const last = candles.at(-1);
  return last ? candles.filter((c) => c.time > last.time - DAY_MS) : [];
}
