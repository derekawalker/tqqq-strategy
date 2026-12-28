"use client";

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
  ReactNode,
} from "react";
import { notifications } from "@mantine/notifications";
import type {
  FilledOrder,
  FilledOptionOrder,
  ExpiredOptionOrder,
  WorkingOrder,
  OptionPosition,
} from "@/lib/schwab/parse";
import {
  EMPTY_BROKER_DATA,
  applyOptionMarks,
  dataForAccount,
  mergeBrokerData,
  optionMarksOf,
  type AccountBalance,
  type BrokerData,
  type Transaction,
} from "@/lib/accountData";
import { clearBrokerCache, isBrokerData, readBrokerCache, writeBrokerCache } from "@/lib/brokerCache";
import {
  deserializeAccount,
  mergeBrokerAccounts,
  type Account,
  type AccountSettings,
  type Broker,
} from "@/lib/accounts";
import {
  needsSnapshotUpdate,
  recordSnapshot,
  type BalanceSnapshot,
} from "@/lib/balanceHistory";
import { toDateKey } from "@/lib/format";
export type {
  Account,
  AccountSettings,
  FilledOrder,
  FilledOptionOrder,
  ExpiredOptionOrder,
  WorkingOrder,
  OptionPosition,
  Transaction,
  AccountBalance,
  BalanceSnapshot,
};

export interface Quote {
  price: number;
  changePercent: number;
  /** 1 = last 6 daily closes strictly rising, -1 = strictly falling, 0 = mixed/unknown */
  trend: number;
  /** Last ~30 trading day closing prices */
  closes30: number[];
  /** Dates for closes30, formatted as "M/D" */
  dates30: string[];
  /** Day of week (0=Sun…6=Sat) for each closes30 entry */
  daysOfWeek30: number[];
  /** Yahoo market session: REGULAR, PRE, POST, CLOSED, etc. Drives market-hours polling. */
  marketState?: string;
  loading: boolean;
}

export interface Alerts {
  levelMatch: boolean | null;
  workingOrders: boolean | null;
  duplicateOrders: number | null;
  expiringOptions: number | null;
  itmOptions: number | null;
  idleCash: number | null;
}

interface AppContextValue {
  accounts: Account[];
  activeAccount: Account | null;
  setActiveAccount: (account: Account) => void;
  updateAccountColor: (accountNumber: string, color: string) => void;
  updateAccountSettings: (
    accountNumber: string,
    settings: Partial<AccountSettings>,
  ) => void;
  privacyMode: boolean;
  togglePrivacy: () => void;
  lastRefreshed: Date | null;
  setLastRefreshed: (date: Date) => void;
  quote: Quote;
  setQuote: React.Dispatch<React.SetStateAction<Quote>>;
  refreshTick: number;
  tickRefresh: (opts?: { silent?: boolean }) => void;
  quoteTick: number;
  tickQuoteRefresh: (opts?: { silent?: boolean }) => void;
  alerts: Alerts;
  setAlerts: React.Dispatch<React.SetStateAction<Alerts>>;
  schwabConnected: boolean | null; // null = loading
  checkSchwabAuth: () => Promise<void>;
  tastytradeConnected: boolean | null; // null = loading
  checkTastytradeAuth: () => Promise<void>;
  filledOrders: FilledOrder[];
  filledOptionOrders: FilledOptionOrder[];
  expiredOptionOrders: ExpiredOptionOrder[];
  workingOrders: WorkingOrder[];
  optionPositions: OptionPosition[];
  transactions: Transaction[];
  tqqqShares: number;
  tqqqAvgPrice: number;
  allTqqqShares: Record<string, number>;
  allFilledOrders: FilledOrder[];
  allWorkingOrders: WorkingOrder[];
  allOptionPositions: OptionPosition[];
  allTransactions: Transaction[];
  /** Where each broker's data stands. */
  brokers: Record<Broker, BrokerState>;
  /** The active account's data is current. Orders must not be built from anything else. */
  dataIsLive: boolean;
  /** tastytrade option values are still being updated to live prices. */
  optionPricesPending: boolean;
  /** Nothing to show yet for the active account — enough for any single-account page. */
  snapshotLoading: boolean;
  /** Nothing to show yet from some broker — for views that span every account. */
  allSnapshotLoading: boolean;
  balances: AccountBalance[];
  balancesLoading: boolean;
  balanceHistory: BalanceSnapshot[];
}

