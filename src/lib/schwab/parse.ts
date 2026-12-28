import { isTrackedOptionUnderlying } from "@/lib/trackedSymbols";

export interface FilledOrder {
  orderId: number;
  accountNumber: string;
  side: "BUY" | "SELL";
  shares: number;
  fillPrice: number;
  /** The order's limit price. Matches the level exactly, where a gap fill's price can land nearer a neighbour. */
  limitPrice?: number;
  total: number;
  fees: number;  // negative — total regulatory/commission cost for this order
  time: string;
}

export interface OptionPosition {
  accountNumber: string;
  symbol: string;
  underlyingSymbol: string; // "TQQQ" (ladder), "QQQ" or "VIX"
  putCall: "CALL" | "PUT";
  strike: number;
  expiry: string;         // "YYYY-MM-DD"
  shortQty: number;
  longQty: number;        // > 0 means accidental BUY_TO_OPEN
  marketValue: number;    // current mark (negative = liability)
  averagePrice: number;   // credit received per share when opened
  openedAt: string | null;
}

export interface FilledOptionOrder {
  orderId: number;
  accountNumber: string;
  instruction: "SELL_TO_OPEN" | "BUY_TO_CLOSE" | "BUY_TO_OPEN" | "SELL_TO_CLOSE";
  underlyingSymbol: string; // "TQQQ" (ladder), "QQQ" or "VIX"
  symbol: string;
  contracts: number;
  fillPrice: number;  // per share (×100 for total per contract)
  total: number;      // positive = credit received, negative = debit paid
  fees: number;       // negative — prorated share of order fees for this leg
  time: string;
}

export interface WorkingOrder {
  orderId: number;
  accountNumber: string;
  side: "BUY" | "SELL";
  shares: number;
  limitPrice: number;
  enteredTime: string;
  status: string;
}

/** Contracts closed without a trade: expired, assigned or exercised. */
export interface ExpiredOptionOrder {
  activityId: number;
  /** Which kind of position closed, when the broker says. */
  side?: "sold" | "bought";
  /** Set when the contract turned into shares instead of expiring. */
  how?: "assigned" | "exercised";
  accountNumber: string;
  symbol: string;
  contracts: number;
  time: string;
}

// ── Raw Schwab API shapes ────────────────────────────────────────────────────
// Minimal structural types for the slices of the Schwab payloads we read. Only the
// fields we touch are declared; everything is optional because the API omits fields
// depending on order/asset type.

interface RawInstrument {
  symbol?: string;
  underlyingSymbol?: string;
  assetType?: string;
  putCall?: string;
  strikePrice?: number;
  expirationDate?: string;
}

interface RawOrderLeg {
  orderLegType?: string;
  instruction?: string;
  legId?: number;
  instrument?: RawInstrument;
}

interface RawExecutionLeg {
  legId: number;
  price: number;
  quantity: number;
}

interface RawOrderActivity {
  executionType?: string;
  executionLegs?: RawExecutionLeg[];
}

export interface RawSchwabOrder {
  orderId: number;
  status?: string;
  closeTime: string;
  enteredTime: string;
  quantity?: number;
  price?: number;
  orderLegCollection?: RawOrderLeg[];
  orderActivityCollection?: RawOrderActivity[];
  childOrderStrategies?: RawSchwabOrder[];
}

interface RawTransferItem {
  instrument?: RawInstrument;
  amount?: number;
  feeType?: string;
}

export interface RawSchwabTransaction {
  type?: string;
  description?: string;
  activityId: number;
  time: string;
  transferItems?: RawTransferItem[];
}

export function parseExpiredOptionOrder(tx: RawSchwabTransaction, accountNumber: string): ExpiredOptionOrder | null {
  if (tx.type !== "RECEIVE_AND_DELIVER") return null;
  const desc: string = tx.description ?? "";
  if (!desc.toLowerCase().includes("removed due to expiration")) return null;
  const item = tx.transferItems?.[0];
  if (!item) return null;
  const instr = item.instrument;
  if (instr?.assetType !== "OPTION" || !isTrackedOptionUnderlying(instr?.underlyingSymbol)) return null;
  return {
    activityId: tx.activityId,
    accountNumber,
    symbol: instr.symbol ?? "",
    contracts: item.amount ?? 1,
    time: tx.time,
  };
}

/**
 * Flatten trigger/OCO chains into one list, de-duplicated by orderId. Schwab returns a child
 * order nested under its parent in one query and top-level in another (e.g. adjacent date
 * windows, or WORKING vs PENDING_ACTIVATION), so the same order can arrive more than once.
 */
export function flattenOrders(orders: RawSchwabOrder[]): RawSchwabOrder[] {
  const seen = new Set<number>();
  const result: RawSchwabOrder[] = [];
  const walk = (list: RawSchwabOrder[]) => {
    for (const order of list) {
      if (seen.has(order.orderId)) continue;
      seen.add(order.orderId);
      result.push(order);
      if (order.childOrderStrategies?.length) walk(order.childOrderStrategies);
    }
  };
  walk(orders);
  return result;
}

export function parseFilledOrder(order: RawSchwabOrder, accountNumber: string): FilledOrder | null {
  if (order.status !== "FILLED") return null;
  const leg = order.orderLegCollection?.[0];
  if (!leg || leg.instrument?.symbol !== "TQQQ" || leg.orderLegType !== "EQUITY") return null;

  const side: "BUY" | "SELL" = leg.instruction === "BUY" ? "BUY" : "SELL";
  let totalValue = 0;
  let totalShares = 0;
  for (const activity of order.orderActivityCollection ?? []) {
    if (activity.executionType !== "FILL") continue;
    for (const execLeg of activity.executionLegs ?? []) {
      totalValue += execLeg.price * execLeg.quantity;
      totalShares += execLeg.quantity;
    }
  }
  if (totalShares === 0) return null;

  const fillPrice = totalValue / totalShares;
  return {
    orderId: order.orderId, accountNumber, side, shares: totalShares, fillPrice,
    ...(typeof order.price === "number" ? { limitPrice: order.price } : {}),
    total: fillPrice * totalShares, fees: 0, time: order.closeTime,
  };
}

