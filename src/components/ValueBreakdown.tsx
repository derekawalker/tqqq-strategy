"use client";

import { Box, Group, Stack, Text } from "@mantine/core";
import type { AccountBalance } from "@/lib/accountData";
import { fmt, fmtMoney } from "@/lib/format";

const SEGMENTS = [
  { key: "tqqqValue", label: "TQQQ", color: "#339af0" },
  { key: "moneyMarketValue", label: "SWVXX & SGOV", color: "#51cf66" },
  { key: "optionsValue", label: "Options", color: "#cc5de8" },
  { key: "cash", label: "Cash", color: "#fcc419" },
  { key: "otherValue", label: "Other", color: "#868e96" },
] as const;

/**
 * What an account's value is made of: a bar and its legend. Sold options are owed, so they take
 * away from the total: the legend shows them as negative and the bar leaves them out.
 */
export function ValueBreakdown({ balance, barHeight, mask }: {
  balance: AccountBalance | null;
  barHeight: number;
  mask: (s: string) => string;
}) {
  const total = balance?.totalValue ?? 0;
  const segments = SEGMENTS.map((s) => ({ ...s, value: balance?.[s.key] ?? 0 })).filter((s) => s.value !== 0);
  const held = segments.filter((s) => s.value > 0);
  const heldTotal = held.reduce((sum, s) => sum + s.value, 0);

  return (
    <>
      <Box style={{ display: "flex", height: barHeight, borderRadius: 5, overflow: "hidden", background: "var(--mantine-color-dark-4)" }}>
        {held.map((s) => (
          <Box key={s.key} style={{ width: `${(s.value / heldTotal) * 100}%`, height: "100%", background: s.color }} />
        ))}
      </Box>
      <Stack gap={4}>
        {segments.map((s) => (
          <Group key={s.key} justify="space-between" wrap="nowrap">
            <Group gap={6} wrap="nowrap">
              <Box style={{ width: 9, height: 9, borderRadius: 2, background: s.color, flexShrink: 0 }} />
              <Text size="xs" c="dimmed">{s.label}{s.value < 0 && " (owed)"}</Text>
            </Group>
            <Group gap={8} wrap="nowrap">
              <Text size="xs" fw={500}>{mask(fmtMoney(s.value, false, 0))}</Text>
              <Text size="xs" c="dimmed" w={40} ta="right">{total > 0 ? `${fmt((s.value / total) * 100, 1)}%` : "—"}</Text>
            </Group>
          </Group>
        ))}
      </Stack>
    </>
  );
}
