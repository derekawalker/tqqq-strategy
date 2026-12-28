"use client";

import { Fragment, useRef, useEffect, useState } from "react";
import { Table, Text, Center, ThemeIcon, Stack, Tooltip, Group, Badge, NumberInput, UnstyledButton } from "@mantine/core";
import { IconCheck, IconChevronDown, IconChevronUp, IconPlayerPlayFilled } from "@tabler/icons-react";
import { useLocalStorage, useMediaQuery } from "@mantine/hooks";
import { useApp } from "@/lib/context/AppContext";
import { useLevels } from "@/lib/hooks/useLevels";
import { cumulativeShares, expectedShares, firstLevelShare, levelForPrice } from "@/lib/levels";
import { useBalances } from "@/lib/hooks/useBalances";
import { fmt, fmtMoney, createMask } from "@/lib/format";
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

  const [chartOpen, setChartOpen] = useLocalStorage({ key: "levels-chart-open", defaultValue: true });

  // Once per account, as soon as the price's row exists: price moves and fills must not
  // pull the page away from where it's being read.
  const scrolledFor = useRef<string | null>(null);
  useEffect(() => {
    if (!currentRowRef.current || scrolledFor.current === accountKey) return;
    // Next frame, after the shell has put a newly opened page back to the top
    const frame = requestAnimationFrame(() => {
      scrolledFor.current = accountKey;
      currentRowRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  });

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
          (effectiveBalance * firstLevelShare(R)) / quote.price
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
    <Stack gap="md" pb={chartOpen ? (isMobile ? 230 : 240) : 70}>
      <Group justify="space-between" align="flex-end">
        <Text fw={700} size="xl">
          Levels
        </Text>
        {(level0Shares !== null || balance?.totalValue) && (
          <Tooltip
            label={`Level 0 buy using ${mask(`$${fmt(effectiveBalance!, 0)}`)} at current price $${fmt(quote.price)}`}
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
              <Text size="xs" c="dimmed" pl={12} style={{ whiteSpace: "nowrap" }}>L0 size</Text>
              <NumberInput
                aria-label="Account value to size level 0 from"
                placeholder={balance?.totalValue ? mask(fmt(balance.totalValue, 0)) : "Balance"}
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

      {/* On mobile .app-main scrolls, and its own top padding (header + md) already offsets sticky rows */}
      <Table
        stickyHeader
        stickyHeaderOffset={isMobile ? "calc(-1 * var(--mantine-spacing-md))" : "var(--app-shell-header-height, 0px)"}
      >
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
                    ownedLevels.length > 0 && quote.price > 0
                      ? totalGainLossColor
                      : "dimmed"
                  }
                >
                  {ownedLevels.length > 0 && quote.price > 0
                    ? mask(fmtMoney(totalGainLoss, true))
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
            const gainLoss = owned && quote.price > 0 ? (quote.price - buyPrice) * shares : null;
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
                          {mask(fmtMoney(gainLoss, true))}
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
      <UnstyledButton
        onClick={() => setChartOpen(!chartOpen)}
        aria-expanded={chartOpen}
        w="100%"
        py={4}
        style={{ background: "var(--mantine-color-dark-7)" }}
      >
        <Group gap={4} justify="center">
          <Text size="xs" c="dimmed">{chartOpen ? "Hide chart" : "Show chart"}</Text>
          {chartOpen ? <IconChevronDown size={12} /> : <IconChevronUp size={12} />}
        </Group>
      </UnstyledButton>
      {chartOpen && <MiniChartCard bottomFlush height={isMobile ? 160 : 220} />}
    </div>
    </>
  );
}
