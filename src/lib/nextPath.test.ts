import { describe, it, expect } from "vitest";
import { loginPath, safeNextPath } from "./nextPath";

describe("safeNextPath", () => {
  it("keeps paths inside the app", () => {
    expect(safeNextPath("/options")).toBe("/options");
    expect(safeNextPath("/options?testAlerts=1")).toBe("/options?testAlerts=1");
  });

  it("falls back to the dashboard for anything that could leave the site", () => {
    for (const bad of [null, "", "options", "https://evil.com", "//evil.com", "/\\evil.com", "/\t/evil.com", "javascript:alert(1)"])
      expect(safeNextPath(bad)).toBe("/");
  });

  it("never returns to the login page or an API route", () => {
    expect(safeNextPath("/login?next=/login")).toBe("/");
    expect(safeNextPath("/api/auth/login")).toBe("/");
  });
});

describe("loginPath", () => {
  it("carries the page along, and leaves the dashboard out", () => {
    expect(loginPath("/options?a=1")).toBe("/login?next=%2Foptions%3Fa%3D1");
    expect(loginPath("/")).toBe("/login");
  });
});