export interface BrokerState {
  /** Live once loaded; until then, or if loading fails, whatever loaded last (even last visit). */
  data: BrokerData | null;
  /** When `data` was loaded from the broker (Unix ms). */
  at: number | null;
  status: "loading" | "live" | "failed";
}

const UNLOADED: BrokerState = { data: null, at: null, status: "loading" };

class NotLoggedInError extends Error {}

/** Read a saved value. Throws on any failure, so "couldn't load" never looks like "nothing saved". */
async function loadSetting<T>(key: string): Promise<T | null> {
  const res = await fetch(`/api/settings?key=${key}`);
  if (res.status === 401) throw new NotLoggedInError();
  if (!res.ok) throw new Error(`Loading ${key} failed: ${res.status}`);
  return (await res.json()).value ?? null;
}

async function saveSetting(key: string, value: unknown): Promise<void> {
  const res = await fetch("/api/settings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key, value }),
  });
  if (!res.ok) throw new Error(`Saving ${key} failed: ${res.status}`);
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  // Starts empty (matches SSR); the init effect loads the saved accounts.
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [activeNumber, setActiveNumber] = useState<string | null>(null);
  const activeAccount = useMemo(
    () => accounts.find((a) => a.accountNumber === activeNumber) ?? accounts[0] ?? null,
    [accounts, activeNumber],
  );
  const setActiveAccount = useCallback((a: Account) => setActiveNumber(a.accountNumber), []);

  // What the database holds, as JSON. Null until the saved accounts have loaded, and nothing is
  // written while it's null: saving after a failed load would replace real settings with defaults.
  const savedAccountsRef = useRef<string | null>(null);
  const savedNumberRef = useRef<string | null>(null);

  useEffect(() => {
    const json = JSON.stringify(accounts);
    if (savedAccountsRef.current === null || savedAccountsRef.current === json) return;
    savedAccountsRef.current = json;
    saveSetting("accounts", accounts).catch(() => {
      notifications.show({
        color: "red",
        title: "Settings not saved",
        message: "Your last change couldn't be saved. Check your connection and save it again.",
      });
    });
  }, [accounts]);

  useEffect(() => {
    if (!activeNumber || activeNumber === savedNumberRef.current) return;
    savedNumberRef.current = activeNumber;
    saveSetting("activeAccountNumber", activeNumber).catch(() => {});
  }, [activeNumber]);

  const [privacyMode, setPrivacyMode] = useState(false);
  const [lastRefreshed, setLastRefreshed] = useState<Date | null>(null);
  const [schwabConnected, setSchwabConnected] = useState<boolean | null>(null);
  const [tastytradeConnected, setTastytradeConnected] = useState<boolean | null>(null);

  const syncAccounts = useCallback(async (broker: Broker) => {
    try {
      const res = await fetch(`/api/${broker}/accounts`);
      const reported = await res.json();
      if (res.ok && Array.isArray(reported)) {
        setAccounts((prev) => mergeBrokerAccounts(prev, reported, broker));
      }
    } catch {
      // accounts remain as-is
    }
  }, []);

  const checkTastytradeAuth = useCallback(async () => {
    const connected = await fetch("/api/tastytrade/auth")
      .then((r) => r.json())
      .then((d) => d.connected === true)
      .catch(() => false);
    setTastytradeConnected(connected);
    if (connected) await syncAccounts("tastytrade");
  }, [syncAccounts]);

  const checkSchwabAuth = useCallback(async () => {
    const connected = await fetch("/api/auth/status")
      .then((r) => r.json())
      .then((d) => d.authenticated === true)
      .catch(() => false);
    setSchwabConnected(connected);
    if (connected) await syncAccounts("schwab");
  }, [syncAccounts]);

  // Null until loaded; the snapshot effect must not append to a history it hasn't seen.
  const [balanceHistory, setBalanceHistory] = useState<BalanceSnapshot[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      // 1. Saved settings first — broker accounts are merged into them.
      const [savedAccounts, savedNumber, history] = await Promise.allSettled([
        loadSetting<Account[]>("accounts"),
        loadSetting<string>("activeAccountNumber"),
        loadSetting<BalanceSnapshot[]>("balanceHistory"),
      ]);
      if (cancelled) return;
      if (savedAccounts.status === "fulfilled") {
        const loaded = (savedAccounts.value ?? []).map(deserializeAccount);
        savedAccountsRef.current = JSON.stringify(loaded);
        setAccounts(loaded);
      } else if (!(savedAccounts.reason instanceof NotLoggedInError)) {
        notifications.show({
          color: "red",
          autoClose: false,
          title: "Couldn't load your settings",
          message: "Reload the page before changing anything — changes made now won't be saved.",
        });
      }
      if (savedNumber.status === "fulfilled" && savedNumber.value) {
        savedNumberRef.current = savedNumber.value;
        setActiveNumber((n) => n ?? savedNumber.value);
      }
      if (history.status === "fulfilled") setBalanceHistory(history.value ?? []);

      // 2. Once per day, snapshot settings to settings_backups for recovery from accidental
      // overwrites. Before the broker sync, so it captures what was saved last time.
      const today = toDateKey(new Date());
      if (localStorage.getItem("settingsBackupDate") !== today) {
        fetch("/api/settings/backup", { method: "POST" })
          .then((r) => {
            if (r.ok) localStorage.setItem("settingsBackupDate", today);
          })
          .catch(() => {});
      }

      // 3. Broker connections, and any accounts they've added.
      await Promise.all([checkTastytradeAuth(), checkSchwabAuth()]);
    }
    init();
    return () => {
      cancelled = true;
    };
  }, [checkSchwabAuth, checkTastytradeAuth]);
  const [quote, setQuote] = useState<Quote>({
    price: 0,
    changePercent: 0,
    trend: 0,
    closes30: [],
    dates30: [],
    daysOfWeek30: [],
    loading: true,
  });
  const [refreshTick, setRefreshTick] = useState(0);
  const [quoteTick, setQuoteTick] = useState(0);
  // Set by a user-initiated refresh so the next snapshot fetch bypasses the server-side TTL cache.
  // Consumed (and reset) by the snapshot effect; mount/focus refreshes leave it false to use cache.
  const forceFreshRef = useRef(false);
  // Each broker loads independently, so a page showing one account only waits on its own broker.
  const [brokers, setBrokers] = useState<Record<Broker, BrokerState>>({
    schwab: UNLOADED,
    tastytrade: UNLOADED,
  });
  const [optionPricesPending, setOptionPricesPending] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // A user-initiated refresh bypasses the server cache; mount/focus reuse it. Read + reset here so
    // the flag applies to exactly this fetch cycle.
    const freshParam = forceFreshRef.current ? "?fresh=1" : "";
    forceFreshRef.current = false;

    const update = (broker: Broker, change: (prev: BrokerState) => BrokerState) => {
      if (!cancelled) setBrokers((prev) => ({ ...prev, [broker]: change(prev[broker]) }));
    };

    /** Load one broker, returning its data, or null if it failed. */
    async function load(broker: Broker): Promise<BrokerData | null> {
      update(broker, (prev) => ({ ...prev, ...(prev.data ? null : readBrokerCache(broker)), status: "loading" }));
      const res = await fetch(`/api/${broker}/data${freshParam}`).catch(() => null);
      const data: unknown = await res?.json().catch(() => null);
      if (cancelled) return null;
      if (!res?.ok || !isBrokerData(data)) {
        if (res?.status === 401) clearBrokerCache();
        update(broker, (prev) => ({ ...prev, status: "failed" }));
        return null;
      }
      const at = Date.now();
      writeBrokerCache(broker, { data, at });
      update(broker, (prev) => ({
        // tastytrade values options at yesterday's close; keep the last live prices until new ones land.
        data: broker === "tastytrade" && prev.data ? applyOptionMarks(data, optionMarksOf(prev.data)) : data,
        at,
        status: "live",
      }));
      return data;
    }

    async function loadTastytrade() {
      const data = await load("tastytrade");
      if (cancelled) return;
      if (!data) return checkTastytradeAuth();
      const symbols = [...new Set(data.optionPositions.map((p) => p.symbol))];
      if (symbols.length === 0) return;
      setOptionPricesPending(true);
      const marks: Record<string, number> = await fetch(`/api/tastytrade/marks?symbols=${encodeURIComponent(symbols.join(","))}`)
        .then((r) => (r.ok ? r.json() : {}))
        .catch(() => ({}));
      if (cancelled) return;
      const priced = applyOptionMarks(data, marks);
      update("tastytrade", (prev) => {
        if (prev.at) writeBrokerCache("tastytrade", { data: priced, at: prev.at });
        return { ...prev, data: priced };
      });
      setOptionPricesPending(false);
    }

    load("schwab");
    loadTastytrade();
    return () => {
      cancelled = true;
      setOptionPricesPending(false);
    };
  }, [refreshTick, checkTastytradeAuth]);

  const { schwab, tastytrade } = brokers;
  const all = useMemo(
    () => mergeBrokerData(schwab.data ?? EMPTY_BROKER_DATA, tastytrade.data ?? EMPTY_BROKER_DATA),
    [schwab.data, tastytrade.data],
  );
  const accountNumber = activeAccount?.accountNumber ?? null;
  const own = useMemo(() => dataForAccount(all, accountNumber), [all, accountNumber]);

  const anyLoading = schwab.status === "loading" || tastytrade.status === "loading";
  const isEmpty = (b: BrokerState) => b.status === "loading" && !b.data;
  const activeBroker = activeAccount ? brokers[activeAccount.broker ?? "schwab"] : null;
  // Before the accounts are known there's nothing to show, whatever has loaded.
  const snapshotLoading = activeBroker ? isEmpty(activeBroker) : anyLoading;
  const allSnapshotLoading = accounts.length > 0 ? isEmpty(schwab) || isEmpty(tastytrade) : anyLoading;
  const dataIsLive = activeBroker?.status === "live";

  // Only live balances may go in the history: older ones would be recorded as today's.
  const liveBalances = useMemo(
    () => [schwab, tastytrade].flatMap((b) => (b.status === "live" && b.data ? b.data.balances : [])),
    [schwab, tastytrade],
  );

  // Record one balance snapshot per day, the first time balances finish loading that day. This
  // piggybacks on the existing refresh flow — no cron/infra needed — so the portfolio-history
  // chart fills in naturally as the app is used.
  useEffect(() => {
    if (
      anyLoading ||
      liveBalances.length === 0 ||
      balanceHistory === null
    )
      return;
    const today = toDateKey(new Date());
    const accountNumbers = liveBalances.map((b) => b.accountNumber);
    // Record when today is missing entirely, or is missing an account we now have a balance for
    // (e.g. the second broker finished loading after the day's first snapshot was taken).
    if (!needsSnapshotUpdate(balanceHistory, today, accountNumbers)) return;

    const values = Object.fromEntries(
      liveBalances.map((b) => [b.accountNumber, b.totalValue]),
    );
    const next = recordSnapshot(balanceHistory, today, values);
    // Runs at most once a day per account set, guarded by needsSnapshotUpdate above.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBalanceHistory(next);
    saveSetting("balanceHistory", next).catch(() => {});
  }, [liveBalances, anyLoading, balanceHistory]);

  const [alerts, setAlerts] = useState<Alerts>({
    levelMatch: null,
    workingOrders: null,
    duplicateOrders: null,
    expiringOptions: null,
    itmOptions: null,
    idleCash: null,
  });

  const updateAccountColor = useCallback(
    (accountNumber: string, color: string) => {
      setAccounts((prev) =>
        prev.map((a) =>
          a.accountNumber === accountNumber ? { ...a, color } : a,
        ),
      );
    },
    [],
  );

  const updateAccountSettings = useCallback(
    (accountNumber: string, settings: Partial<AccountSettings>) => {
      setAccounts((prev) =>
        prev.map((a) =>
          a.accountNumber === accountNumber
            ? { ...a, settings: { ...a.settings, ...settings } }
            : a,
        ),
      );
    },
    [],
  );

  const togglePrivacy = useCallback(() => setPrivacyMode((p) => !p), []);
  // opts.silent skips the loading flash — used by background polling / focus refresh so the
  // header price and chart update in place without flickering skeletons. Memoized for stable
  // identity so the market-hours polling effect doesn't reset its interval on every render.
  const tickRefresh = useCallback((opts?: { silent?: boolean }) => {
    if (!opts?.silent) {
      setQuote((q) => ({ ...q, loading: true }));
      forceFreshRef.current = true; // user asked for it explicitly → bypass the cache
    }
    setRefreshTick((t) => t + 1);
  }, []);
  const tickQuoteRefresh = useCallback((opts?: { silent?: boolean }) => {
    if (!opts?.silent) setQuote((q) => ({ ...q, loading: true }));
    setQuoteTick((t) => t + 1);
  }, []);

  // Memoize the context value so a quote tick or poll doesn't hand every useApp()
  // consumer a fresh object and force the whole subtree (heavy order tables included)
  // to re-render. Identity only changes when one of the referenced values changes.
  const value = useMemo<AppContextValue>(
    () => ({
      accounts,
      activeAccount,
      setActiveAccount,
      updateAccountColor,
      updateAccountSettings,
      privacyMode,
      togglePrivacy,
      lastRefreshed,
      setLastRefreshed,
      quote,
      setQuote,
      refreshTick,
      tickRefresh,
      quoteTick,
      tickQuoteRefresh,
      alerts,
      setAlerts,
      schwabConnected,
      checkSchwabAuth,
      tastytradeConnected,
      checkTastytradeAuth,
      filledOrders: own.filledOrders,
      filledOptionOrders: own.filledOptionOrders,
      expiredOptionOrders: own.expiredOptionOrders,
      workingOrders: own.workingOrders,
      optionPositions: own.optionPositions,
      transactions: own.transactions,
      tqqqShares: accountNumber ? (all.tqqqShares[accountNumber] ?? 0) : 0,
      tqqqAvgPrice: accountNumber ? (all.tqqqAvgPrice[accountNumber] ?? 0) : 0,
      allTqqqShares: all.tqqqShares,
      allFilledOrders: all.filledOrders,
      allWorkingOrders: all.workingOrders,
      allOptionPositions: all.optionPositions,
      allTransactions: all.transactions,
      brokers,
      dataIsLive,
      optionPricesPending,
      snapshotLoading,
      allSnapshotLoading,
      balances: all.balances,
      balancesLoading: snapshotLoading,
      balanceHistory: balanceHistory ?? [],
    }),
    [
      accounts,
      activeAccount,
      setActiveAccount,
      accountNumber,
      all,
      own,
      updateAccountColor,
      updateAccountSettings,
      privacyMode,
      togglePrivacy,
      lastRefreshed,
      quote,
      refreshTick,
      tickRefresh,
      quoteTick,
      tickQuoteRefresh,
      alerts,
      schwabConnected,
      checkSchwabAuth,
      tastytradeConnected,
      checkTastytradeAuth,
      brokers,
      dataIsLive,
      optionPricesPending,
      snapshotLoading,
      allSnapshotLoading,
      balanceHistory,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
}
