import { tastyFetch } from "@/lib/tastytrade/client";
import { getAccountNumbers } from "@/lib/tastytrade/positions";
import { hasTastytradeCredentials } from "@/lib/tastytrade/config";
import { getOptionMarks } from "@/lib/tastytrade/quotes";
import {
  mergePartialFills,
  parseFilledOrder,
  parseFilledOptionOrder,
  parseWorkingOrder,
  parseOptionPosition,
  parseExpiredOptionOrder,
  parseTransaction,
  FilledOrder,
  FilledOptionOrder,
  WorkingOrder,
  OptionPosition,
  ExpiredOptionOrder,
} from "@/lib/tastytrade/parse";
import { combineAccounts, type AccountBalance, type AccountSlice, type BrokerData, type Transaction } from "@/lib/accountData";
import { getCached, setCached } from "@/lib/ttlCache";
import { singleFlight } from "@/lib/singleFlight";
import { loadAccountHistory, optionOpenDates, type AccountHistory } from "@/lib/accountHistory";

const CACHE_KEY = "tastytrade-data";
const CACHE_TTL_MS = 30_000;

const MONEY_MARKET_SYMBOLS = ["SGOV", "BIL", "SHV"];

// The orders endpoint accepts per-page up to 200 (250 is rejected), which halves
// the page count over a 365-day window.
const ORDERS_PER_PAGE = 200;
const PAGE_CONCURRENCY = 8;
const MAX_PAGES = 50; // sanity cap — 10,000 records at ORDERS_PER_PAGE

/**
 * Fetch every page of a paginated tastytrade endpoint.
 *
 * Page 0's `pagination.total-pages` says exactly how many pages exist, so the
 * rest are requested in bounded-concurrency waves. The previous version probed
 * blindly in fixed batches of 5 until it saw an empty page, which both
 * over-fetched (5 requests minimum for a single-page result) and treated a
 * failed page as end-of-data — silently truncating order history.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function fetchAllPages(baseUrl: string, perPage?: number): Promise<any[]> {
  const sep = baseUrl.includes("?") ? "&" : "?";
  const pageUrl = (p: number) =>
    `${baseUrl}${sep}page-offset=${p}${perPage ? `&per-page=${perPage}` : ""}`;

  const getPage = async (p: number) => {
    const res = await tastyFetch(pageUrl(p));
    // Fail loudly: a dropped page would silently corrupt the order ledger.
    if (!res.ok) throw new Error(`page ${p} of ${baseUrl} failed: ${res.status}`);
    const json = await res.json();
    return {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      items: (json?.data?.items ?? []) as any[],
      totalPages: Number(json?.pagination?.["total-pages"] ?? 1),
    };
  };

  const first = await getPage(0);
  const totalPages = Math.min(first.totalPages || 1, MAX_PAGES);
  if (totalPages <= 1) return first.items;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const all: any[] = [...first.items];
  for (let start = 1; start < totalPages; start += PAGE_CONCURRENCY) {
    const batch: number[] = [];
    for (let p = start; p < Math.min(start + PAGE_CONCURRENCY, totalPages); p++) batch.push(p);
    const pages = await Promise.all(batch.map(getPage));
    for (const page of pages) all.push(...page.items);
  }
  return all;
}

/** Fills, option fills, expirations and money movements in [from, to] — the part stored by accountHistory. */
async function fetchHistory(accountNumber: string, fromDate: Date, toDate: Date): Promise<AccountHistory> {
  const from = fromDate.toISOString().slice(0, 10);
  const to = toDate.toISOString().slice(0, 10);
  const [filledRaw, rxDeliverRaw, moneyMovementRaw] = await Promise.all([
    fetchAllPages(`/accounts/${accountNumber}/orders?status[]=Filled&status[]=Partially+Filled&start-date=${from}&end-date=${to}`, ORDERS_PER_PAGE),
    fetchAllPages(`/accounts/${accountNumber}/transactions?types[]=Receive+Deliver&start-date=${from}&end-date=${to}`),
    fetchAllPages(`/accounts/${accountNumber}/transactions?types[]=Money+Movement&start-date=${from}&end-date=${to}`),
  ]);

  const mergedRaw = mergePartialFills(filledRaw);

  const filled: FilledOrder[] = mergedRaw
    .map((o) => parseFilledOrder(o, accountNumber))
    .filter((o): o is FilledOrder => o !== null);

  const filledOptions: FilledOptionOrder[] = mergedRaw.flatMap((o) =>
    parseFilledOptionOrder(o, accountNumber),
  );

  const expiredOptions: ExpiredOptionOrder[] = rxDeliverRaw
    .map((tx) => parseExpiredOptionOrder(tx, accountNumber))
    .filter((o): o is ExpiredOptionOrder => o !== null);

  const transactions: Transaction[] = moneyMovementRaw
    .map((tx) => parseTransaction(tx, accountNumber))
    .filter((t): t is Transaction => t !== null);

  return { filled, filledOptions, expiredOptions, transactions };
}

