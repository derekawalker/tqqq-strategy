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
  dataForAccount,
  mergeBrokerData,
  type AccountBalance,
  type BrokerData,
  type Transaction,
} from "@/lib/accountData";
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
  /** The active account's broker is still loading — enough for any single-account page. */
  snapshotLoading: boolean;
  /** Either broker is still loading — for views that span every account. */
  allSnapshotLoading: boolean;
  balances: AccountBalance[];
  balancesLoading: boolean;
  balanceHistory: BalanceSnapshot[];
}

/** Read a saved value. Throws on any failure, so "couldn't load" never looks like "nothing saved". */
async function loadSetting<T>(key: string): Promise<T | null> {
  const res = await fetch(`/api/settings?key=${key}`);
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
      } else {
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
  const [schwabData, setSchwabData] = useState<BrokerData>(EMPTY_BROKER_DATA);
  const [tastyData, setTastyData] = useState<BrokerData>(EMPTY_BROKER_DATA);
  // Each broker loads independently, so a page showing one account only waits on its own broker.
  const [schwabLoading, setSchwabLoading] = useState(false);
  const [tastyLoading, setTastyLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;

    // Loading flags mark the start of this fetch cycle, so they belong with the fetches.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSchwabLoading(true);
    setTastyLoading(true);

    // An error payload keeps whatever loaded last.
    const isBrokerData = (d: unknown): d is BrokerData =>
      Array.isArray((d as BrokerData | null)?.filledOrders);

    // A user-initiated refresh bypasses the server cache; mount/focus reuse it. Read + reset here so
    // the flag applies to exactly this fetch cycle.
    const freshParam = forceFreshRef.current ? "?fresh=1" : "";
    forceFreshRef.current = false;

    // Process each broker's data as soon as it arrives — neither blocks the other.
    fetch(`/api/schwab/data${freshParam}`)
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled && isBrokerData(d)) setSchwabData(d);
      })
      .catch(() => {
        /* ignore */
      })
      .finally(() => {
        if (!cancelled) setSchwabLoading(false);
      });

    fetch(`/api/tastytrade/data${freshParam}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((t) => {
        if (cancelled) return;
        if (t === null) {
          checkTastytradeAuth();
          return;
        }
        if (isBrokerData(t)) setTastyData(t);
      })
      .catch(() => {
        /* ignore */
      })
      .finally(() => {
        if (!cancelled) setTastyLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [refreshTick, checkTastytradeAuth]);

  const all = useMemo(() => mergeBrokerData(schwabData, tastyData), [schwabData, tastyData]);
  const accountNumber = activeAccount?.accountNumber ?? null;
  const own = useMemo(() => dataForAccount(all, accountNumber), [all, accountNumber]);
  const allBalances = all.balances;

  const allSnapshotLoading = schwabLoading || tastyLoading;
  // Before the active account is known, either broker could own it.
  const snapshotLoading = !activeAccount
    ? allSnapshotLoading
    : activeAccount.broker === "tastytrade"
      ? tastyLoading
      : schwabLoading;

  // Record one balance snapshot per day, the first time balances finish loading that day. This
  // piggybacks on the existing refresh flow — no cron/infra needed — so the portfolio-history
  // chart fills in naturally as the app is used.
  useEffect(() => {
    if (
      allSnapshotLoading ||
      allBalances.length === 0 ||
      balanceHistory === null
    )
      return;
    const today = toDateKey(new Date());
    const accountNumbers = allBalances.map((b) => b.accountNumber);
    // Record when today is missing entirely, or is missing an account we now have a balance for
    // (e.g. the second broker finished loading after the day's first snapshot was taken).
    if (!needsSnapshotUpdate(balanceHistory, today, accountNumbers)) return;

    const values = Object.fromEntries(
      allBalances.map((b) => [b.accountNumber, b.totalValue]),
    );
    const next = recordSnapshot(balanceHistory, today, values);
    // Runs at most once a day per account set, guarded by needsSnapshotUpdate above.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBalanceHistory(next);
    saveSetting("balanceHistory", next).catch(() => {});
  }, [allBalances, allSnapshotLoading, balanceHistory]);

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
