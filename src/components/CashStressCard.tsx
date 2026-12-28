"use client";

import { Paper, Text, Stack, Group, Tooltip } from "@mantine/core";
import { IconInfoCircle } from "@tabler/icons-react";
import { useRouter } from "next/navigation";
import { useApp } from "@/lib/context/AppContext";
import { createMask, fmtMoney } from "@/lib/format";
import { useAccountColor } from "@/lib/hooks/useAccountColor";
import { useCardBg } from "@/lib/hooks/useCardBg";
import { useCashStress } from "@/lib/hooks/useCashStress";
import { CARD_RADIUS, CARD_LABEL_STYLE } from "@/lib/cardStyles";

/**
 * Cash double-commitment stress card: in a fast drop, unpurchased ladder
 * levels and open short TQQQ put assignments both pull from the same cash
 * pool. This shows the worst-case shortfall across a price sweep.
 */
export function CashStressCard() {
  const { privacyMode } = useApp();
  const color = useAccountColor("dark");
  const bg = useCardBg(color);
  const router = useRouter();
  const mask = createMask(privacyMode);
  const stress = useCashStress();

  if (!stress || stress.points.length === 0) {
    return (
      <Paper p="md" radius={CARD_RADIUS} onClick={() => router.push("/levels")} style={{ background: bg, cursor: "pointer", height: "100%" }}>
        <Stack align="center" gap={8} justify="center" style={{ height: "100%" }}>
          <Text c="dimmed" tt="uppercase" fw={600} style={CARD_LABEL_STYLE}>Cash Stress</Text>
          <Text size="sm" c="dimmed">—</Text>
        </Stack>
      </Paper>
    );
  }

  const { worst, cashAvailable, runsOutAt, currentPrice } = stress;
  const hasShortfall = (worst?.shortfall ?? 0) > 0;
  const headline = worst
    ? mask(fmtMoney(-worst.shortfall, true, 0))
    : "—";
  const headlineColor = hasShortfall ? "var(--mantine-color-red-6)" : "white";

  return (
    <Paper p="md" radius={CARD_RADIUS} onClick={() => router.push("/levels")} style={{ background: bg, cursor: "pointer", height: "100%" }}>
      <Stack gap="xs" align="center" justify="center" style={{ height: "100%" }}>
        <Group gap={4} align="center">
          <Text c="dimmed" tt="uppercase" fw={600} style={CARD_LABEL_STYLE}>Cash Stress</Text>
          <Tooltip
            label="Worst-case shortfall if the ladder's remaining buy levels and any open short TQQQ puts all get hit in a fast drop, vs. your cash and money market funds."
            withArrow
            multiline
            w={260}
            radius="xs"
            events={{ hover: true, focus: true, touch: true }}
          >
            <IconInfoCircle size={13} onClick={(e) => e.stopPropagation()} style={{ color: "var(--mantine-color-dimmed)", cursor: "default", marginTop: 1 }} />
          </Tooltip>
        </Group>
        <Text fw={700} style={{ fontSize: "1.75rem", lineHeight: 1, color: headlineColor }}>
          {headline}
        </Text>
        {worst && (
          <Text size="xs" c="dimmed" ta="center">
            {hasShortfall ? "short" : "surplus"} at ${worst.price.toFixed(2)} ({worst.pctFromCurrent.toFixed(0)}%) ·
            {" "}need {mask(fmtMoney(worst.totalNeeded, false, 0))}, have {mask(fmtMoney(cashAvailable, false, 0))}
          </Text>
        )}
        {hasShortfall && runsOutAt != null && (
          <Text size="xs" c="red.4" ta="center">
            Cash runs out at {mask(fmtMoney(runsOutAt))} ({((runsOutAt / currentPrice - 1) * 100).toFixed(0)}%)
          </Text>
        )}
      </Stack>
    </Paper>
  );
}
