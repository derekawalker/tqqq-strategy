"use client";

import React, { useMemo, useState } from "react";
import { Outfit } from "next/font/google";

const outfit = Outfit({ subsets: ["latin"] });
import { Table, ScrollArea, Text, Center, Skeleton, Stack, Tabs, Group, Paper, SimpleGrid, Divider, Box, Select } from "@mantine/core";
import { useApp } from "@/lib/context/AppContext";
import { useAccountColor } from "@/lib/hooks/useAccountColor";
import { useCardBg } from "@/lib/hooks/useCardBg";
import { CARD_RADIUS, CARD_LABEL_STYLE } from "@/lib/cardStyles";
import { computeLevels } from "@/lib/levels";
import { sellCosts } from "@/lib/lotProfit";
import { getAccountSeries } from "@/lib/balanceHistory";
import { monthValue, type MonthValue } from "@/lib/monthValue";
import { useBalances } from "@/lib/hooks/useBalances";
import { realizedOptionTrades as pairOptionTrades, openOptionProfit, type RealizedOptionTrade } from "@/lib/optionTrades";
import type { Transaction } from "@/lib/accountData";
import { fmt, fmtMoney, weekStart, createMask } from "@/lib/format";

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

type Period = "day" | "week" | "month" | "year" | "all";

const PERIODS: { value: Period; label: string }[] = [
  { value: "day",   label: "Daily" },
  { value: "week",  label: "Weekly" },
  { value: "month", label: "Monthly" },
  { value: "year",  label: "Yearly" },
  { value: "all",   label: "All Time" },
];

interface ProfitRow {
  orderId: number;
  date: string;  // dateKey for grouping — uses buy date when available
  time: string;  // sell time for display
  shares: number;
  buyPrice: number;
  sellPrice: number;
  fees: number;   // sell fees (negative); buying shares costs next to nothing
  profit: number;
}


interface DaySummary {
  dateKey: string;   // "2026-03-25"
  label: string;     // "Mar 25"
  dayOfWeek: string; // "Wed"
  equity: number;
  equityTrades: number;
  options: number;
  optionsTrades: number;
  interest: number;
  dividends: number;
  intDivTxns: number;
}

interface WeekSummary {
  weekKey: string;   // Monday date "2026-03-23"
  label: string;     // "Mar 23–29"
  equity: number;
  equityTrades: number;
  options: number;
  optionsTrades: number;
  interest: number;
  dividends: number;
  intDivTxns: number;
}

// Returns "YYYY-MM" for a local date string
function monthKey(dateKey: string): string {
  return dateKey.slice(0, 7);
}

interface MonthSummary {
  monthKey: string; // "2026-03"
  label: string;    // "Mar 2026"
  equity: number;
  equityTrades: number;
  options: number;
  optionsTrades: number;
  interest: number;
  dividends: number;
  intDivTxns: number;
}

// Shared totals shape for day / week / month summary cards.
interface PeriodSummary {
  equity: number;
  equityTrades: number;
  options: number;
  optionsTrades: number;
  interest: number;
  dividends: number;
  intDivTxns: number;
}

/** Every sale, closed option and payment in one period, newest first. */
function ActivityTable({ sales, options, income, empty, color, privacyMode }: {
  sales: ProfitRow[];
  options: RealizedOptionTrade[];
  income: Transaction[];
  empty: string;
  color: string;
  privacyMode: boolean;
}) {
  const mask = createMask(privacyMode);
  const when = (time: string) => <Table.Td><Text size="sm" c="dimmed">{fmtDate(time)}</Text></Table.Td>;
  const fees = (n: number) => (
    <Table.Td ta="right" className="hide-mobile"><Text size="sm" c="dimmed">{n !== 0 ? mask(fmtMoney(n)) : "—"}</Text></Table.Td>
  );
  const amount = (n: number, positive: string) => (
    <Table.Td ta="right"><Text size="sm" fw={600} c={n < 0 ? "red" : positive}>{mask(fmtMoney(n, true))}</Text></Table.Td>
  );
  const items = [
    ...sales.map((r) => ({
      time: r.time,
      el: (
        <Table.Tr key={`eq-${r.orderId}`}>
          {when(r.time)}
          <Table.Td ta="right"><Text size="sm">{mask(fmt(r.shares, 0))}</Text></Table.Td>
          <Table.Td ta="right" className="hide-mobile"><Text size="sm">{mask(`$${fmt(r.buyPrice)}`)}</Text></Table.Td>
          <Table.Td ta="right" className="hide-mobile"><Text size="sm">{mask(`$${fmt(r.sellPrice)}`)}</Text></Table.Td>
          {fees(r.fees)}
          {amount(r.profit, color)}
        </Table.Tr>
      ),
    })),
    ...options.map((o) => ({
      time: o.time,
      el: (
        <Table.Tr key={`opt-${o.id}`}>
          {when(o.time)}
          <Table.Td ta="right"><Text size="sm" c="orange">{mask(String(o.contracts))}</Text></Table.Td>
          <Table.Td colSpan={2} className="hide-mobile">
            <Text size="sm" c="dimmed">
              {mask(`$${fmt(o.strike)} · $${fmt(o.openPrice)} → ${o.closePrice != null ? `$${fmt(o.closePrice)}` : o.how === "assigned" ? "Assigned" : o.how === "exercised" ? "Exercised" : "Expired"}`)}
            </Text>
          </Table.Td>
          {fees(o.fees)}
          {amount(o.net, "orange")}
        </Table.Tr>
      ),
    })),
    ...income.map((t) => ({
      time: t.time,
      el: (
        <Table.Tr key={`txn-${t.activityId}`}>
          {when(t.time)}
          <Table.Td />
          <Table.Td colSpan={3} className="hide-mobile"><Text size="sm" c="dimmed">{t.description}</Text></Table.Td>
          {amount(t.amount, "lime")}
        </Table.Tr>
      ),
    })),
  ].sort((a, b) => Date.parse(b.time) - Date.parse(a.time));

  if (items.length === 0) return <Center h={150}><Text c="dimmed" size="sm">{empty}</Text></Center>;
  return (
    <Table>
      <Table.Thead>
        <Table.Tr>
          <Table.Th>Date / Time</Table.Th>
          <Table.Th ta="right">Qty</Table.Th>
          <Table.Th ta="right" className="hide-mobile">Buy Price</Table.Th>
          <Table.Th ta="right" className="hide-mobile">Sell Price</Table.Th>
          <Table.Th ta="right" className="hide-mobile">Fees</Table.Th>
          <Table.Th ta="right">Profit</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>{items.map((i) => i.el)}</Table.Tbody>
    </Table>
  );
}

