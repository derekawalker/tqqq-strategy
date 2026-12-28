/**
 * The account payload both broker data routes return, and the pure functions that combine it:
 * accounts → one broker payload (server), two broker payloads → one, and one → a single account
 * (client). Kept in one place so Schwab and tastytrade can't drift apart.
 */

import type { AccountHistory } from "@/lib/accountHistory";
import type {
  FilledOrder,
  FilledOptionOrder,
  ExpiredOptionOrder,
  WorkingOrder,
  OptionPosition,
} from "@/lib/schwab/parse";

export interface AccountBalance {
  accountNumber: string;
  totalValue: number;
  cash: number;
  tqqqValue: number;
  moneyMarketValue: number;
  /** Bought options minus sold ones, which cost money to close. */
  optionsValue: number;
  otherValue: number;
  availableFunds: number;
  cashAvailableForTrading: number;
}

export interface Transaction {
  activityId: number;
  accountNumber: string;
  time: string;
  description: string;
  symbol: string | null;
  amount: number;
  category: "dividend" | "interest" | "transfer";
}

export interface BrokerData {
  filledOrders: FilledOrder[];
  filledOptionOrders: FilledOptionOrder[];
  expiredOptionOrders: ExpiredOptionOrder[];
  workingOrders: WorkingOrder[];
  /** TQQQ shares held, by account number. */
  tqqqShares: Record<string, number>;
  /** Average TQQQ cost per share, by account number. */
  tqqqAvgPrice: Record<string, number>;
  optionPositions: OptionPosition[];
  balances: AccountBalance[];
  transactions: Transaction[];
}

/** Everything a data route fetched for one account. */
export interface AccountSlice extends AccountHistory {
  accountNumber: string;
  working: WorkingOrder[];
  tqqqShares: number;
  tqqqAvgPrice: number;
  options: OptionPosition[];
  balance: AccountBalance | null;
}

export const EMPTY_BROKER_DATA: BrokerData = {
  filledOrders: [],
  filledOptionOrders: [],
  expiredOptionOrders: [],
  workingOrders: [],
  tqqqShares: {},
  tqqqAvgPrice: {},
  optionPositions: [],
  balances: [],
  transactions: [],
};

const newestFirst = <T extends { time: string }>(list: T[]): T[] =>
  list.sort((a, b) => Date.parse(b.time) - Date.parse(a.time));

const newestEnteredFirst = (list: WorkingOrder[]): WorkingOrder[] =>
  list.sort((a, b) => Date.parse(b.enteredTime) - Date.parse(a.enteredTime));

/** Combine one broker's accounts into its payload. */
export function combineAccounts(slices: AccountSlice[]): BrokerData {
  return {
    filledOrders: newestFirst(slices.flatMap((s) => s.filled)),
    filledOptionOrders: newestFirst(slices.flatMap((s) => s.filledOptions)),
    expiredOptionOrders: newestFirst(slices.flatMap((s) => s.expiredOptions)),
    workingOrders: newestEnteredFirst(slices.flatMap((s) => s.working)),
    tqqqShares: Object.fromEntries(slices.map((s) => [s.accountNumber, s.tqqqShares])),
    tqqqAvgPrice: Object.fromEntries(slices.map((s) => [s.accountNumber, s.tqqqAvgPrice])),
    optionPositions: slices.flatMap((s) => s.options),
    balances: slices.flatMap((s) => s.balance ?? []),
    transactions: newestFirst(slices.flatMap((s) => s.transactions)),
  };
}

/** Combine broker payloads. Order of arguments decides order only where records have no time. */
export function mergeBrokerData(...brokers: BrokerData[]): BrokerData {
  return {
    filledOrders: newestFirst(brokers.flatMap((b) => b.filledOrders)),
    filledOptionOrders: newestFirst(brokers.flatMap((b) => b.filledOptionOrders)),
    expiredOptionOrders: newestFirst(brokers.flatMap((b) => b.expiredOptionOrders)),
    workingOrders: newestEnteredFirst(brokers.flatMap((b) => b.workingOrders)),
    tqqqShares: Object.assign({}, ...brokers.map((b) => b.tqqqShares)),
    tqqqAvgPrice: Object.assign({}, ...brokers.map((b) => b.tqqqAvgPrice)),
    optionPositions: brokers.flatMap((b) => b.optionPositions),
    balances: brokers.flatMap((b) => b.balances),
    transactions: newestFirst(brokers.flatMap((b) => b.transactions)),
  };
}

/** Just one account's records. */
export function dataForAccount(data: BrokerData, accountNumber: string | null): BrokerData {
  if (!accountNumber) return EMPTY_BROKER_DATA;
  const own = <T extends { accountNumber: string }>(list: T[]) =>
    list.filter((r) => r.accountNumber === accountNumber);
  return {
    filledOrders: own(data.filledOrders),
    filledOptionOrders: own(data.filledOptionOrders),
    expiredOptionOrders: own(data.expiredOptionOrders),
    workingOrders: own(data.workingOrders),
    tqqqShares: { [accountNumber]: data.tqqqShares[accountNumber] ?? 0 },
    tqqqAvgPrice: { [accountNumber]: data.tqqqAvgPrice[accountNumber] ?? 0 },
    optionPositions: own(data.optionPositions),
    balances: own(data.balances),
    transactions: own(data.transactions),
  };
}

/** Value option positions at `marks` (price per share by symbol). Others keep the value they had. */
export function applyOptionMarks(data: BrokerData, marks: Record<string, number>): BrokerData {
  return {
    ...data,
    optionPositions: data.optionPositions.map((p) => {
      const mark = marks[p.symbol];
      if (mark === undefined) return p;
      return { ...p, marketValue: mark * 100 * (p.shortQty > 0 ? -p.shortQty : p.longQty) };
    }),
  };
}

/** The per-share prices behind a payload's option values, to carry over until new ones arrive. */
export function optionMarksOf(data: BrokerData): Record<string, number> {
  return Object.fromEntries(
    data.optionPositions.map((p) => [p.symbol, Math.abs(p.marketValue) / (100 * (p.shortQty || p.longQty || 1))]),
  );
}
