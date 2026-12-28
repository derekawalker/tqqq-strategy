import { useMemo } from "react";
import { useApp } from "@/lib/context/AppContext";
import { useLevels } from "@/lib/hooks/useLevels";
import { pendingBuyCost } from "@/lib/levels";

/** Total cost of open BUY working orders that are not already owned levels. */
export function usePendingBuyCost(): number | null {
  const { workingOrders } = useApp();
  const summary = useLevels();
  return useMemo(() => summary && pendingBuyCost(summary, workingOrders), [workingOrders, summary]);
}
