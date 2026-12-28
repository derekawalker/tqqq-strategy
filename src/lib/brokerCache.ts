/**
 * The last broker data this device loaded, so pages can open with it while live data loads.
 * Display only: it may be out of date, so nothing may be ordered or saved from it.
 * Holds account data, so it's cleared when the login session ends (see the login page).
 */

import { EMPTY_BROKER_DATA, type BrokerData } from "@/lib/accountData";
import type { Broker } from "@/lib/accounts";

export interface CachedBrokerData {
  data: BrokerData;
  /** When it was loaded from the broker (Unix ms). */
  at: number;
}

const MAX_AGE_MS = 7 * 86_400_000;
const BROKERS: Broker[] = ["schwab", "tastytrade"];
const keyFor = (broker: Broker) => `brokerData:${broker}`;

/** True for a complete payload — not an error response, or a copy saved by an older version. */
export function isBrokerData(d: unknown): d is BrokerData {
  if (typeof d !== "object" || d === null) return false;
  return Object.entries(EMPTY_BROKER_DATA).every(([key, empty]) => {
    const value = (d as Record<string, unknown>)[key];
    return typeof value === "object" && value !== null && Array.isArray(value) === Array.isArray(empty);
  });
}

export function readBrokerCache(broker: Broker, now = Date.now()): CachedBrokerData | null {
  try {
    const saved = JSON.parse(localStorage.getItem(keyFor(broker)) ?? "null") as CachedBrokerData | null;
    if (!saved || !(now - saved.at < MAX_AGE_MS) || !isBrokerData(saved.data)) return null;
    return { data: saved.data, at: saved.at };
  } catch {
    return null;
  }
}

export function writeBrokerCache(broker: Broker, saved: CachedBrokerData): void {
  try {
    localStorage.setItem(keyFor(broker), JSON.stringify(saved));
  } catch {
    // Storage full or blocked: drop the older copy rather than keep showing it.
    try {
      localStorage.removeItem(keyFor(broker));
    } catch {}
  }
}

export function clearBrokerCache(): void {
  try {
    for (const b of BROKERS) localStorage.removeItem(keyFor(b));
  } catch {}
}
