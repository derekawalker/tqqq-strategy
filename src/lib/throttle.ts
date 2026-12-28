/**
 * Graded "buy throttle" for the TQQQ ladder — a finer replacement for the binary
 * circuit breaker. Instead of fully pausing only on a panic-velocity spike, it
 * scales how much new capital the ladder deploys as stress builds, and then flips
 * to FULL deployment once a capitulation bottom is confirmed (so you redeploy the
 * preserved dry powder into the rebound).
 *
 * Per-day buy rate (fraction of each touched lot to buy):
 *   - 1.0  normal: fragility calm — run the full ladder.
 *   - 0.5  caution: fragility ≥ halfZ — deploy at half size (delay using up powder).
 *   - 0.0  pause:   fragility ≥ pauseZ — stop adding into the falling knife.
 *   - 1.0  redeploy: a confirmed bottom (composite reached ≤ deepBuyZ AND price then
 *          turned back above its short MA) — deploy fully through the recovery until
 *          the composite normalizes back above resetZ.
 *
 * This is the deep-fear BUY logic from `tradeSignals` (validated to land within a
 * day of the actual low) reused as the throttle's re-arm trigger. Pure / no IO.
 */

import { sma, type AnomalyPoint } from "./anomaly";

// Deep-fear buy-trigger thresholds (formerly in backtest.ts).
const DEEP_BUY_Z = -5;
const DEEP_BUY_RESET = -1;
const DEEP_BUY_MA = 10;

export interface ThrottleParams {
  halfZ: number; // fragility z at/above which to deploy at half rate
  pauseZ: number; // fragility z at/above which to pause new buys entirely
  deepBuyZ: number; // composite z that arms the bottom redeploy
  maPeriod: number; // price-turn confirmation MA for the bottom
  resetZ: number; // composite back above this ends the redeploy
}

export const DEFAULT_THROTTLE: ThrottleParams = {
  halfZ: 1.5,
  pauseZ: 2.5,
  deepBuyZ: DEEP_BUY_Z,
  maPeriod: DEEP_BUY_MA,
  resetZ: DEEP_BUY_RESET,
};

/**
 * Buy-side posture for a day:
 *   - "full":     buy every touched dip level normally.
 *   - "slow":     half-size buys (fragility building) — preserve dry powder.
 *   - "pause":    stop new buys (fragility spike / falling knife).
 *   - "redeploy": a capitulation bottom was confirmed — resume/deploy aggressively
 *                 through the bounce until the composite normalizes.
 * You always KEEP your TQQQ; this only governs new buying.
 */
export type ThrottleMode = "full" | "slow" | "pause" | "redeploy";

export interface ThrottlePoint {
  mode: ThrottleMode;
  rate: number; // fraction of each touched lot to buy: 1 / 0.5 / 0
}

/** Per-day buy posture + rate, aligned to `points`. */
export function buyThrottle(points: AnomalyPoint[], p: ThrottleParams = DEFAULT_THROTTLE): ThrottlePoint[] {
  const spx = points.map((pt) => pt.spx);
  const out: ThrottlePoint[] = [];
  let state: "seek" | "await" | "redeploy" = "seek"; // deep-buy state machine

  for (let i = 0; i < points.length; i++) {
    const c = points[i].composite;
    if (state === "seek") {
      if (c != null && c <= p.deepBuyZ) state = "await";
    } else if (state === "await") {
      const ma = sma(spx, i, p.maPeriod);
      if (Number.isFinite(ma) && spx[i] > ma) state = "redeploy";
    } else if (c != null && c >= p.resetZ) {
      state = "seek";
    }

    let mode: ThrottleMode;
    if (state === "redeploy") {
      mode = "redeploy"; // bottom confirmed — deploy the preserved powder into the bounce
    } else {
      const f = points[i].fragility;
      mode = f == null ? "full" : f >= p.pauseZ ? "pause" : f >= p.halfZ ? "slow" : "full";
    }
    out.push({ mode, rate: mode === "pause" ? 0 : mode === "slow" ? 0.5 : 1 });
  }
  return out;
}

/** What /api/anomaly?status=1 returns: today's posture and the reading behind it. */
export interface LadderStatus {
  date: string | null;
  mode: ThrottleMode;
  rate: number;
  fragility: number | null;
}

/** Longest normal gap between a daily reading and now: a holiday weekend, plus a day of slack. */
const MAX_READING_AGE_DAYS = 5;

/**
 * Whether a status response is a real, current reading. A missing fragility also comes through as
 * mode "full", so without this check no data would look the same as "all clear".
 */
export function isUsableStatus(s: Partial<LadderStatus> | null, now = Date.now()): s is LadderStatus {
  if (!s?.mode || !s.date || s.fragility == null) return false;
  return now - Date.parse(s.date) <= (MAX_READING_AGE_DAYS + 1) * 86_400_000;
}
