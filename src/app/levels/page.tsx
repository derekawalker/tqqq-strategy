"use client";

import { Fragment, useRef, useEffect, useState } from "react";
import { Table, Text, Center, ThemeIcon, Stack, Tooltip, Group, Badge, NumberInput } from "@mantine/core";
import { IconCheck, IconPlayerPlayFilled } from "@tabler/icons-react";
import { useMediaQuery } from "@mantine/hooks";
import { useApp } from "@/lib/context/AppContext";
import { useLevels } from "@/lib/hooks/useLevels";
import { cumulativeShares, expectedShares, levelForPrice } from "@/lib/levels";
import { useBalances } from "@/lib/hooks/useBalances";
import { fmt, createMask } from "@/lib/format";
import { useAccountColor } from "@/lib/hooks/useAccountColor";
import { MiniChartCard } from "@/components/MiniChartCard";
import { CARD_RADIUS } from "@/lib/cardStyles";

function ProgressRow({
  progress,
  color,
  paddingTop,
  paddingBottom,
  cols,
}: {
  progress: number;
  color: string;
  paddingTop: number;
  paddingBottom: number;
  cols: number;
}) {
  return (
    <Table.Tr style={{ background: "transparent" }}>
      <Table.Td
        colSpan={cols}
        style={{ padding: 0, paddingTop, paddingBottom, border: "none" }}
      >
        <div
          style={{
            height: 5,
            background: "var(--mantine-color-dark-5)",
            borderRadius: 2,
          }}
        >
          <div
            style={{
              height: "100%",
              width: `${progress}%`,
              background: `color-mix(in srgb, var(--mantine-color-${color}-7) ${progress}%, var(--mantine-color-gray-7))`,
              borderRadius: 2,
            }}
          />
        </div>
      </Table.Td>
    </Table.Tr>
  );
}