function PeriodCard({ summary, value, header, privacyMode, color, selected, onClick, minWidth = 130 }: {
  summary: PeriodSummary;
  /** Adds what price did to the account over the period, below what was earned. */
  value?: MonthValue | null;
  header: React.ReactNode;
  privacyMode: boolean;
  color: string;
  selected?: boolean;
  onClick?: () => void;
  minWidth?: number;
}) {
  const s = summary;
  const total = s.equity + s.options + s.interest + s.dividends;
  const hasActivity =
    s.equityTrades > 0 || s.optionsTrades > 0 || s.options !== 0 || s.interest !== 0 || s.dividends !== 0;
  const mask = createMask(privacyMode);
  const c = (n: number) => n < 0 ? "red" : color;
  const bg = useCardBg(color);

  return (
    <Paper
      p="md"
      radius={CARD_RADIUS}
      onClick={onClick}
      style={{
        minWidth,
        flexShrink: 0,
        height: "100%",
        opacity: hasActivity || value ? 1 : 0.5,
        background: bg,
        cursor: onClick ? "pointer" : undefined,
        outline: selected ? `2px solid var(--mantine-color-${color}-5)` : undefined,
      }}
    >
      <Stack gap={4} justify="flex-start">
        {header}
        <Text fw={700} ta="right" c={!hasActivity ? "dimmed" : total < 0 ? "red" : "white"} className={outfit.className} style={{ fontSize: "1rem" }}>
          {hasActivity ? mask(fmtMoney(total, true)) : "—"}
        </Text>
        <Divider />
        {s.equityTrades > 0 && (
          <Group justify="space-between" gap={4} wrap="nowrap">
            <Text span size="xs" c="dimmed" fw={400}>({s.equityTrades})</Text>
            <Text span size="xs" c={c(s.equity)}>{mask(fmtMoney(s.equity, true))}</Text>
          </Group>
        )}
        {s.options !== 0 && (
          <Group justify="space-between" gap={4} wrap="nowrap">
            {s.optionsTrades > 0 && <Text span size="xs" c="dimmed" fw={400}>({s.optionsTrades})</Text>}
            <Text span size="xs" c={s.options < 0 ? "red" : "orange"} ml="auto">{mask(fmtMoney(s.options, true))}</Text>
          </Group>
        )}
        {(s.interest !== 0 || s.dividends !== 0) && (
          <Group justify="space-between" gap={4} wrap="nowrap">
            <Text span size="xs" c="dimmed" fw={400}>({s.intDivTxns})</Text>
            <Text span size="xs" c="lime">{mask(fmtMoney(s.interest + s.dividends, true))}</Text>
          </Group>
        )}
        {value && (
          <>
            {hasActivity && <Divider />}
            {[
              { label: "Price", amount: value.price },
              { label: "Account", amount: value.change },
            ].map(({ label, amount }) => (
              <Group key={label} justify="space-between" gap={8} wrap="nowrap">
                <Text span size="xs" c="dimmed">{label}</Text>
                <Text span size="xs" c={c(amount)}>{mask(fmtMoney(amount, true))}</Text>
              </Group>
            ))}
          </>
        )}
      </Stack>
    </Paper>
  );
}

/** What the unlabeled lines on each card are, by color. */
function CardLegend({ color }: { color: string }) {
  return (
    <Group gap="md" justify="center">
      {[["Equity", `${color}.5`], ["Options", "orange"], ["Interest and dividends", "lime"]].map(([label, c]) => (
        <Text key={label} size="xs" c={c}>● <Text span size="xs" c="dimmed">{label}</Text></Text>
      ))}
      <Text size="xs" c="dimmed">(n) = number of trades or payments</Text>
    </Group>
  );
}

