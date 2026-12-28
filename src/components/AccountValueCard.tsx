"use client";

import { Paper, Text, Stack, Group, Box, Skeleton } from "@mantine/core";
import { Outfit } from "next/font/google";

const outfit = Outfit({ subsets: ["latin"] });
import { useApp } from "@/lib/context/AppContext";
import { useAccountColor } from "@/lib/hooks/useAccountColor";
import { useCardBg } from "@/lib/hooks/useCardBg";
import { CARD_RADIUS, CARD_LABEL_STYLE } from "@/lib/cardStyles";
import { useBalances } from "@/lib/hooks/useBalances";
import { ValueBreakdown } from "@/components/ValueBreakdown";
import { AnimatedNumber } from "@/components/AnimatedNumber";
import { fmt, createMask } from "@/lib/format";
import { usePendingBuyCost } from "@/lib/hooks/usePendingBuyCost";
import { useCSPCollateral } from "@/lib/hooks/useCSPCollateral";

export function AccountValueCard() {
  const { privacyMode } = useApp();
  const { balance, loading } = useBalances();
  const pendingBuyCost = usePendingBuyCost();
  const cspCollateral = useCSPCollateral();

  const mask = createMask(privacyMode);

  const color = useAccountColor("teal");
  const bg = useCardBg(color);

  if (loading && !balance) {
    return (
      <Paper p="md" radius={CARD_RADIUS} style={{ background: "var(--mantine-color-dark-8)", height: "100%" }}>
        <Stack gap="sm">
          <Skeleton height={20} width={140} />
          <Skeleton height={12} radius={CARD_RADIUS} />
          <Skeleton height={60} />
        </Stack>
      </Paper>
    );
  }

  const totalLabel = mask(`$${fmt(balance?.totalValue ?? 0, 0)}`);

  return (
    <Paper p="md" radius={CARD_RADIUS} style={{ background: bg, height: "100%" }}>
      <Stack gap="md" h="100%" style={{ containerType: "inline-size" }}>
        {/* Title + total */}
        <Group justify="space-between" align="flex-start">
          <Text c="dimmed" tt="uppercase" fw={600} ta="center" w="100%" style={CARD_LABEL_STYLE}>Account Value</Text>
        </Group>
        <AnimatedNumber
          value={totalLabel}
          className={outfit.className}
          // Longer totals shrink to fit the card's width
          style={{ fontSize: `min(4rem, ${165 / totalLabel.length}cqi)`, fontWeight: 700, lineHeight: 1, color: "white", width: "100%" }}
        />

        <ValueBreakdown balance={balance} barHeight={20} mask={mask} />

        {/* Divider + pending / available */}
        <Stack gap={6} mt="auto">
          <Box style={{ height: 1, background: "var(--mantine-color-dark-4)" }} />
          {cspCollateral != null && (
            <Group justify="space-between">
              <Text size="xs" c="dimmed">CSP collateral</Text>
              <Text size="xs" fw={600} c="grape">
                {mask(`$${fmt(cspCollateral, 0)}`)}
              </Text>
            </Group>
          )}
          <Group justify="space-between">
            <Text size="xs" c="dimmed">Pending trades</Text>
            <Text size="xs" fw={600} c="orange">
              {pendingBuyCost != null ? mask(`$${fmt(pendingBuyCost, 0)}`) : "—"}
            </Text>
          </Group>
          <Group justify="space-between">
            <Text size="xs" c="dimmed">Buying power</Text>
            <Text size="xs" fw={600} c="teal">
              {balance != null ? mask(`$${fmt(balance.cashAvailableForTrading, 0)}`) : "—"}
            </Text>
          </Group>
        </Stack>
      </Stack>
    </Paper>
  );
}
