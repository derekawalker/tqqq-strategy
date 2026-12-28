import { describe, it, expect, beforeEach, vi } from "vitest";
import { EMPTY_BROKER_DATA } from "./accountData";
import { clearBrokerCache, isBrokerData, readBrokerCache, writeBrokerCache } from "./brokerCache";

const DAY = 86_400_000;
const data = { ...EMPTY_BROKER_DATA, tqqqShares: { S1: 10 } };

describe("broker cache", () => {
  let store: Map<string, string>;
  beforeEach(() => {
    store = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
  });

  it("returns what was saved, per broker", () => {
    writeBrokerCache("schwab", { data, at: 1000 });
    expect(readBrokerCache("schwab", 2000)).toEqual({ data, at: 1000 });
    expect(readBrokerCache("tastytrade", 2000)).toBeNull();
  });

  it("ignores copies that are too old, corrupt or from another version", () => {
    writeBrokerCache("schwab", { data, at: 0 });
    expect(readBrokerCache("schwab", 8 * DAY)).toBeNull();
    store.set("brokerData:schwab", "{oops");
    expect(readBrokerCache("schwab", 1)).toBeNull();
    store.set("brokerData:schwab", JSON.stringify({ at: 0, data: { filledOrders: [] } }));
    expect(readBrokerCache("schwab", 1)).toBeNull();
  });

  it("clears every broker", () => {
    writeBrokerCache("schwab", { data, at: 0 });
    writeBrokerCache("tastytrade", { data, at: 0 });
    clearBrokerCache();
    expect(store.size).toBe(0);
  });

  it("doesn't take an error response for data", () => {
    expect(isBrokerData({ error: "x" })).toBe(false);
    expect(isBrokerData(null)).toBe(false);
    expect(isBrokerData(data)).toBe(true);
  });
});