/** One month's change in account value, and what caused it. */
function MonthValueSummary({ value, privacyMode, color }: { value: MonthValue; privacyMode: boolean; color: string }) {
  const mask = createMask(privacyMode);
  const bg = useCardBg(color);
  const day = (key: string) =>
    new Date(key + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const parts = [
    { label: "Earned", amount: value.earned },
    { label: "Price change", amount: value.price },
    ...(value.moved !== 0 ? [{ label: "Moved in or out", amount: value.moved }] : []),
    { label: "Account value", amount: value.change },
  ];
  return (
    <Paper p="md" radius={CARD_RADIUS} style={{ background: bg }}>
      <SimpleGrid cols={{ base: 2, sm: parts.length }} spacing="md">
        {parts.map(({ label, amount }) => (
          <Box key={label}>
            <Text size="xs" c="dimmed">{label}</Text>
            <Text fw={700} c={amount < 0 ? "red" : color} className={outfit.className}>
              {mask(fmtMoney(amount, true))}
            </Text>
          </Box>
        ))}
      </SimpleGrid>
      <Text size="xs" c="dimmed" mt="sm">
        {mask(fmtMoney(value.from.value))} on {day(value.from.date)} to {mask(fmtMoney(value.to.value))} on {day(value.to.date)}.
        {" "}Price change is the gain or loss on what you were holding, including open options.
        {value.partial && ` The app started recording balances on ${day(value.from.date)}.`}
        {value.movedEstimated && " The amount moved is estimated from a jump in your balance."}
      </Text>
    </Paper>
  );
}

export default function ProfitPage() {
  const { filledOrders, filledOptionOrders, expiredOptionOrders, transactions, snapshotLoading, privacyMode, activeAccount, tqqqShares, tqqqAvgPrice, optionPositions, quote, balanceHistory } = useApp();
  const { balance } = useBalances();
  const accountColor = useAccountColor();
  const summaryBg = useCardBg(accountColor);
  const [now] = useState(() => Date.now());

  const realizedOptionTrades = useMemo(
    () => pairOptionTrades(filledOptionOrders, expiredOptionOrders),
    [filledOptionOrders, expiredOptionOrders],
  );
  // Deposits and withdrawals are in `transactions` too, and aren't profit
  const incomeTxns = useMemo(() => transactions.filter((t) => t.category !== "transfer"), [transactions]);
  const [period, setPeriod] = useState<string>(() => {
    if (typeof window === "undefined") return "month";
    return localStorage.getItem("tqqq-profit-period") ?? "month";
  });

  const handlePeriodChange = (v: string | null) => {
    const next = v ?? "month";
    setPeriod(next);
    localStorage.setItem("tqqq-profit-period", next);
  };

  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [selectedWeek, setSelectedWeek] = useState<string | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);
  const [selectedYear, setSelectedYear] = useState<string | null>(null);

  const mask = createMask(privacyMode);

  const rows = useMemo<ProfitRow[]>(() => {
    const { levelStartingCash, initialLotPrice, sellPercentage, reductionFactor } = activeAccount?.settings ?? {};
    const sells = filledOrders.filter((o) => o.side === "SELL");

    const levels = levelStartingCash && initialLotPrice && sellPercentage && reductionFactor
      ? computeLevels(levelStartingCash, initialLotPrice, sellPercentage, reductionFactor)
      : [];
    const costs = sellCosts(filledOrders, levels);

    // Sells with no known cost (e.g. a manual bulk sale) are dropped: a guessed profit would
    // be meaningless, so they're excluded from both the table and the totals.
    return sells
      .map((o): ProfitRow | null => {
        const buyPrice = costs.get(o.orderId);
        if (buyPrice == null) return null;
        const profit = (o.fillPrice - buyPrice) * o.shares + o.fees;
        return { orderId: o.orderId, date: new Date(o.time).toLocaleDateString("en-CA"), time: o.time, shares: o.shares, buyPrice, sellPrice: o.fillPrice, fees: o.fees, profit };
      })
      .filter((r): r is ProfitRow => r !== null)
      .sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
  }, [filledOrders, activeAccount]);

  const last7Days = useMemo<DaySummary[]>(() => {
    const days: DaySummary[] = [];
    const now = new Date();
    for (let i = 0; i <= 6; i++) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const dateKey = d.toLocaleDateString("en-CA");
      const label = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      const dayOfWeek = d.toLocaleDateString("en-US", { weekday: "short" });

      const dayRows = rows.filter((r) => r.date === dateKey);
      const equity = dayRows.reduce((s, r) => s + r.profit, 0);
      const dayOptions = realizedOptionTrades.filter((o) => new Date(o.time).toLocaleDateString("en-CA") === dateKey);
      const options = dayOptions.reduce((s, o) => s + o.net, 0);
      const dayTxns = incomeTxns.filter((t) => new Date(t.time).toLocaleDateString("en-CA") === dateKey);
      const interest = dayTxns.filter((t) => t.category === "interest").reduce((s, t) => s + t.amount, 0);
      const dividends = dayTxns.filter((t) => t.category === "dividend").reduce((s, t) => s + t.amount, 0);

      days.push({
        dateKey, label, dayOfWeek,
        equity, equityTrades: dayRows.length,
        options, optionsTrades: dayOptions.length,
        interest, dividends, intDivTxns: dayTxns.length,
      });
    }
    return days;
  }, [rows, realizedOptionTrades, incomeTxns]);

  const last12Weeks = useMemo<WeekSummary[]>(() => {
    const weeks: WeekSummary[] = [];
    const todayKey = new Date().toLocaleDateString("en-CA");
    const currentWeekStart = weekStart(todayKey);

    for (let i = 0; i < 12; i++) {
      const sunday = new Date(currentWeekStart + "T00:00:00");
      sunday.setDate(sunday.getDate() - i * 7);
      const wKey = sunday.toLocaleDateString("en-CA");

      const saturday = new Date(sunday);
      saturday.setDate(saturday.getDate() + 6);
      const label = `${sunday.toLocaleDateString("en-US", { month: "short", day: "numeric" })}–${saturday.toLocaleDateString("en-US", { day: "numeric" })}`;

      const weekRows = rows.filter((r) => weekStart(r.date) === wKey);
      const equity = weekRows.reduce((s, r) => s + r.profit, 0);
      const weekOptions = realizedOptionTrades.filter((o) => weekStart(new Date(o.time).toLocaleDateString("en-CA")) === wKey);
      const options = weekOptions.reduce((s, o) => s + o.net, 0);
      const weekTxns = incomeTxns.filter((t) => weekStart(new Date(t.time).toLocaleDateString("en-CA")) === wKey);
      const interest = weekTxns.filter((t) => t.category === "interest").reduce((s, t) => s + t.amount, 0);
      const dividends = weekTxns.filter((t) => t.category === "dividend").reduce((s, t) => s + t.amount, 0);

      weeks.push({
        weekKey: wKey, label,
        equity, equityTrades: weekRows.length,
        options, optionsTrades: weekOptions.length,
        interest, dividends, intDivTxns: weekTxns.length,
      });
    }
    return weeks;
  }, [rows, realizedOptionTrades, incomeTxns]);

  const last12Months = useMemo<MonthSummary[]>(() => {
    const months: MonthSummary[] = [];
    const now = new Date();
    for (let i = 0; i < 12; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const mKey = d.toLocaleDateString("en-CA").slice(0, 7);
      const label = d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
      const monthRows = rows.filter((r) => monthKey(r.date) === mKey);
      const equity = monthRows.reduce((s, r) => s + r.profit, 0);
      const monthOptions = realizedOptionTrades.filter((o) => monthKey(new Date(o.time).toLocaleDateString("en-CA")) === mKey);
      const options = monthOptions.reduce((s, o) => s + o.net, 0);
      const monthTxns = incomeTxns.filter((t) => monthKey(new Date(t.time).toLocaleDateString("en-CA")) === mKey);
      const interest = monthTxns.filter((t) => t.category === "interest").reduce((s, t) => s + t.amount, 0);
      const dividends = monthTxns.filter((t) => t.category === "dividend").reduce((s, t) => s + t.amount, 0);
      months.push({
        monthKey: mKey, label,
        equity, equityTrades: monthRows.length,
        options, optionsTrades: monthOptions.length,
        interest, dividends, intDivTxns: monthTxns.length,
      });
    }
    return months;
  }, [rows, realizedOptionTrades, incomeTxns]);

  // What each month did to the account's value, from the daily balance snapshots
  const monthValues = useMemo(() => {
    const result = new Map<string, MonthValue | null>();
    if (!activeAccount) return result;
    const dateKey = (time: string | number) => new Date(time).toLocaleDateString("en-CA");
    const today = dateKey(now);
    const series = getAccountSeries(balanceHistory, activeAccount.accountNumber, "all", today);
    // Today's snapshot is from the first load of the day; the live balance is newer
    if (balance) series.splice(0, series.length, ...series.filter((p) => p.date !== today), { date: today, value: balance.totalValue });

    const txns = transactions.map((t) => ({ date: dateKey(t.time), amount: t.amount, transfer: t.category === "transfer" }));
    const income = [
      ...rows.map((r) => ({ date: r.date, amount: r.profit })),
      ...realizedOptionTrades.map((o) => ({ date: dateKey(o.time), amount: o.net })),
      ...txns.filter((t) => !t.transfer),
    ];
    const transfers = txns.filter((t) => t.transfer);
    for (const m of last12Months) result.set(m.monthKey, monthValue(series, m.monthKey, income, transfers));
    return result;
  }, [activeAccount, balance, balanceHistory, last12Months, now, realizedOptionTrades, rows, transactions]);

  const allTimeData = useMemo(() => {
    const equityTotal = rows.reduce((s, r) => s + r.profit, 0);
    const optionsTotal = realizedOptionTrades.reduce((s, o) => s + o.net, 0);
    const interestTotal = incomeTxns.filter((t) => t.category === "interest").reduce((s, t) => s + t.amount, 0);
    const dividendsTotal = incomeTxns.filter((t) => t.category === "dividend").reduce((s, t) => s + t.amount, 0);
    const total = equityTotal + optionsTotal + interestTotal + dividendsTotal;

    const yearSet = [...new Set([
      ...rows.map((r) => r.date.slice(0, 4)),
      ...realizedOptionTrades.map((o) => new Date(o.time).toLocaleDateString("en-CA").slice(0, 4)),
      ...incomeTxns.map((t) => new Date(t.time).toLocaleDateString("en-CA").slice(0, 4)),
    ])].sort((a, b) => b.localeCompare(a));

    const years = yearSet.map((year) => {
      const yearRows = rows.filter((r) => r.date.startsWith(year));
      const yearOptions = realizedOptionTrades.filter((o) => new Date(o.time).toLocaleDateString("en-CA").startsWith(year));
      const yearTxns = incomeTxns.filter((t) => new Date(t.time).toLocaleDateString("en-CA").startsWith(year));
      return {
        year,
        equity: yearRows.reduce((s, r) => s + r.profit, 0),
        equityTrades: yearRows.length,
        options: yearOptions.reduce((s, o) => s + o.net, 0),
        optionsTrades: yearOptions.length,
        interest: yearTxns.filter((t) => t.category === "interest").reduce((s, t) => s + t.amount, 0),
        dividends: yearTxns.filter((t) => t.category === "dividend").reduce((s, t) => s + t.amount, 0),
      };
    });
    return { total, trades: rows.length, equityTotal, optionsTotal, intDivTotal: interestTotal + dividendsTotal, years };
  }, [rows, realizedOptionTrades, incomeTxns]);

  const thisYear = String(new Date().getFullYear());
  const years = [...new Set([thisYear, ...allTimeData.years.map((y) => y.year)])].sort().reverse();
  const effectiveYear = selectedYear && years.includes(selectedYear) ? selectedYear : thisYear;

  const yearlyData = useMemo(() => {
    const currentYear = Number(effectiveYear);
    const yearStr = String(currentYear);
    const yearRows = rows.filter((r) => r.date.startsWith(yearStr));
    const yearOptions = realizedOptionTrades.filter((o) => new Date(o.time).toLocaleDateString("en-CA").startsWith(yearStr));
    const yearTxns = incomeTxns.filter((t) => new Date(t.time).toLocaleDateString("en-CA").startsWith(yearStr));
    const equityTotal = yearRows.reduce((s, r) => s + r.profit, 0);
    const optionsTotal = yearOptions.reduce((s, o) => s + o.net, 0);
    const intDivTotal = yearTxns.reduce((s, t) => s + t.amount, 0);
    const yearTotal = equityTotal + optionsTotal + intDivTotal;

    const months: { monthKey: string; label: string; equity: number; equityTrades: number; options: number; interest: number; dividends: number }[] = [];
    for (let m = 0; m < 12; m++) {
      const d = new Date(currentYear, m, 1);
      const mKey = `${currentYear}-${String(m + 1).padStart(2, "0")}`;
      const mRows = yearRows.filter((r) => monthKey(r.date) === mKey);
      const mOptions = yearOptions.filter((o) => monthKey(new Date(o.time).toLocaleDateString("en-CA")) === mKey);
      const mTxns = yearTxns.filter((t) => monthKey(new Date(t.time).toLocaleDateString("en-CA")) === mKey);
      months.push({
        monthKey: mKey,
        label: d.toLocaleDateString("en-US", { month: "long" }),
        equity: mRows.reduce((s, r) => s + r.profit, 0),
        equityTrades: mRows.length,
        options: mOptions.reduce((s, o) => s + o.net, 0),
        interest: mTxns.filter((t) => t.category === "interest").reduce((s, t) => s + t.amount, 0),
        dividends: mTxns.filter((t) => t.category === "dividend").reduce((s, t) => s + t.amount, 0),
      });
    }
    const intDivTxns = yearTxns.length;
    return {
      year: currentYear, total: yearTotal, months,
      equityTotal, equityTrades: yearRows.length,
      optionsTotal, optionsTrades: yearOptions.length,
      intDivTotal, intDivTxns,
    };
  }, [rows, realizedOptionTrades, incomeTxns, effectiveYear]);

  if (snapshotLoading) {
    return (
      <Stack gap="md">
        <Group justify="space-between" align="center">
          <Skeleton height={28} width={155} radius="sm" />
          <Group gap={4}>
            {[52, 62, 72, 55, 75].map((w, i) => (
              <Skeleton key={i} height={30} width={w} radius="sm" />
            ))}
          </Group>
        </Group>
        <ScrollArea type="scroll">
          <Group gap="xs" wrap="nowrap" pb={4} pt={2} px={2} align="stretch">
            {Array.from({ length: 7 }).map((_, i) => (
              <Box key={i} style={{ minWidth: 110, flex: "1 0 110px", opacity: i > 4 ? 0.45 : 1 }}>
                <Skeleton height={100} radius="md" />
              </Box>
            ))}
          </Group>
        </ScrollArea>
        <Table>
          <Table.Thead>
            <Table.Tr>
              {[85, 45, 65, 65, 55].map((w, i) => (
                <Table.Th key={i}><Skeleton height={11} width={w} radius="sm" /></Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {Array.from({ length: 8 }).map((_, i) => (
              <Table.Tr key={i} style={{ opacity: i > 5 ? 0.4 : 1 }}>
                {[75, 35, 55, 55, 50].map((w, j) => (
                  <Table.Td key={j}><Skeleton height={13} width={w + (i % 3 === 0 && j === 0 ? 10 : 0)} radius="sm" /></Table.Td>
                ))}
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Stack>
    );
  }

  const excludedSells = filledOrders.filter((o) => o.side === "SELL").length - rows.length;
  const tqqqTotalCost = tqqqShares * tqqqAvgPrice;
  const tqqqCurrentVal = tqqqShares * quote.price;
  const tqqqUnrealized = tqqqShares === 0 ? 0 : quote.price > 0 ? tqqqCurrentVal - tqqqTotalCost : null;
  const openOptions = optionPositions
    .filter((p) => p.underlyingSymbol === "TQQQ")
    .reduce((sum, p) => sum + openOptionProfit(p), 0);
  const grandTotal = tqqqUnrealized != null ? tqqqUnrealized + openOptions + allTimeData.total : null;

  return (
    <Stack gap="md">
      <Group justify="space-between" align="center">
        <Text fw={700} size="xl">Profit Tracker</Text>
        <Tabs value={period} onChange={handlePeriodChange} color={accountColor}>
          <Tabs.List>
            {PERIODS.map((p) => (
              <Tabs.Tab key={p.value} value={p.value} className="profit-tab">{p.label}</Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs>
      </Group>

      {(period === "day" || period === "week" || period === "month") && <CardLegend color={accountColor} />}

      {period === "day" && (() => {
        const effectiveDay = (selectedDay && last7Days.some((d) => d.dateKey === selectedDay)) ? selectedDay : last7Days[0]?.dateKey ?? null;
        return (
          <ScrollArea type="scroll">
            <Group gap="xs" wrap="nowrap" pb={4} pt={2} px={2} align="stretch">
              {last7Days.map((day) => (
                <Box key={day.dateKey} style={{ minWidth: 110, flex: "1 0 110px" }}>
                  <PeriodCard
                    summary={day}
                    minWidth={110}
                    header={
                      <Group justify="space-between" gap={4} wrap="nowrap" align="flex-start">
                        <Text size="xs" c="dimmed" fw={500}>{day.dayOfWeek}</Text>
                        <Text size="xs" c="dimmed" fw={500}>{day.label.split(" ")[1]}</Text>
                      </Group>
                    }
                    privacyMode={privacyMode}
                    color={accountColor}
                    selected={day.dateKey === effectiveDay}
                    onClick={() => setSelectedDay(day.dateKey)}
                  />
                </Box>
              ))}
            </Group>
          </ScrollArea>
        );
      })()}

      {period === "week" && (() => {
        const effectiveWeek = (selectedWeek && last12Weeks.some((w) => w.weekKey === selectedWeek)) ? selectedWeek : last12Weeks[0]?.weekKey ?? null;
        return (
          <ScrollArea type="scroll">
            <Group gap="xs" wrap="nowrap" pb={4} pt={2} px={2} align="stretch">
              {last12Weeks.map((week) => (
                <PeriodCard
                  key={week.weekKey}
                  summary={week}
                  header={<Text size="xs" c="dimmed" fw={500} ta="right">{week.label}</Text>}
                  privacyMode={privacyMode}
                  color={accountColor}
                  selected={week.weekKey === effectiveWeek}
                  onClick={() => setSelectedWeek(week.weekKey)}
                />
              ))}
            </Group>
          </ScrollArea>
        );
      })()}

      {period === "day" && (() => {
        const effectiveDay = (selectedDay && last7Days.some((d) => d.dateKey === selectedDay)) ? selectedDay : last7Days[0]?.dateKey ?? null;
        const inPeriod = (dateKey: string) => dateKey === effectiveDay;
        const localDate = (time: string) => new Date(time).toLocaleDateString("en-CA");
        return (
          <ActivityTable
            sales={rows.filter((r) => inPeriod(r.date))}
            options={realizedOptionTrades.filter((o) => inPeriod(localDate(o.time)))}
            income={incomeTxns.filter((t) => inPeriod(localDate(t.time)))}
            empty="No activity on this day."
            color={accountColor}
            privacyMode={privacyMode}
          />
        );
      })()}

      {period === "week" && (() => {
        const effectiveWeek = (selectedWeek && last12Weeks.some((w) => w.weekKey === selectedWeek)) ? selectedWeek : last12Weeks[0]?.weekKey ?? null;
        const inPeriod = (dateKey: string) => weekStart(dateKey) === effectiveWeek;
        const localDate = (time: string) => new Date(time).toLocaleDateString("en-CA");
        return (
          <ActivityTable
            sales={rows.filter((r) => inPeriod(r.date))}
            options={realizedOptionTrades.filter((o) => inPeriod(localDate(o.time)))}
            income={incomeTxns.filter((t) => inPeriod(localDate(t.time)))}
            empty="No activity this week."
            color={accountColor}
            privacyMode={privacyMode}
          />
        );
      })()}

      {period === "month" && (() => {
        const effectiveMonth = (selectedMonth && last12Months.some((m) => m.monthKey === selectedMonth)) ? selectedMonth : last12Months[0]?.monthKey ?? null;
        return (
          <ScrollArea type="scroll">
            <Group gap="xs" wrap="nowrap" pb={4} pt={2} px={2} align="stretch">
              {last12Months.map((month) => (
                <PeriodCard
                  key={month.monthKey}
                  summary={month}
                  value={monthValues.get(month.monthKey)}
                  header={<Text size="xs" c="dimmed" fw={500} ta="right">{month.label}</Text>}
                  privacyMode={privacyMode}
                  color={accountColor}
                  selected={month.monthKey === effectiveMonth}
                  onClick={() => setSelectedMonth(month.monthKey)}
                />
              ))}
            </Group>
          </ScrollArea>
        );
      })()}

      {period === "month" && (() => {
        const effectiveMonth = (selectedMonth && last12Months.some((m) => m.monthKey === selectedMonth)) ? selectedMonth : last12Months[0]?.monthKey ?? null;
        const value = effectiveMonth ? monthValues.get(effectiveMonth) : null;
        return value ? <MonthValueSummary value={value} privacyMode={privacyMode} color={accountColor} /> : null;
      })()}

      {period === "month" && (() => {
        const effectiveMonth = (selectedMonth && last12Months.some((m) => m.monthKey === selectedMonth)) ? selectedMonth : last12Months[0]?.monthKey ?? null;
        const inPeriod = (dateKey: string) => monthKey(dateKey) === effectiveMonth;
        const localDate = (time: string) => new Date(time).toLocaleDateString("en-CA");
        return (
          <ActivityTable
            sales={rows.filter((r) => inPeriod(r.date))}
            options={realizedOptionTrades.filter((o) => inPeriod(localDate(o.time)))}
            income={incomeTxns.filter((t) => inPeriod(localDate(t.time)))}
            empty="No activity this month."
            color={accountColor}
            privacyMode={privacyMode}
          />
        );
      })()}

      {period === "year" && (
        <Stack>
          {years.length > 1 && (
            <Select
              aria-label="Year"
              size="xs"
              w={90}
              ml="auto"
              allowDeselect={false}
              value={effectiveYear}
              onChange={setSelectedYear}
              data={years}
            />
          )}
          <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="md">
            {/* Equity */}
            <Paper p="md" radius={CARD_RADIUS} style={{ background: summaryBg, height: "100%" }}>
              <Stack gap={4} h="100%">
                <Text c="dimmed" tt="uppercase" fw={600} ta="center" style={CARD_LABEL_STYLE} mb={6}>Equity</Text>
                <Group justify="space-between" gap={4} wrap="nowrap">
                  <Text size="xs" c="dimmed">Trades</Text>
                  <Text size="xs" fw={500} c="white" ta="right">{yearlyData.equityTrades}</Text>
                </Group>
                <Group justify="space-between" gap={4} wrap="nowrap">
                  <Text size="xs" c="dimmed">Avg / trade</Text>
                  <Text size="xs" fw={500} c="white" ta="right">
                    {yearlyData.equityTrades > 0 ? mask(fmtMoney(yearlyData.equityTotal / yearlyData.equityTrades, true)) : "—"}
                  </Text>
                </Group>
                <Divider mt="auto" />
                <Group justify="space-between" gap={4} wrap="nowrap">
                  <Text size="xs" c="dimmed">Total</Text>
                  <Text fw={700} c={yearlyData.equityTotal < 0 ? "red" : accountColor} ta="right" className={outfit.className} style={{ fontSize: "1rem" }}>
                    {yearlyData.equityTrades > 0 ? mask(fmtMoney(yearlyData.equityTotal, true)) : "—"}
                  </Text>
                </Group>
              </Stack>
            </Paper>

            {/* Options */}
            <Paper p="md" radius={CARD_RADIUS} style={{ background: summaryBg, height: "100%" }}>
              <Stack gap={4} h="100%">
                <Text c="dimmed" tt="uppercase" fw={600} ta="center" style={CARD_LABEL_STYLE} mb={6}>Options</Text>
                <Group justify="space-between" gap={4} wrap="nowrap">
                  <Text size="xs" c="dimmed">Trades</Text>
                  <Text size="xs" fw={500} c="white" ta="right">{yearlyData.optionsTrades}</Text>
                </Group>
                <Group justify="space-between" gap={4} wrap="nowrap">
                  <Text size="xs" c="dimmed">Avg / trade</Text>
                  <Text size="xs" fw={500} c="white" ta="right">
                    {yearlyData.optionsTrades > 0 ? mask(fmtMoney(yearlyData.optionsTotal / yearlyData.optionsTrades, true)) : "—"}
                  </Text>
                </Group>
                <Divider mt="auto" />
                <Group justify="space-between" gap={4} wrap="nowrap">
                  <Text size="xs" c="dimmed">Total</Text>
                  <Text fw={700} c={yearlyData.optionsTotal < 0 ? "red" : "orange"} ta="right" className={outfit.className} style={{ fontSize: "1rem" }}>
                    {yearlyData.optionsTrades > 0 ? mask(fmtMoney(yearlyData.optionsTotal, true)) : "—"}
                  </Text>
                </Group>
              </Stack>
            </Paper>

            {/* Int / Div */}
            <Paper p="md" radius={CARD_RADIUS} style={{ background: summaryBg, height: "100%" }}>
              <Stack gap={4} h="100%">
                <Text c="dimmed" tt="uppercase" fw={600} ta="center" style={CARD_LABEL_STYLE} mb={6}>Int / Div</Text>
                <Group justify="space-between" gap={4} wrap="nowrap">
                  <Text size="xs" c="dimmed">Payments</Text>
                  <Text size="xs" fw={500} c="white" ta="right">{yearlyData.intDivTxns}</Text>
                </Group>
                <Group justify="space-between" gap={4} wrap="nowrap">
                  <Text size="xs" c="dimmed">Avg / payment</Text>
                  <Text size="xs" fw={500} c="white" ta="right">
                    {yearlyData.intDivTxns > 0 ? mask(fmtMoney(yearlyData.intDivTotal / yearlyData.intDivTxns, true)) : "—"}
                  </Text>
                </Group>
                <Divider mt="auto" />
                <Group justify="space-between" gap={4} wrap="nowrap">
                  <Text size="xs" c="dimmed">Total</Text>
                  <Text fw={700} c={yearlyData.intDivTotal < 0 ? "red" : "lime"} ta="right" className={outfit.className} style={{ fontSize: "1rem" }}>
                    {yearlyData.intDivTxns > 0 ? mask(fmtMoney(yearlyData.intDivTotal, true)) : "—"}
                  </Text>
                </Group>
              </Stack>
            </Paper>

            {/* Total */}
            <Paper p="md" radius={CARD_RADIUS} style={{ background: summaryBg, outline: "1px solid var(--mantine-color-dark-4)", height: "100%" }}>
              <Stack gap={4} h="100%">
                <Text c="dimmed" tt="uppercase" fw={600} ta="center" style={CARD_LABEL_STYLE} mb={6}>{yearlyData.year} Total</Text>
                <Group justify="space-between" gap={4} wrap="nowrap">
                  <Text size="xs" c="dimmed">Equity</Text>
                  <Text size="xs" fw={500} c={yearlyData.equityTotal < 0 ? "red" : accountColor} ta="right">
                    {yearlyData.equityTrades > 0 ? mask(fmtMoney(yearlyData.equityTotal, true)) : "—"}
                  </Text>
                </Group>
                <Group justify="space-between" gap={4} wrap="nowrap">
                  <Text size="xs" c="dimmed">Options</Text>
                  <Text size="xs" fw={500} c={yearlyData.optionsTotal < 0 ? "red" : "orange"} ta="right">
                    {yearlyData.optionsTrades > 0 ? mask(fmtMoney(yearlyData.optionsTotal, true)) : "—"}
                  </Text>
                </Group>
                <Group justify="space-between" gap={4} wrap="nowrap">
                  <Text size="xs" c="dimmed">Int / Div</Text>
                  <Text size="xs" fw={500} c="lime" ta="right">
                    {yearlyData.intDivTxns > 0 ? mask(fmtMoney(yearlyData.intDivTotal, true)) : "—"}
                  </Text>
                </Group>
                <Divider mt="auto" />
                <Group justify="space-between" gap={4} wrap="nowrap">
                  <Text size="xs" c="dimmed">Total</Text>
                  <Text fw={700} c={yearlyData.total < 0 ? "red" : "white"} ta="right" className={outfit.className} style={{ fontSize: "1rem" }}>
                    {mask(fmtMoney(yearlyData.total, true))}
                  </Text>
                </Group>
              </Stack>
            </Paper>
          </SimpleGrid>

          <Table>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Month</Table.Th>
                <Table.Th ta="right" className="hide-mobile">Equity</Table.Th>
                <Table.Th ta="right" className="hide-mobile">Options</Table.Th>
                <Table.Th ta="right" className="hide-mobile">Int / Div</Table.Th>
                <Table.Th ta="right" className="show-mobile">Profit</Table.Th>
                <Table.Th ta="right">Total</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {yearlyData.months.map((m) => {
                const total = m.equity + m.options + m.interest + m.dividends;
                const hasActivity = m.equityTrades > 0 || m.options !== 0 || m.interest !== 0 || m.dividends !== 0;
                const intDiv = m.interest + m.dividends;
                return (
                  <Table.Tr key={m.monthKey} style={{ opacity: hasActivity ? 1 : 0.4 }}>
                    <Table.Td><Text size="sm">{m.label}</Text></Table.Td>
                    <Table.Td ta="right" className="hide-mobile">
                      <Text size="sm" c={!hasActivity ? "dimmed" : m.equity >= 0 ? accountColor : "red"}>
                        {m.equityTrades > 0 ? mask(fmtMoney(m.equity, true)) : "—"}
                      </Text>
                    </Table.Td>
                    <Table.Td ta="right" className="hide-mobile">
                      <Text size="sm" c={m.options === 0 ? "dimmed" : m.options < 0 ? "red" : "orange"}>
                        {m.options !== 0 ? mask(fmtMoney(m.options, true)) : "—"}
                      </Text>
                    </Table.Td>
                    <Table.Td ta="right" className="hide-mobile">
                      <Text size="sm" c={intDiv === 0 ? "dimmed" : "lime"}>
                        {intDiv !== 0 ? mask(fmtMoney(intDiv, true)) : "—"}
                      </Text>
                    </Table.Td>
                    <Table.Td ta="right" className="show-mobile">
                      <Stack gap={2} align="center">
                        {m.equityTrades > 0 && <Text size="sm" c={m.equity >= 0 ? accountColor : "red"}>{mask(fmtMoney(m.equity, true))}</Text>}
                        {m.options !== 0 && <Text size="sm" c={m.options < 0 ? "red" : "orange"}>{mask(fmtMoney(m.options, true))}</Text>}
                        {intDiv !== 0 && <Text size="sm" c="lime">{mask(fmtMoney(intDiv, true))}</Text>}
                        {!hasActivity && <Text size="sm" c="dimmed">—</Text>}
                      </Stack>
                    </Table.Td>
                    <Table.Td ta="right">
                      <Text size="sm" fw={600} c={!hasActivity ? "dimmed" : total >= 0 ? accountColor : "red"}>
                        {hasActivity ? mask(fmtMoney(total, true)) : "—"}
                      </Text>
                    </Table.Td>
                  </Table.Tr>
                );
              })}
            </Table.Tbody>
          </Table>
        </Stack>
      )}

      {period === "all" && (
        <Stack>
          <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="md">
            {/* Box 1: TQQQ long position */}
            <Paper p="md" radius={CARD_RADIUS} style={{ background: summaryBg, height: "100%" }}>
              <Stack gap={4} h="100%">
                <Text c="dimmed" tt="uppercase" fw={600} ta="center" style={CARD_LABEL_STYLE} mb={6}>Long Position</Text>

                <Group justify="space-between" gap={4} wrap="nowrap">
                  <Text size="xs" c="dimmed">Cost: {tqqqShares > 0 ? mask(`${tqqqShares.toLocaleString()} × ${fmt(tqqqAvgPrice)}`) : "No shares held"}</Text>
                  <Text size="xs" fw={500} c="white" ta="right">
                    {tqqqShares > 0 && tqqqAvgPrice > 0 ? mask(`$${fmt(tqqqTotalCost, 0)}`) : "—"}
                  </Text>
                </Group>

                <Group justify="space-between" gap={4} wrap="nowrap">
                  <Text size="xs" c="dimmed">Value: {tqqqShares > 0 && quote.price > 0 ? mask(`${tqqqShares.toLocaleString()} × ${fmt(quote.price)}`) : "—"}</Text>
                  <Text size="xs" fw={500} c="white" ta="right">
                    {tqqqShares > 0 && quote.price > 0 ? mask(`$${fmt(tqqqCurrentVal, 0)}`) : "—"}
                  </Text>
                </Group>
                <Divider mt="auto" />
                <Group justify="space-between" gap={4} wrap="nowrap">
                  <Text size="xs" c="dimmed">Gain / loss</Text>
                  <Text fw={700} c={tqqqUnrealized != null && tqqqUnrealized < 0 ? "red" : "white"} ta="right" className={outfit.className} style={{ fontSize: "1rem" }}>
                    {tqqqUnrealized != null ? mask(fmtMoney(tqqqUnrealized, true)) : "—"}
                  </Text>
                </Group>
              </Stack>
            </Paper>

            {/* Box 2: Realized profit breakdown */}
            <Paper p="md" radius={CARD_RADIUS} style={{ background: summaryBg, height: "100%" }}>
              <Stack gap={4} h="100%">
                <Text c="dimmed" tt="uppercase" fw={600} ta="center" style={CARD_LABEL_STYLE} mb={6}>Realized Profit</Text>
                <Group justify="space-between" gap={4} wrap="nowrap">
                  <Text size="xs" c="dimmed">Equity ({allTimeData.trades} trades)</Text>
                  <Text size="xs" fw={500} c={allTimeData.equityTotal < 0 ? "red" : accountColor} ta="right">
                    {mask(fmtMoney(allTimeData.equityTotal, true))}
                  </Text>
                </Group>
                <Group justify="space-between" gap={4} wrap="nowrap">
                  <Text size="xs" c="dimmed">Options</Text>
                  <Text size="xs" fw={500} c={allTimeData.optionsTotal < 0 ? "red" : "orange"} ta="right">
                    {mask(fmtMoney(allTimeData.optionsTotal, true))}
                  </Text>
                </Group>
                <Group justify="space-between" gap={4} wrap="nowrap">
                  <Text size="xs" c="dimmed">Int / Div</Text>
                  <Text size="xs" fw={500} c="lime" ta="right">
                    {mask(fmtMoney(allTimeData.intDivTotal, true))}
                  </Text>
                </Group>
                <Divider mt="auto" />
                <Group justify="space-between" gap={4} wrap="nowrap">
                  <Text size="xs" c="dimmed">Total</Text>
                  <Text fw={700} c={allTimeData.total < 0 ? "red" : "white"} ta="right" className={outfit.className} style={{ fontSize: "1rem" }}>
                    {mask(fmtMoney(allTimeData.total, true))}
                  </Text>
                </Group>
              </Stack>
            </Paper>

            {/* Box 3: Grand total */}
            <Paper p="md" radius={CARD_RADIUS} style={{ background: summaryBg, outline: "1px solid var(--mantine-color-dark-4)", height: "100%" }}>
              <Stack gap={4} h="100%">
                <Text c="dimmed" tt="uppercase" fw={600} ta="center" style={CARD_LABEL_STYLE} mb={6}>Grand Total</Text>
                <Group justify="space-between" gap={4} wrap="nowrap">
                  <Text size="xs" c="dimmed">Shares held</Text>
                  <Text size="xs" fw={500} c={tqqqUnrealized != null && tqqqUnrealized < 0 ? "red" : "white"} ta="right">
                    {tqqqUnrealized != null ? mask(fmtMoney(tqqqUnrealized, true)) : "—"}
                  </Text>
                </Group>
                <Group justify="space-between" gap={4} wrap="nowrap">
                  <Text size="xs" c="dimmed">Open options</Text>
                  <Text size="xs" fw={500} c={openOptions < 0 ? "red" : "white"} ta="right">
                    {mask(fmtMoney(openOptions, true))}
                  </Text>
                </Group>
                <Group justify="space-between" gap={4} wrap="nowrap">
                  <Text size="xs" c="dimmed">Realized</Text>
                  <Text size="xs" fw={500} c={allTimeData.total < 0 ? "red" : "white"} ta="right">
                    {mask(fmtMoney(allTimeData.total, true))}
                  </Text>
                </Group>
                <Divider mt="auto" />
                <Group justify="space-between" gap={4} wrap="nowrap">
                  <Text size="xs" c="dimmed">Total</Text>
                  <Text fw={700} c={grandTotal != null && grandTotal < 0 ? "red" : "white"} ta="right" className={outfit.className} style={{ fontSize: "1rem" }}>
                    {grandTotal != null ? mask(fmtMoney(grandTotal, true)) : "—"}
                  </Text>
                </Group>
              </Stack>
            </Paper>
          </SimpleGrid>

          {allTimeData.years.length === 0 ? (
            <Center h={150}><Text c="dimmed" size="sm">No data.</Text></Center>
          ) : (
            <Table>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Year</Table.Th>
                  <Table.Th ta="right" className="hide-mobile">Equity</Table.Th>
                  <Table.Th ta="right" className="hide-mobile">Options</Table.Th>
                  <Table.Th ta="right" className="hide-mobile">Int / Div</Table.Th>
                  <Table.Th ta="right" className="show-mobile">Profit</Table.Th>
                  <Table.Th ta="right">Total</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {allTimeData.years.map((y) => {
                  const total = y.equity + y.options + y.interest + y.dividends;
                    const intDiv = y.interest + y.dividends;
                  return (
                    <Table.Tr key={y.year}>
                      <Table.Td><Text size="sm">{y.year}</Text></Table.Td>
                      <Table.Td ta="right" className="hide-mobile">
                        <Text size="sm" c={y.equityTrades === 0 ? "dimmed" : y.equity >= 0 ? accountColor : "red"}>
                          {y.equityTrades > 0 ? mask(fmtMoney(y.equity, true)) : "—"}
                        </Text>
                      </Table.Td>
                      <Table.Td ta="right" className="hide-mobile">
                        <Text size="sm" c={y.options === 0 ? "dimmed" : y.options < 0 ? "red" : "orange"}>
                          {y.options !== 0 ? mask(fmtMoney(y.options, true)) : "—"}
                        </Text>
                      </Table.Td>
                      <Table.Td ta="right" className="hide-mobile">
                        <Text size="sm" c={intDiv === 0 ? "dimmed" : "lime"}>
                          {intDiv !== 0 ? mask(fmtMoney(intDiv, true)) : "—"}
                        </Text>
                      </Table.Td>
                      <Table.Td ta="right" className="show-mobile">
                        <Stack gap={2} align="center">
                          {y.equityTrades > 0 && <Text size="sm" c={y.equity >= 0 ? accountColor : "red"}>{mask(fmtMoney(y.equity, true))}</Text>}
                          {y.options !== 0 && <Text size="sm" c={y.options < 0 ? "red" : "orange"}>{mask(fmtMoney(y.options, true))}</Text>}
                          {intDiv !== 0 && <Text size="sm" c="lime">{mask(fmtMoney(intDiv, true))}</Text>}
                        </Stack>
                      </Table.Td>
                      <Table.Td ta="right">
                        <Text size="sm" fw={600} c={total >= 0 ? accountColor : "red"}>
                          {mask(fmtMoney(total, true))}
                        </Text>
                      </Table.Td>
                    </Table.Tr>
                  );
                })}
              </Table.Tbody>
            </Table>
          )}
        </Stack>
      )}

      {excludedSells > 0 && (
        <Text size="xs" c="dimmed">
          {excludedSells} sale{excludedSells !== 1 ? "s are" : " is"} left out of these totals because what the shares cost isn&apos;t known.
        </Text>
      )}
    </Stack>
  );
}