export default function LevelsPage() {
  const isMobile = useMediaQuery("(max-width: 768px)");
  const { activeAccount, privacyMode, quote } = useApp();
  const summary = useLevels();
  const accountColor = useAccountColor();
  const { balance } = useBalances();
  const [customBalances, setCustomBalances] = useState<Record<string, number | string>>({});
  const accountKey = activeAccount?.accountNumber ?? "";
  const customBalance = customBalances[accountKey] ?? "";
  const setCustomBalance = (val: number | string) =>
    setCustomBalances((prev) => ({ ...prev, [accountKey]: val }));
  const currentRowRef = useRef<HTMLTableRowElement>(null);

  useEffect(() => {
    currentRowRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, [summary?.currentLevel, activeAccount?.accountNumber]);

  if (!summary) {
    return (
      <Center h={200}>
        <Text c="dimmed" size="sm">
          Configure account settings to see levels.
        </Text>
      </Center>
    );
  }

  const { levels, currentLevel, ownedLevels } = summary;
  const priceLevel = quote.loading ? -1 : levelForPrice(levels, quote.price);

  const settings = activeAccount?.settings;
  const R = settings?.reductionFactor ?? null;
  const effectiveBalance =
    typeof customBalance === "number" && customBalance > 0
      ? customBalance
      : (balance?.totalValue ?? null);
  const level0Shares: number | null =
    R !== null && !quote.loading && quote.price > 0 && effectiveBalance
      ? Math.round(
          (effectiveBalance * ((1 - R) / (1 - Math.pow(R, 88)))) / quote.price
        )
      : null;

  const sharesThrough = cumulativeShares(levels);
  const totalShares = expectedShares(summary);
  const totalCost = ownedLevels.reduce((sum, l) => sum + l.cost, 0);
  const totalGainLoss = ownedLevels.reduce(
    (sum, l) => sum + (quote.price - l.buyPrice) * l.shares,
    0,
  );
  const totalGainLossColor = totalGainLoss >= 0 ? "teal" : "red";

  const mask = createMask(privacyMode);

  return (
    <>
    <Stack gap="md" pb={isMobile ? 230 : 240}>
      <Group justify="space-between" align="flex-end">
        <Text fw={700} size="xl">
          Levels
        </Text>
        {(level0Shares !== null || balance?.totalValue) && (
          <Tooltip
            label={`Level 0 buy using $${fmt(effectiveBalance!, 0)} at current price $${fmt(quote.price)}`}
            withArrow
            disabled={level0Shares === null}
          >
            <Group
              gap={0}
              align="center"
              style={{
                border: `1px solid var(--mantine-color-${accountColor}-7)`,
                borderRadius: "var(--mantine-radius-xl)",
                overflow: "hidden",
              }}
            >
              <NumberInput
                placeholder={balance?.totalValue ? `${fmt(balance.totalValue, 0)}` : "Balance"}
                value={customBalance}
                onChange={setCustomBalance}
                prefix="$"
                thousandSeparator=","
                decimalScale={0}
                hideControls
                size="xs"
                w={90}
                variant="unstyled"
                styles={{
                  input: {
                    textAlign: "right",
                    paddingLeft: 10,
                    paddingRight: 8,
                    color: `var(--mantine-color-${accountColor}-3)`,
                    fontSize: "var(--mantine-font-size-xs)",
                  },
                }}
              />
              {level0Shares !== null && (
                <Badge variant="light" color={accountColor} size="lg" style={{ borderRadius: 0 }}>
                  {mask(fmt(level0Shares, 0))}
                </Badge>
              )}
            </Group>
          </Tooltip>
        )}
      </Group>

      <Table>
        <Table.Thead>
          <Table.Tr style={{ verticalAlign: "top" }}>
            <Table.Th w={40} />
            <Table.Th>
              Level
              <Text size="xs" c="dimmed">
                {currentLevel >= 0 ? currentLevel : "—"}
              </Text>
            </Table.Th>
            <Table.Th>Buy Price</Table.Th>
            <Table.Th>Sell Price</Table.Th>
            <Table.Th>
              Shares
              <Text size="xs" c="dimmed">
                {ownedLevels.length > 0 ? mask(fmt(totalShares, 0)) : "—"}
              </Text>
            </Table.Th>
            <Table.Th>Total Shares</Table.Th>
            {!isMobile && (
              <Table.Th>
                Cost
                <Text size="xs" c="dimmed">
                  {ownedLevels.length > 0 ? mask(`$${fmt(totalCost)}`) : "—"}
                </Text>
              </Table.Th>
            )}
            {!isMobile && (
              <Table.Th>
                Gain / Loss
                <Text
                  size="xs"
                  c={
                    ownedLevels.length > 0 && !quote.loading
                      ? totalGainLossColor
                      : "dimmed"
                  }
                >
                  {ownedLevels.length > 0 && !quote.loading
                    ? mask(
                        `${totalGainLoss >= 0 ? "+" : ""}$${fmt(totalGainLoss)}`,
                      )
                    : "—"}
                </Text>
              </Table.Th>
            )}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {levels.map(({ n, buyPrice, sellPrice, shares, cost }) => {
            const owned = n <= currentLevel;
            const inRange = n === priceLevel;
            const progress = inRange
              ? Math.min(100, ((quote.price - buyPrice) / (sellPrice - buyPrice)) * 100)
              : 0;
            const gainLoss = owned ? (quote.price - buyPrice) * shares : null;
            const gainLossColor =
              gainLoss == null ? undefined : gainLoss >= 0 ? "teal" : "red";

            return (
              <Fragment key={n}>
                {inRange && (
                  <ProgressRow
                    progress={progress}
                    color={accountColor}
                    paddingTop={6}
                    paddingBottom={0}
                    cols={isMobile ? 6 : 8}
                  />
                )}
                <Table.Tr
                  ref={inRange ? currentRowRef : undefined}
                  style={
                    inRange
                      ? {
                          background: `color-mix(in srgb, var(--mantine-color-${accountColor}-7) 8%, transparent)`,
                        }
                      : undefined
                  }
                >
                  <Table.Td style={{ position: "relative" }}>
                    {inRange && (
                      <Tooltip label="Current price level" withArrow>
                        <IconPlayerPlayFilled
                          size={10}
                          color={`var(--mantine-color-${accountColor}-5)`}
                          style={{
                            position: "absolute",
                            left: -4,
                            top: "50%",
                            transform: "translateY(-50%)",
                            cursor: "default",
                          }}
                        />
                      </Tooltip>
                    )}
                    {owned && (
                      <ThemeIcon variant="subtle" color="teal" size="sm">
                        <IconCheck size={12} />
                      </ThemeIcon>
                    )}
                  </Table.Td>
                  <Table.Td>{n}</Table.Td>
                  <Table.Td>{mask(`$${fmt(buyPrice)}`)}</Table.Td>
                  <Table.Td>{mask(`$${fmt(sellPrice)}`)}</Table.Td>
                  <Table.Td>{mask(fmt(shares, 0))}</Table.Td>
                  {/* The last owned level's total is the share count to hold; the highlighted row only marks the price */}
                  <Table.Td c={n === currentLevel ? `${accountColor}.5` : "dimmed"} fw={n === currentLevel ? 700 : undefined}>
                    {mask(fmt(sharesThrough[n], 0))}
                  </Table.Td>
                  {!isMobile && <Table.Td>{mask(`$${fmt(cost)}`)}</Table.Td>}
                  {!isMobile && (
                    <Table.Td>
                      {gainLoss != null && (
                        <Text size="sm" c={gainLossColor}>
                          {mask(`${gainLoss >= 0 ? "+" : ""}$${fmt(gainLoss)}`)}
                        </Text>
                      )}
                    </Table.Td>
                  )}
                </Table.Tr>
                {inRange && (
                  <ProgressRow
                    progress={progress}
                    color={accountColor}
                    paddingTop={0}
                    paddingBottom={6}
                    cols={isMobile ? 6 : 8}
                  />
                )}
              </Fragment>
            );
          })}
        </Table.Tbody>
      </Table>
    </Stack>
    <div
      style={{
        position: "sticky",
        bottom: 0,
        zIndex: 10,
        borderTop: "1px solid var(--mantine-color-dark-4)",
        borderLeft: "1px solid var(--mantine-color-dark-4)",
        borderRight: "1px solid var(--mantine-color-dark-4)",
        borderRadius: `${CARD_RADIUS} ${CARD_RADIUS} 0 0`,
        overflow: "hidden",
      }}
    >
      <MiniChartCard bottomFlush height={isMobile ? 160 : 220} />
    </div>
    </>
  );
}
