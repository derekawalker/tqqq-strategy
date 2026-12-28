"use client";

import { useState, useEffect, useRef, ReactNode } from "react";
import { AppShell, Box } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { usePathname } from "next/navigation";
import AppHeader from "@/components/AppHeader";
import { PageAlertBanner } from "@/components/PageAlertBanner";
import { DataStatus } from "@/components/DataStatus";
import SettingsModal from "@/components/SettingsModal";
import { SideNav, BottomNav } from "@/components/AppNav";
import { useApp } from "@/lib/context/AppContext";
import { useLevels } from "@/lib/hooks/useLevels";
import { countOrdersByLevel, duplicateOrderKeys, expectedShares } from "@/lib/levels";
import { loginPath } from "@/lib/nextPath";
import { clearBrokerCache } from "@/lib/brokerCache";
import { usePendingBuyCost } from "@/lib/hooks/usePendingBuyCost";
import { useCSPCollateral } from "@/lib/hooks/useCSPCollateral";

const NAVBAR_WIDTH = 180;
// The trend is built from daily closes, so it needn't be refetched with every 45s quote
const TREND_REFRESH_MS = 5 * 60_000;

function AppShellInner({ children }: { children: ReactNode }) {
  const { activeAccount, setQuote, refreshTick, quoteTick, tickRefresh, tickQuoteRefresh, setLastRefreshed, tqqqShares, setAlerts, workingOrders, optionPositions, quote, balances } = useApp();
  const levelsSummary = useLevels();
  const pendingBuyCost = usePendingBuyCost();
  const cspCollateral = useCSPCollateral();
  const isMobile = useMediaQuery("(max-width: 768px)", false);
  const pathname = usePathname();
  const isAccountsPage = pathname === "/accounts";
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    const s = activeAccount?.settings;
    const isTastytrade = activeAccount?.broker === "tastytrade";
    const threshold = isTastytrade ? 0 : (s?.orderWarnBelow ?? 0);
    const bufferSize = s?.orderBuffer ?? 0;
    const currentLevel = levelsSummary?.currentLevel ?? -1;

    let hasWarning = false;
    if (levelsSummary) {
      const { byLevel, offSize } = countOrdersByLevel(levelsSummary.levels, workingOrders);
      // Orders still carrying a pre-resize share count need replacing
      if (offSize.size > 0) hasWarning = true;
      for (let i = 0; i < levelsSummary.levels.length; i++) {
        const c = byLevel.get(i) ?? { buys: 0, sells: 0 };
        const inBuffer = bufferSize > 0 && i !== currentLevel && Math.abs(i - currentLevel) <= bufferSize;
        const bufferMissing = isTastytrade
          ? (c.buys === 0 && c.sells === 0)
          : (c.buys === 0 || c.sells === 0);
        if (inBuffer && bufferMissing) { hasWarning = true; break; }
        if ((c.buys > 0 || c.sells > 0) && threshold > 0 && (c.buys < threshold || c.sells < threshold)) { hasWarning = true; break; }
      }
    }
    const duplicateCount = duplicateOrderKeys(levelsSummary?.levels ?? [], workingOrders).size;

    setAlerts((prev) => ({ ...prev, workingOrders: workingOrders.length > 0 ? !hasWarning : null, duplicateOrders: duplicateCount }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workingOrders, levelsSummary, activeAccount?.settings.orderWarnBelow, activeAccount?.settings.orderBuffer]);

  useEffect(() => {
    if (!levelsSummary) {
      setAlerts((prev) => ({ ...prev, levelMatch: null }));
      return;
    }
    const expected = expectedShares(levelsSummary);
    const match = tqqqShares > 0 && expected > 0
      ? tqqqShares === expected
      : null;
    setAlerts((prev) => ({ ...prev, levelMatch: match }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [levelsSummary, tqqqShares]);

  useEffect(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Match TQQQ by name, not "everything that isn't QQQ": these alerts compare
    // strikes against the TQQQ price, so a VIX 26 call would read as deep ITM.
    const tqqqOptions = optionPositions.filter((p) => p.underlyingSymbol === "TQQQ");

    const expiring = tqqqOptions.filter((p) => {
      const dte = Math.round((new Date(p.expiry + "T00:00:00").getTime() - today.getTime()) / 86400000);
      return dte === 0;
    }).length;

    // Only sold options: one you bought being in the money is a gain, not an assignment risk.
    const itm = quote.loading ? null : tqqqOptions.filter((p) => {
      if (p.shortQty <= 0) return false;
      if (p.putCall === "CALL") return p.strike < quote.price;
      return p.strike > quote.price;
    }).length;

    setAlerts((prev) => ({
      ...prev,
      expiringOptions: expiring,
      itmOptions: itm,
    }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [optionPositions, quote.price, quote.loading]);

  useEffect(() => {
    if (!activeAccount) return;
    const balance = balances.find((b) => b.accountNumber === activeAccount.accountNumber);
    if (!balance) {
      setAlerts((prev) => ({ ...prev, idleCash: null }));
      return;
    }

    const idleCash = balance.cash - (cspCollateral ?? 0) - (pendingBuyCost ?? 0);
    setAlerts((prev) => ({ ...prev, idleCash: idleCash > 3000 ? idleCash : null }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [balances, activeAccount?.accountNumber, cspCollateral, pendingBuyCost]);

  const trendAt = useRef({ time: 0, refreshTick });
  useEffect(() => {
    let cancelled = false;
    async function load() {
      const quotePromise = fetch("/api/quote")
        .then((r) => {
          // Session expired while the tab/PWA sat open — the quote poll is the
          // heartbeat, so send the user to log in rather than show stale data.
          if (r.status === 401) {
            clearBrokerCache();
            window.location.assign(loginPath(window.location.pathname + window.location.search));
            return null;
          }
          return r.json();
        })
        .catch(() => null);
      const trendDue = trendAt.current.refreshTick !== refreshTick || Date.now() - trendAt.current.time >= TREND_REFRESH_MS;
      const trendPromise = trendDue ? fetch("/api/trend").then((r) => r.json()).catch(() => null) : null;

      // Set price immediately when quote resolves — don't wait for trend.
      // Keep the previous trend in place (refetched below) so silent polls don't flicker it to 0.
      const quoteData = await quotePromise;
      if (!cancelled && quoteData?.price > 0) {
        setQuote((q) => ({ ...q, price: quoteData.price, changePercent: quoteData.changePercent, marketState: quoteData.marketState, loading: false }));
        setLastRefreshed(new Date());
      } else if (!cancelled)
        // Without any price yet it's still loading: a price of 0 would read as a total loss
        setQuote((q) => ({ ...q, loading: q.price <= 0 }));

      // Update trend when it arrives (already in-flight)
      const trendData = await trendPromise;
      if (!cancelled && trendData?.closes30) {
        trendAt.current = { time: Date.now(), refreshTick };
        setQuote((q) => ({ ...q, trend: trendData.trend, closes30: trendData.closes30, dates30: trendData.dates30 ?? [], daysOfWeek30: trendData.daysOfWeek30 ?? [] }));
      }
    }
    load();
    return () => { cancelled = true; };
  }, [refreshTick, quoteTick, setQuote, setLastRefreshed]);

  const hasPrice = quote.price > 0;
  // Auto-refresh the quote during regular market hours (or at any hour, until a first price loads) so a left-open tab / PWA stays live.
  // Silent so the header price updates in place; pauses when the tab isn't visible to avoid
  // background polling, and otherwise stops outside REGULAR hours.
  useEffect(() => {
    if (quote.marketState !== "REGULAR" && hasPrice) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") tickQuoteRefresh({ silent: true });
    }, 45_000);
    return () => clearInterval(id);
  }, [quote.marketState, hasPrice, tickQuoteRefresh]);

  // No focus/foreground auto-refresh: it would switch the order buttons off on every return to
  // the tab until the data came back.
  // Data refreshes on first load, the market-hours quote poll above, and the explicit Refresh button.

  // On mobile .app-main is the scroll container (see globals.css), so reset it on navigation —
  // Next only resets the window, which no longer scrolls.
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => {
    mainRef.current?.scrollTo(0, 0);
  }, [pathname]);

  // The document is locked on mobile, but iOS still shifts it to reveal a focused input and
  // sometimes leaves it offset after the keyboard closes, floating the bottom nav mid-screen.
  useEffect(() => {
    if (!isMobile) return;
    const reset = () => {
      if (window.scrollY !== 0 || window.scrollX !== 0) window.scrollTo(0, 0);
    };
    const onFocusOut = () => setTimeout(reset, 100);
    window.visualViewport?.addEventListener("resize", reset);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      window.visualViewport?.removeEventListener("resize", reset);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, [isMobile]);

  const mainBg = !isAccountsPage && activeAccount
    ? `linear-gradient(135deg, color-mix(in srgb, var(--mantine-color-${activeAccount.color}-7) 10%, var(--mantine-color-dark-9)) 0%, var(--mantine-color-dark-8) 100%)`
    : undefined;

  return (
    <AppShell
      header={{ height: { base: "calc(88px + env(safe-area-inset-top, 0px))", sm: "calc(56px + env(safe-area-inset-top, 0px))" } }}
      navbar={{ width: NAVBAR_WIDTH, breakpoint: "sm", collapsed: { mobile: true, desktop: isAccountsPage } }}
      padding="md"
    >
      <AppShell.Header>
        <AppHeader
          onRefresh={tickRefresh}
          onSettingsOpen={() => setSettingsOpen(true)}
        />
      </AppShell.Header>

      <AppShell.Navbar>
        <SideNav />
      </AppShell.Navbar>

      <AppShell.Main ref={mainRef} className="app-main" style={{ background: mainBg }}>
        <Box maw={isAccountsPage ? "90%" : 1024} w="100%" mx="auto">
          <DataStatus />
          <PageAlertBanner />
          {children}
        </Box>
      </AppShell.Main>

      {isMobile && <BottomNav />}

      <SettingsModal opened={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </AppShell>
  );
}

export default function AppShellLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/login") return <>{children}</>;
  return <AppShellInner>{children}</AppShellInner>;
}
