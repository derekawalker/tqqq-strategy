/** Orders queued on the working-orders page. Each one carries the account it was queued for. */
export interface QueuedOrder {
  accountNumber: string;
  side: "BUY" | "SELL";
  shares: number;
  price: number;
}

export interface QueuedCancel extends QueuedOrder {
  orderId: string;
}

export interface QueueResult {
  /** Items the broker accepted. Everything else stays queued. */
  done: Set<QueuedOrder>;
  errors: string[];
}

function errorText(json: unknown): string {
  const raw = (json as { error?: unknown } | null)?.error;
  if (typeof raw === "string") return raw;
  const e = raw as { message?: string; error?: unknown; errors?: { message?: string }[] } | null | undefined;
  // tastytrade nests its own error object inside ours
  const inner = e?.error as { message?: string; errors?: { message?: string }[] } | string | undefined;
  if (typeof inner === "string") return inner;
  return (
    e?.errors?.[0]?.message ?? inner?.errors?.[0]?.message ?? e?.message ?? inner?.message ?? "failed"
  );
}

async function send(method: "POST" | "DELETE", body: object): Promise<string | null> {
  try {
    const res = await fetch("/api/tastytrade/orders", {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return res.ok ? null : errorText(await res.json().catch(() => null));
  } catch {
    // The request may have reached the broker before the connection dropped.
    return "Network error. Check your open orders before trying again";
  }
}

/**
 * Send the cancellations, then the new orders. A new order often replaces a cancelled one, so if
 * any cancellation fails no new order is sent: both would be open at once.
 */
export async function submitOrderQueue(
  cancels: QueuedCancel[],
  places: QueuedOrder[],
  /** Called with how many have been answered so far. */
  onProgress?: (sent: number) => void,
): Promise<QueueResult> {
  let sent = 0;
  const done = new Set<QueuedOrder>();
  const errors: string[] = [];

  for (const order of cancels) {
    const error = await send("DELETE", { orderId: order.orderId, accountNumber: order.accountNumber });
    onProgress?.(++sent);
    if (error === null) done.add(order);
    else errors.push(`Cancel ${order.side} ${order.shares}: ${error}`);
  }

  if (errors.length > 0) {
    if (places.length > 0) {
      errors.push("New orders were not placed because a cancellation failed. Retry it, or remove it from the queue.");
    }
    return { done, errors };
  }

  for (const order of places) {
    const { accountNumber, side, shares, price } = order;
    const error = await send("POST", { accountNumber, side, shares, price });
    onProgress?.(++sent);
    if (error === null) done.add(order);
    else errors.push(`${side} ${shares}: ${error}`);
  }
  return { done, errors };
}
