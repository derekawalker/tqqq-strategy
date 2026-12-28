export interface DailyBar {
  close: number;
  date: string; // "M/D"
  dow: number;  // 0=Sun…6=Sat
}

/**
 * Format a date as "M/D" in UTC.
 *
 * Yahoo's daily bars carry UTC timestamps and we label them with getUTC*, so the
 * synthetic live "today" bar must use the same basis — otherwise, near a UTC day
 * boundary, a local-time label won't match the last historical bar and the live
 * price gets appended as a duplicate day instead of replacing today's bar.
 */
export function dayLabelUTC(d: Date): string {
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
}

/**
 * Merge the live quote into the daily bars: replace today's bar if the series already
 * has one, otherwise append a new bar. Returns the input unchanged when there is no
 * live price. Pure — does not mutate `bars`.
 */
export function appendLiveQuote(
  bars: DailyBar[],
  livePrice: number | null | undefined,
  now: Date,
): DailyBar[] {
  if (livePrice == null) return bars;
  const todayLabel = dayLabelUTC(now);
  const last = bars[bars.length - 1];
  if (last && last.date === todayLabel) {
    const next = bars.slice();
    next[next.length - 1] = { ...last, close: livePrice };
    return next;
  }
  return [...bars, { close: livePrice, date: todayLabel, dow: now.getUTCDay() }];
}

/**
 * Trend over the trailing `window` closes: 1 if strictly rising, -1 if strictly
 * falling, 0 if mixed or there aren't enough closes.
 */
export function computeTrend(closes: number[], window = 6): number {
  if (closes.length < window) return 0;
  const w = closes.slice(-window);
  const allUp = w.every((c, i) => i === 0 || c > w[i - 1]);
  const allDown = w.every((c, i) => i === 0 || c < w[i - 1]);
  return allUp ? 1 : allDown ? -1 : 0;
}

/** First and last index of each calendar week, from days of the week (0=Sun…6=Sat) in date order. */
export function weekSpans(daysOfWeek: number[]): { start: number; end: number }[] {
  const spans: { start: number; end: number }[] = [];
  // Sunday closes a week: a live price then sits after Friday's bar, not in a week of its own
  const days = daysOfWeek.map((d) => d || 7);
  days.forEach((day, i) => {
    // An earlier (or the same) weekday than the bar before means a new week, even with Monday a holiday
    if (i === 0 || day <= days[i - 1]) spans.push({ start: i, end: i });
    else spans[spans.length - 1].end = i;
  });
  return spans;
}

/** Price change over each week, first close to last. */
export function weeklyMoves(closes: number[], daysOfWeek: number[]): number[] {
  return weekSpans(daysOfWeek).map(({ start, end }) => closes[end] - closes[start]);
}
