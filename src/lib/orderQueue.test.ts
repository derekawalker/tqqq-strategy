import { describe, it, expect, vi, afterEach } from "vitest";
import { submitOrderQueue, type QueuedCancel, type QueuedOrder } from "./orderQueue";

const place = (accountNumber: string, shares = 10): QueuedOrder => ({ accountNumber, side: "BUY", shares, price: 50 });
const cancel = (accountNumber: string, orderId: string): QueuedCancel => ({ ...place(accountNumber), orderId });

/** Fake API: `reply` returns null to accept a request, or an error body to refuse it. */
function api(reply: (method: string, body: Record<string, unknown>) => object | null) {
  const calls: { method: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: { method: string; body: string }) => {
    const body = JSON.parse(init.body);
    calls.push({ method: init.method, body });
    const error = reply(init.method, body);
    return Response.json(error ?? {}, { status: error ? 422 : 200 });
  });
  return calls;
}
afterEach(() => vi.unstubAllGlobals());

describe("submitOrderQueue", () => {
  it("sends each order to the account it was queued for, cancellations first", async () => {
    const calls = api(() => null);
    const c = cancel("A", "1");
    const p = place("B");
    const { done, errors } = await submitOrderQueue([c], [p]);
    expect(calls.map((x) => [x.method, x.body.accountNumber])).toEqual([["DELETE", "A"], ["POST", "B"]]);
    expect([...done]).toEqual([c, p]);
    expect(errors).toEqual([]);
  });

  it("places nothing when a cancellation fails, and keeps those orders queued", async () => {
    const calls = api((_m, body) => (body.orderId === "2" ? { error: "Order already filled" } : null));
    const ok = cancel("A", "1");
    const { done, errors } = await submitOrderQueue([ok, cancel("A", "2")], [place("A")]);
    expect(calls.every((x) => x.method === "DELETE")).toBe(true);
    expect([...done]).toEqual([ok]);
    expect(errors[0]).toContain("Order already filled");
    expect(errors[1]).toContain("not placed");
  });

  it("keeps only the refused order when placing, and shows the broker's reason", async () => {
    api((_m, body) => (body.shares === 11 ? { error: { error: { message: "Too big", errors: [{ message: "Not enough cash" }] } } } : null));
    const [a, b, c] = [place("A", 10), place("A", 11), place("A", 12)];
    const { done, errors } = await submitOrderQueue([], [a, b, c]);
    expect([...done]).toEqual([a, c]);
    expect(errors).toEqual(["BUY 11: Not enough cash"]);
  });

  it("reports progress as each item is answered, refused ones included", async () => {
    api((_m, body) => (body.shares === 11 ? { error: "No" } : null));
    const seen: number[] = [];
    await submitOrderQueue([cancel("A", "1")], [place("A", 11), place("A", 12)], (sent) => seen.push(sent));
    expect(seen).toEqual([1, 2, 3]);
  });

  it("warns to check open orders when the connection drops", async () => {
    vi.stubGlobal("fetch", async () => { throw new Error("offline"); });
    const { done, errors } = await submitOrderQueue([], [place("A")]);
    expect(done.size).toBe(0);
    expect(errors[0]).toContain("Check your open orders");
  });
});