export function parseFilledOptionOrder(order: RawSchwabOrder, accountNumber: string): FilledOptionOrder[] {
  if (order.status !== "FILLED") return [];

  const legs: RawOrderLeg[] = order.orderLegCollection ?? [];
  const optionLegs = legs.filter((leg) =>
    leg.orderLegType === "OPTION" &&
    isTrackedOptionUnderlying(leg.instrument?.underlyingSymbol) &&
    ["SELL_TO_OPEN", "BUY_TO_CLOSE", "BUY_TO_OPEN", "SELL_TO_CLOSE"].includes(leg.instruction ?? "")
  );
  if (optionLegs.length === 0) return [];

  // Build per-legId fill totals from execution legs
  const legFills = new Map<number, { totalValue: number; totalContracts: number }>();
  for (const activity of order.orderActivityCollection ?? []) {
    if (activity.executionType !== "FILL") continue;
    for (const execLeg of activity.executionLegs ?? []) {
      const legId: number = execLeg.legId;
      if (!legFills.has(legId)) legFills.set(legId, { totalValue: 0, totalContracts: 0 });
      const fill = legFills.get(legId)!;
      fill.totalValue += execLeg.price * execLeg.quantity;
      fill.totalContracts += execLeg.quantity;
    }
  }

  const result: FilledOptionOrder[] = [];
  for (const leg of optionLegs) {
    const instruction = leg.instruction as FilledOptionOrder["instruction"];
    const symbol: string = leg.instrument?.symbol ?? "";
    const underlyingSymbol: string = leg.instrument?.underlyingSymbol ?? "";
    const fill = leg.legId != null ? legFills.get(leg.legId) : undefined;

    let totalValue = 0;
    let totalContracts = 0;
    if (fill) {
      totalValue = fill.totalValue;
      totalContracts = fill.totalContracts;
    } else if (optionLegs.length === 1) {
      // Single-leg order without legId matching — sum all execution legs (fallback)
      for (const activity of order.orderActivityCollection ?? []) {
        if (activity.executionType !== "FILL") continue;
        for (const execLeg of activity.executionLegs ?? []) {
          totalValue += execLeg.price * execLeg.quantity;
          totalContracts += execLeg.quantity;
        }
      }
    }

    if (totalContracts === 0) continue;

    const fillPrice = totalValue / totalContracts;
    const gross = fillPrice * totalContracts * 100;
    const isDebit = instruction === "BUY_TO_CLOSE" || instruction === "BUY_TO_OPEN";
    const total = isDebit ? -gross : gross;

    result.push({ orderId: order.orderId, accountNumber, instruction, underlyingSymbol, symbol, contracts: totalContracts, fillPrice, total, fees: 0, time: order.closeTime });
  }
  return result;
}

export function parseWorkingOrder(order: RawSchwabOrder, accountNumber: string): WorkingOrder | null {
  if (!["WORKING", "QUEUED", "ACCEPTED", "PENDING_ACTIVATION", "AWAITING_PARENT_ORDER"].includes(order.status ?? "")) return null;
  const leg = order.orderLegCollection?.[0];
  if (!leg || leg.instrument?.symbol !== "TQQQ" || leg.orderLegType !== "EQUITY") return null;

  const side: "BUY" | "SELL" = leg.instruction === "BUY" ? "BUY" : "SELL";
  return {
    orderId: order.orderId,
    accountNumber,
    side,
    shares: order.quantity ?? 0,
    limitPrice: order.price ?? 0,
    enteredTime: order.enteredTime,
    status: order.status ?? "",
  };
}

/**
 * Tracked-underlying option positions from a Schwab account's `positions`
 * array. `openedAt` comes from the caller's fill history when it has one.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseOptionPositions(positions: any[], accountNumber: string, openedAt?: Map<string, string>): OptionPosition[] {
  const out: OptionPosition[] = [];
  for (const p of positions) {
    if (p.instrument?.assetType !== "OPTION") continue;
    if (!isTrackedOptionUnderlying(p.instrument?.underlyingSymbol)) continue;
    if (!((p.shortQuantity ?? 0) > 0 || (p.longQuantity ?? 0) > 0)) continue;
    const sym: string = p.instrument?.symbol ?? "";
    const occMatch = sym.match(/^.{6}(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/);
    let strike: number = p.instrument?.strikePrice ?? 0;
    let expiry: string = (p.instrument?.expirationDate as string)?.slice(0, 10) ?? "";
    if (occMatch) {
      const [, yy, mm, dd, , strikeRaw] = occMatch;
      if (!strike) strike = parseInt(strikeRaw, 10) / 1000;
      if (!expiry) expiry = `20${yy}-${mm}-${dd}`;
    }
    if (!strike) continue;
    const putCallRaw: string = p.instrument?.putCall ?? (occMatch?.[4] === "C" ? "CALL" : "PUT");
    out.push({
      accountNumber,
      symbol: sym,
      underlyingSymbol: p.instrument?.underlyingSymbol ?? "TQQQ",
      putCall: putCallRaw === "CALL" ? "CALL" : "PUT",
      strike,
      expiry,
      shortQty: p.shortQuantity ?? 0,
      longQty: p.longQuantity ?? 0,
      marketValue: p.marketValue ?? 0,
      averagePrice: p.averagePrice ?? 0,
      openedAt: openedAt?.get(sym) ?? null,
    });
  }
  return out;
}
