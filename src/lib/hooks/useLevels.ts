import { useMemo } from "react";
import { useApp } from "@/lib/context/AppContext";
import { summarizeLevels, type LevelsSummary } from "@/lib/levels";

/** The active account's ladder, or null if it isn't configured. */
export function useLevels(): LevelsSummary | null {
  const { activeAccount, filledOrders } = useApp();
  const settings = activeAccount?.settings;
  return useMemo(
    () => (settings ? summarizeLevels(settings, filledOrders) : null),
    [settings, filledOrders],
  );
}
