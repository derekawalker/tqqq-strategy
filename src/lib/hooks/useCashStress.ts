import { useMemo } from "react";
import { useApp } from "@/lib/context/AppContext";
import { useLevels } from "@/lib/hooks/useLevels";
import { cashRunsOutAt, computeCashStress, worstShortfall, type CashStressPoint } from "@/lib/cashStress";

export interface CashStressSummary {
  points: CashStressPoint[];
  worst: CashStressPoint | null;
  /** Cash plus money market funds. */
  cashAvailable: number;
  /** Price at which that cash is used up, or null if it covers the whole ladder. */
  runsOutAt: number | null;
  currentPrice: number;
}

/** Cash double-commitment stress sweep for the active account. */
export function useCashStress(): CashStressSummary | null {
  const { activeAccount, balances, optionPositions, quote } = useApp();
  const levelsSummary = useLevels();

  const balance = activeAccount
    ? balances.find((b) => b.accountNumber === activeAccount.accountNumber) ?? null
    : null;

  return useMemo(() => {
    if (!levelsSummary || !balance || quote.price <= 0) return null;

    const ownedLevelIndices = new Set(levelsSummary.ownedLevels.map((l) => l.n));
    const shortPuts = optionPositions
      .filter((p) => p.putCall === "PUT" && p.shortQty > 0 && p.underlyingSymbol === "TQQQ")
      .map((p) => ({ strike: p.strike, shortQty: p.shortQty }));

    // Not the broker's buying power: that may include margin, and may already have put collateral
    // taken out, which would count the puts twice.
    const cashAvailable = balance.cash + balance.moneyMarketValue;
    const scenario = {
      levels: levelsSummary.levels,
      ownedLevelIndices,
      shortPuts,
      currentPrice: quote.price,
      cashAvailable,
    };
    const points = computeCashStress(scenario);

    return {
      points,
      worst: worstShortfall(points),
      cashAvailable,
      runsOutAt: cashRunsOutAt(scenario),
      currentPrice: quote.price,
    };
  }, [levelsSummary, balance, optionPositions, quote.price]);
}