async function fetchAccountData(accountNumber: string): Promise<AccountSlice> {
  const [history, workingRes, positionsRes, balanceRes] = await Promise.all([
    loadAccountHistory("tastytrade", accountNumber, (f, t) => fetchHistory(accountNumber, f, t)),
    tastyFetch(`/accounts/${accountNumber}/orders?status[]=Live&status[]=Pending&status[]=Received`),
    tastyFetch(`/accounts/${accountNumber}/positions`),
    tastyFetch(`/accounts/${accountNumber}/balances`),
  ]);
  const { filled, filledOptions, expiredOptions, transactions } = history;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const workingRaw: any[] = workingRes.ok ? (await workingRes.json()).data?.items ?? [] : [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const positionsRaw: any[] = positionsRes.ok ? (await positionsRes.json()).data?.items ?? [] : [];
  const balanceData = balanceRes.ok ? (await balanceRes.json()).data : null;

  const openedAtMap = optionOpenDates(filledOptions);

  const working: WorkingOrder[] = workingRaw
    .map((o) => parseWorkingOrder(o, accountNumber))
    .filter((o): o is WorkingOrder => o !== null);

  const optionsRaw: OptionPosition[] = positionsRaw
    .map((p) => parseOptionPosition(p, accountNumber, openedAtMap))
    .filter((p): p is OptionPosition => p !== null);

  // TQQQ equity position
  const tqqqPos = positionsRaw.find(
    (p) => p["instrument-type"] === "Equity" && p.symbol === "TQQQ",
  );
  const tqqqShares: number = tqqqPos ? parseFloat(tqqqPos.quantity ?? "0") : 0;
  const tqqqAvgPrice: number = tqqqPos ? parseFloat(tqqqPos["average-open-price"] ?? "0") : 0;

  // Balance breakdown from positions
  let tqqqValue = 0, moneyMarketValue = 0, optionsValue = 0, otherValue = 0;
  for (const p of positionsRaw) {
    const sym: string = p.symbol ?? "";
    const type: string = p["instrument-type"] ?? "";
    const qty = parseFloat(p.quantity ?? "0");
    const multiplier = parseFloat(p.multiplier ?? "1");
    const closePrice = parseFloat(p["close-price"] ?? "0");
    const mv = Math.abs(parseFloat(p["market-value"] ?? "0")) || Math.abs(closePrice * qty * multiplier);
    if (sym === "TQQQ" && type === "Equity") tqqqValue += mv;
    else if (MONEY_MARKET_SYMBOLS.includes(sym)) moneyMarketValue += mv;
    else if (type === "Equity Option") optionsValue += mv;
    else otherValue += mv;
  }

  const balance: AccountBalance | null = balanceData
    ? {
        accountNumber,
        totalValue: parseFloat(balanceData["net-liquidating-value"] ?? "0"),
        cash: Math.max(0, parseFloat(balanceData["cash-balance"] ?? "0")),
        tqqqValue,
        moneyMarketValue,
        optionsValue,
        otherValue,
        availableFunds: parseFloat(balanceData["equity-buying-power"] ?? "0"),
        cashAvailableForTrading: parseFloat(balanceData["equity-buying-power"] ?? "0"),
      }
    : null;

  return { accountNumber, filled, filledOptions, expiredOptions, working, tqqqShares, tqqqAvgPrice, options: optionsRaw, balance, transactions };
}

async function buildData(): Promise<BrokerData> {
  const accounts = await getAccountNumbers();

  const data = combineAccounts(await Promise.all(accounts.map(fetchAccountData)));

  // One DXLink connection for every account's positions. Called per account this
  // opened a fresh WebSocket each time, since each account's symbol set missed
  // the marks cache.
  const marks = await getOptionMarks(data.optionPositions.map((p) => p.symbol));
  const optionPositions = data.optionPositions.map((p) => {
    const mark = marks.get(p.symbol);
    if (mark === undefined) return p;
    const marketValue = p.shortQty > 0
      ? -(mark * 100 * p.shortQty)
      : mark * 100 * p.longQty;
    return { ...p, marketValue };
  });
  return { ...data, optionPositions };
}

// Collapse concurrent cache misses: a page mount plus a manual refresh would
// otherwise each run the whole year-long fan-out.
const buildDataOnce = singleFlight(buildData);

export async function GET(req: Request) {
  if (!hasTastytradeCredentials()) {
    return Response.json({ error: "not_configured" }, { status: 503 });
  }

  // ?fresh=1 (manual refresh) forces a live pull; otherwise reuse the cached payload within the TTL.
  const fresh = new URL(req.url).searchParams.get("fresh") === "1";
  if (!fresh) {
    const cached = getCached<BrokerData>(CACHE_KEY, CACHE_TTL_MS);
    if (cached) return Response.json(cached);
  }

  try {
    const data = await buildDataOnce();
    setCached(CACHE_KEY, data);
    return Response.json(data);
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown";
    return Response.json({ error: message }, { status: 500 });
  }
}
