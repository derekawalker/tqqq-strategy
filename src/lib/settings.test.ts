import { describe, it, expect, vi, beforeEach } from "vitest";

const result = vi.hoisted(() => ({ read: {} as object, write: {} as object }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => result.read }) }),
      upsert: async () => result.write,
    }),
  }),
}));

import { readSetting, writeSetting } from "./settings";

describe("settings store", () => {
  beforeEach(() => {
    result.read = { data: null, error: null };
    result.write = { error: null };
  });

  it("returns null for a key that was never saved", async () => {
    expect(await readSetting("balanceHistory")).toBeNull();
  });

  // Regression: a failed read used to look like "nothing saved", and the app then saved a
  // one-day balance history over the real one.
  it("throws when the read fails", async () => {
    result.read = { data: null, error: { message: "timeout" } };
    await expect(readSetting("balanceHistory")).rejects.toThrow("timeout");
  });

  it("throws when the write fails", async () => {
    result.write = { error: { message: "timeout" } };
    await expect(writeSetting("accounts", [])).rejects.toThrow("timeout");
  });
});
