import { isTrackedOptionUnderlying, isReadableOptionType } from "@/lib/trackedSymbols";
import type {
  FilledOrder,
  FilledOptionOrder,
  WorkingOrder,
  OptionPosition,
  ExpiredOptionOrder,
} from "@/lib/schwab/parse";

export type { FilledOrder, FilledOptionOrder, WorkingOrder, OptionPosition, ExpiredOptionOrder };

// Parses the trailing YYMMDDCPPPPPPPP portion of a tastytrade OCC symbol.
// tastytrade symbols look like "TQQQ  250117C00085000" (root padded to 6 chars).
function parseOccTail(sym: string): { putCall: "CALL" | "PUT"; strike: number; expiry: string } | null {
  const m = sym.match(/(\d{6})([CP])(\d{8})$/);
  if (!m) return null;
  const [, date, pc, strikeRaw] = m;
  return {
    putCall: pc === "C" ? "CALL" : "PUT",
    strike: parseInt(strikeRaw, 10) / 1000,
    expiry: `20${date.slice(0, 2)}-${date.slice(2, 4)}-${date.slice(4, 6)}`,
  };
}

function actionToInstruction(action: string): FilledOptionOrder["instruction"] | null {
  switch (action) {
    case "Sell to Open": return "SELL_TO_OPEN";
    case "Buy to Close": return "BUY_TO_CLOSE";
    case "Buy to Open": return "BUY_TO_OPEN";
    case "Sell to Close": return "SELL_TO_CLOSE";
    default: return null;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function legFillTotals(leg: any): { totalValue: number; totalQty: number } {
  let totalValue = 0, totalQty = 0;
  for (const fill of leg.fills ?? []) {
    const qty = parseFloat(fill.quantity ?? "0");
    const price = parseFloat(fill["fill-price"] ?? "0");
    totalQty += qty;
    totalValue += qty * price;
  }
  return { totalValue, totalQty };
}

const PARTIAL_FILL_WINDOW_MS = 10 * 60 * 1000;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const tqqqLeg = (order: any) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (order.legs ?? []).find((l: any) => l["instrument-type"] === "Equity" && l.symbol === "TQQQ");

/**
 * tastytrade sometimes splits one order across several order records (1 share + 221 shares of a
 * 222-share level). Merge those back into one lot.
 *
 * Only records with the same limit price are pieces of one order: neighbouring levels rest at
 * different prices, so when several fill within minutes on a gap they must stay separate lots.
 * Two records with the same share count are duplicate orders, not pieces, and also stay separate.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mergePartialFills(orders: any[]): any[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const timeOf = (o: any) => new Date(o["terminal-at"] ?? o["received-at"] ?? 0).getTime();
  const other = orders.filter((o) => !tqqqLeg(o));
  const equity = orders.filter(tqqqLeg).sort((a, b) => timeOf(a) - timeOf(b));

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const groups: any[][] = [];
  for (const o of equity) {
    const group = groups.find(
      ([base]) =>
        timeOf(o) - timeOf(base) <= PARTIAL_FILL_WINDOW_MS &&
        tqqqLeg(o).action === tqqqLeg(base).action &&
        parseFloat(o.price ?? "0") === parseFloat(base.price ?? "0") &&
        parseFloat(o.quantity ?? "0") !== parseFloat(base.quantity ?? "0"),
    );
    if (group) group.push(o);
    else groups.push([o]);
  }

  return [
    ...other,
    ...groups.map((group) => {
      const [base] = group;
      if (group.length === 1) return base;
      const fills = group.flatMap((o) => tqqqLeg(o).fills ?? []);
      return {
        ...base,
        status: "Filled",
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        legs: base.legs.map((l: any) => (l === tqqqLeg(base) ? { ...l, fills } : l)),
        "terminal-at": group[group.length - 1]["terminal-at"] ?? base["terminal-at"],
      };
    }),
  ];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseFilledOrder(order: any, accountNumber: string): FilledOrder | null {
  if (order.status !== "Filled") return null;
  const leg = tqqqLeg(order);
  if (!leg) return null;

  const { totalValue, totalQty } = legFillTotals(leg);
  if (totalQty === 0) return null;

  const side: "BUY" | "SELL" = (leg.action as string).startsWith("Buy") ? "BUY" : "SELL";
  const fillPrice = totalValue / totalQty;
  const limitPrice = parseFloat(order.price ?? "");
  return {
    orderId: order.id,
    accountNumber,
    side,
    shares: totalQty,
    fillPrice,
    ...(limitPrice > 0 && { limitPrice }),
    total: fillPrice * totalQty,
    fees: 0,
    time: order["terminal-at"] ?? order["received-at"],
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseFilledOptionOrder(order: any, accountNumber: string): FilledOptionOrder[] {
  if (order.status !== "Filled") return [];
  const result: FilledOptionOrder[] = [];
  for (const leg of order.legs ?? []) {
    if (!isReadableOptionType(leg["instrument-type"])) continue;
    const sym: string = leg.symbol ?? "";
    // OCC root is the symbol padded to 6 chars, e.g. "TQQQ  …" / "VIX   …".
    const underlyingSymbol = sym.slice(0, 6).trim();
    if (!isTrackedOptionUnderlying(underlyingSymbol)) continue;
    const instruction = actionToInstruction(leg.action ?? "");
    if (!instruction) continue;
    const { totalValue, totalQty } = legFillTotals(leg);
    if (totalQty === 0) continue;
    const fillPrice = totalValue / totalQty;
    const gross = fillPrice * totalQty * 100;
    const isDebit = instruction === "BUY_TO_CLOSE" || instruction === "BUY_TO_OPEN";
    result.push({
      orderId: order.id,
      accountNumber,
      instruction,
      underlyingSymbol,
      symbol: sym.trim(),
      contracts: totalQty,
      fillPrice,
      total: isDebit ? -gross : gross,
      fees: 0,
      time: order["terminal-at"] ?? order["received-at"],
    });
  }
  return result;
}

/** Received → Routed → In Flight → Live: an order is open from the moment it's accepted. */
export const OPEN_ORDER_STATUSES = ["Live", "Pending", "Received", "Routed", "In Flight"];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseWorkingOrder(order: any, accountNumber: string): WorkingOrder | null {
  if (!OPEN_ORDER_STATUSES.includes(order.status)) return null;
  const leg = tqqqLeg(order);
  if (!leg) return null;
  const side: "BUY" | "SELL" = (leg.action as string).startsWith("Buy") ? "BUY" : "SELL";
  return {
    orderId: order.id,
    accountNumber,
    side,
    shares: parseFloat(leg.quantity ?? "0"),
    limitPrice: parseFloat(order.price ?? "0"),
    enteredTime: order["received-at"] ?? order["updated-at"],
    status: order.status,
  };
}

export function parseOptionPosition(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  pos: any,
  accountNumber: string,
  openedAtMap: Map<string, string>,
): OptionPosition | null {
  if (!isReadableOptionType(pos["instrument-type"])) return null;
  const underlyingSymbol: string = pos["underlying-symbol"] ?? "";
  if (!isTrackedOptionUnderlying(underlyingSymbol)) return null;
  const sym: string = pos.symbol ?? "";
  const parsed = parseOccTail(sym);
  if (!parsed) return null;
  const qty = parseFloat(pos.quantity ?? "0");
  const direction: string = pos["quantity-direction"] ?? "";
  const shortQty = direction === "Short" ? qty : 0;
  const longQty = direction === "Long" ? qty : 0;
  if (shortQty === 0 && longQty === 0) return null;
  const closePrice = parseFloat(pos["close-price"] ?? "0");
  const multiplier = parseFloat(pos["multiplier"] ?? "100");
  // Short options are a liability — negative market value matches Schwab's convention
  const marketValue = direction === "Short"
    ? -(closePrice * multiplier * qty)
    : closePrice * multiplier * qty;
  return {
    accountNumber,
    symbol: sym.trim(),
    underlyingSymbol,
    putCall: parsed.putCall,
    strike: parsed.strike,
    expiry: parsed.expiry,
    shortQty,
    longQty,
    marketValue,
    averagePrice: parseFloat(pos["average-open-price"] ?? "0"),
    openedAt: openedAtMap.get(sym.trim()) ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseExpiredOptionOrder(tx: any, accountNumber: string): ExpiredOptionOrder | null {
  if (tx["transaction-type"] !== "Receive Deliver") return null;
  if (tx["transaction-sub-type"] !== "Expiration") return null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const legs: any[] = tx.legs ?? [];
  const leg = legs.find((l) => {
    const sym: string = l.symbol ?? "";
    return (
      isReadableOptionType(l["instrument-type"]) &&
      isTrackedOptionUnderlying(sym.slice(0, 6).trim())
    );
  });
  if (!leg) return null;
  return {
    activityId: tx.id,
    accountNumber,
    symbol: (leg.symbol as string).trim(),
    contracts: Math.abs(parseFloat(leg.quantity ?? "1")),
    time: tx["executed-at"],
  };
}

// Dividends, interest, and cash transfers all arrive as "Money Movement"
// transactions distinguished by sub-type (dividends/interest are NOT top-level
// transaction types in the tastytrade API).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseTransaction(tx: any, accountNumber: string) {
  if ((tx["transaction-type"] ?? "") !== "Money Movement") return null;
  const subType: string = tx["transaction-sub-type"] ?? "";
  const symbol: string | null = tx.symbol ?? tx["underlying-symbol"] ?? null;

  let category: "dividend" | "interest" | "transfer";
  if (subType === "Dividend") {
    // Only TQQQ dividends — money market fund distributions etc. are excluded.
    if (symbol !== "TQQQ") return null;
    category = "dividend";
  } else if (subType === "Credit Interest" || subType === "Debit Interest") {
    category = "interest";
  } else if (subType === "Deposit" || subType === "Withdrawal") {
    category = "transfer";
  } else {
    return null;
  }

  const netValue = parseFloat(tx["net-value"] ?? "0");
  if (netValue === 0) return null;
  const effect: string = tx["net-value-effect"] ?? "Credit";
  const amount = effect === "Debit" ? -netValue : netValue;
  return {
    activityId: tx.id,
    accountNumber,
    time: tx["executed-at"],
    description: tx.description ?? "",
    symbol,
    amount,
    category,
  };
}
