import { getCached, setCached } from "@/lib/ttlCache";
import { schwabFetch } from "./client";

/** Schwab's chains endpoint groups strikes under "date:daysToExpiration" keys. */
interface ExpDateMap {
  [dateKey: string]: {
    [strike: string]: unknown[];
  };
}

export interface ListedStrikes {
  strikes: number[];
  /** The expiry they're listed for, YYYY-MM-DD. Null when the chain is empty. */
  expiry: string | null;
}

const CHAIN_TTL_MS = 10 * 60_000;

/** Listed put strikes for the expiration closest to `targetDte`. */
export async function getListedPutStrikes(symbol: string, targetDte: number): Promise<ListedStrikes> {
  const cacheKey = `put-chain:${symbol}`;
  let chain = getCached<ExpDateMap>(cacheKey, CHAIN_TTL_MS);
  if (!chain) {
    const p = new URLSearchParams({
      symbol,
      contractType: "PUT",
      strikeCount: "40",
      range: "ALL",
    });
    const res = await schwabFetch(`/marketdata/v1/chains?${p.toString()}`);
    if (!res.ok) {
      throw new Error(`chains ${res.status}: ${(await res.text()).slice(0, 200)}`);
    }
    chain = ((await res.json()) as { putExpDateMap?: ExpDateMap }).putExpDateMap ?? {};
    if (Object.keys(chain).length > 0) setCached(cacheKey, chain);
  }
  return strikesNearestExpiry(chain, targetDte);
}

/** Pure — pick the expiry closest to targetDte and return its sorted strikes. */
export function strikesNearestExpiry(chain: ExpDateMap, targetDte: number): ListedStrikes {
  let best: { key: string; diff: number } | null = null;
  for (const key of Object.keys(chain)) {
    const diff = Math.abs(Number(key.split(":")[1]) - targetDte);
    if (Number.isFinite(diff) && (!best || diff < best.diff)) best = { key, diff };
  }
  if (!best) return { strikes: [], expiry: null };
  const strikes = Object.keys(chain[best.key]).map(Number).filter(Number.isFinite);
  return { strikes: strikes.sort((a, b) => a - b), expiry: best.key.split(":")[0] };
}

/**
 * Cap on how far a strike may snap. The whole point is nudging a $0.50-grid
 * model strike onto a real $1 (or coarser) listing a fraction of a dollar
 * away — never folding it onto some unrelated strike. Without this cap, a
 * sparse or malformed chain response (e.g. only a couple of strikes came
 * back) would snap dozens of unrelated ladder rungs onto the same strike and
 * collapse them into one merged row.
 */
const MAX_SNAP_DISTANCE = 1;

/** Snap an ideal (model-grid) strike to the nearest listed strike within MAX_SNAP_DISTANCE, else return it unchanged. */
export function snapToListedStrike(ideal: number, listed: number[]): number {
  if (listed.length === 0) return ideal;
  let best = listed[0];
  let bestDiff = Math.abs(listed[0] - ideal);
  for (const s of listed) {
    const diff = Math.abs(s - ideal);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = s;
    }
  }
  return bestDiff <= MAX_SNAP_DISTANCE ? best : ideal;
}
