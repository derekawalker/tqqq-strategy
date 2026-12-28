/** Account identity and per-account settings, as saved in the settings table. Pure. */

export interface AccountSettings {
  initialCash: number | null;
  levelStartingCash: number | null;
  startingDate: Date | null;
  initialLotPrice: number | null;
  sellPercentage: number | null;
  reductionFactor: number | null;
  orderWarnBelow: number | null;
  orderBuffer: number | null;
  putSafetyLevels: number | null;
  levelResetDate: Date | null;
}

export type Broker = "schwab" | "tastytrade";

export interface Account {
  accountNumber: string;
  accountName: string;
  color: string;
  /** Missing on accounts saved before tastytrade support — those are Schwab. */
  broker?: Broker;
  settings: AccountSettings;
}

const DEFAULT_SETTINGS: AccountSettings = {
  initialCash: null,
  levelStartingCash: null,
  startingDate: null,
  initialLotPrice: null,
  sellPercentage: null,
  reductionFactor: null,
  orderWarnBelow: 3,
  orderBuffer: 5,
  putSafetyLevels: 15,
  levelResetDate: null,
};

const COLORS = ["blue", "teal", "violet", "orange", "pink", "grape"];

/** Dates come back from JSON as strings; every Date field must be converted here. */
export function deserializeAccount(a: Account): Account {
  const raw = a.settings as unknown as Record<string, unknown>;
  return {
    ...a,
    settings: {
      ...a.settings,
      // Migrate old field name → new field name
      levelStartingCash: a.settings.levelStartingCash ?? (raw.startingCash as number | null) ?? null,
      startingDate: a.settings.startingDate ? new Date(a.settings.startingDate) : null,
      levelResetDate: a.settings.levelResetDate ? new Date(a.settings.levelResetDate) : null,
    },
  };
}

/**
 * Update the account list from what a broker reports, keeping saved settings and colors, with
 * Schwab accounts first. The result gets saved, so an account left out here loses its settings:
 * an empty report is treated as a broker glitch and changes nothing.
 */
export function mergeBrokerAccounts(
  prev: Account[],
  reported: { accountNumber: string; nickName: string }[],
  broker: Broker,
): Account[] {
  if (reported.length === 0) return prev;
  const others = prev.filter((a) => (a.broker ?? "schwab") !== broker);
  const offset = broker === "schwab" ? 0 : others.length;
  const own = reported.map(({ accountNumber, nickName }, i): Account => {
    const saved = prev.find((a) => a.accountNumber === accountNumber);
    // Spread first: key order must survive, or an unchanged account would look edited and re-save.
    if (saved) return { ...saved, accountName: nickName, broker };
    return {
      accountNumber,
      accountName: nickName,
      color: COLORS[(offset + i) % COLORS.length],
      broker,
      settings: { ...DEFAULT_SETTINGS },
    };
  });
  return broker === "schwab" ? [...own, ...others] : [...others, ...own];
}
