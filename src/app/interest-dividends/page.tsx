"use client";

import { useMemo, useState } from "react";
import {
  Table, Text, Stack, Skeleton, Paper, Badge, ScrollArea, SimpleGrid, Group, Select, SegmentedControl,
} from "@mantine/core";
import { Outfit } from "next/font/google";
import { useApp } from "@/lib/context/AppContext";
import { useCardBg } from "@/lib/hooks/useCardBg";
import { CARD_RADIUS } from "@/lib/cardStyles";

const outfit = Outfit({ subsets: ["latin"] });

import { fmtMoney, fmtDateShort as fmtDate, createMask } from "@/lib/format";
import { useAccountColor } from "@/lib/hooks/useAccountColor";

export default function InterestDividendsPage() {
  const { privacyMode, transactions, snapshotLoading } = useApp();
  const color = useAccountColor();
  const bg = useCardBg(color);
  const mask = createMask(privacyMode);

  const accountTransactions = useMemo(() => {
    return transactions.filter((t) => t.category === "interest" || t.category === "dividend");
  }, [transactions]);

  const [type, setType] = useState("all");
  const [year, setYear] = useState("all");
  const yearOf = (time: string) => String(new Date(time).getFullYear());
  const years = [...new Set(accountTransactions.map((t) => yearOf(t.time)))].sort().reverse();
  // Another account may have nothing in the chosen year
  const shownYear = years.includes(year) ? year : "all";
  // The totals follow the year; the type only narrows the list below them
  const inYear = accountTransactions.filter((t) => shownYear === "all" || yearOf(t.time) === shownYear);
  const listed = inYear.filter((t) => type === "all" || t.category === type);

  const totalOf = (category: string) =>
    inYear.filter((t) => t.category === category).reduce((s, t) => s + t.amount, 0);
  const totalDividends = totalOf("dividend");
  const totalInterest = totalOf("interest");
  const total = totalDividends + totalInterest;

  if (snapshotLoading) {
    return (
      <Stack gap="md">
        <Skeleton height={28} width={200} radius="sm" />
        <SimpleGrid cols={3} spacing="md">
          {["Dividends", "Interest", "Total"].map((label) => (
            <Paper key={label} p="md" radius={CARD_RADIUS} style={{ background: bg }}>
              <Stack align="center" gap={6}>
                <Skeleton height={11} width={label.length * 7} radius="sm" />
                <Skeleton height={22} width={80} radius="sm" />
              </Stack>
            </Paper>
          ))}
        </SimpleGrid>
        <Table>
          <Table.Thead>
            <Table.Tr>
              {["Date", "Description", "Type", "Amount"].map((col) => (
                <Table.Th key={col}><Skeleton height={11} width={col.length * 6.5} radius="sm" /></Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {Array.from({ length: 10 }).map((_, i) => (
              <Table.Tr key={i} style={{ opacity: i > 7 ? 0.4 : 1 }}>
                <Table.Td><Skeleton height={13} width={52} radius="sm" /></Table.Td>
                <Table.Td><Skeleton height={13} width={100 + (i % 3) * 25} radius="sm" /></Table.Td>

                <Table.Td><Skeleton height={18} width={58} radius="xl" /></Table.Td>
                <Table.Td><Skeleton height={13} width={55} radius="sm" style={{ marginLeft: "auto" }} /></Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Stack>
    );
  }

  return (
    <Stack gap="md">
      <Group justify="space-between">
        <Text fw={700} size="xl">Interest & Dividends</Text>
        <Group gap="xs" wrap="nowrap">
          <SegmentedControl
            size="xs"
            value={type}
            onChange={setType}
            data={[
              { label: "All", value: "all" },
              { label: "Dividends", value: "dividend" },
              { label: "Interest", value: "interest" },
            ]}
          />
          <Select
            aria-label="Year"
            size="xs"
            w={104}
            allowDeselect={false}
            value={shownYear}
            onChange={(v) => setYear(v ?? "all")}
            data={[{ value: "all", label: "All years" }, ...years]}
          />
        </Group>
      </Group>
      <SimpleGrid cols={3} spacing="md">
        <Paper p="md" radius={CARD_RADIUS} style={{ background: bg }}>
          <Stack align="center" gap={4}>
            <Text size="xs" c="dimmed" tt="uppercase" fw={600} lts={0.5}>Dividends</Text>
            <Text fw={800} size="xl" c={totalDividends < 0 ? "red" : "white"} className={outfit.className}>
              {mask(fmtMoney(totalDividends))}
            </Text>
          </Stack>
        </Paper>
        <Paper p="md" radius={CARD_RADIUS} style={{ background: bg }}>
          <Stack align="center" gap={4}>
            <Text size="xs" c="dimmed" tt="uppercase" fw={600} lts={0.5}>Interest</Text>
            <Text fw={800} size="xl" c={totalInterest < 0 ? "red" : "white"} className={outfit.className}>
              {mask(fmtMoney(totalInterest))}
            </Text>
          </Stack>
        </Paper>
        <Paper p="md" radius={CARD_RADIUS} style={{ background: bg }}>
          <Stack align="center" gap={4}>
            <Text size="xs" c="dimmed" tt="uppercase" fw={600} lts={0.5}>Total</Text>
            <Text fw={800} size="xl" c={total < 0 ? "red" : "white"} className={outfit.className}>
              {mask(fmtMoney(total))}
            </Text>
          </Stack>
        </Paper>
      </SimpleGrid>

      <ScrollArea>
          {listed.length === 0 ? (
            <Text size="sm" c="dimmed" p="md">Nothing to show here.</Text>
          ) : (
            <Table>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Date</Table.Th>
                  <Table.Th>Description</Table.Th>

                  <Table.Th>Type</Table.Th>
                  <Table.Th ta="right">Amount</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {listed.map((t) => (
                  <Table.Tr key={t.activityId}>
                    <Table.Td>
                      <Text size="sm" style={{ whiteSpace: "nowrap" }}>{fmtDate(t.time)}</Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm" style={{ overflowWrap: "anywhere" }}>{t.description}</Text>
                    </Table.Td>

                    <Table.Td>
                      <Badge
                        size="sm"
                        color={t.category === "dividend" ? color : "teal"}
                        variant="light"
                        style={{ minWidth: "max-content" }}
                      >
                        {t.category}
                      </Badge>
                    </Table.Td>
                    <Table.Td ta="right">
                      <Text size="sm" c={t.amount >= 0 ? color : "red"}>
                        {mask(fmtMoney(t.amount, true))}
                      </Text>
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          )}
        </ScrollArea>
    </Stack>
  );
}
