"use client";

import { useState } from "react";
import { Stack, Group, Text, Button, Badge, Table, ScrollArea, ActionIcon, Modal, Alert } from "@mantine/core";
import { IconTrash } from "@tabler/icons-react";
import { useMediaQuery } from "@mantine/hooks";
import { useApp } from "@/lib/context/AppContext";
import { fmt, createMask } from "@/lib/format";

export interface QueueItem {
  key: string;
  type: "place" | "cancel";
  side: "BUY" | "SELL";
  shares: number;
  price: number;
  /** Extra context shown under the row, e.g. the order this one waits on. */
  note?: string;
  onRemove: () => void;
}

/**
 * Shared order-queue panel — sticky at the bottom of the page, used by the working-orders page.
 * Renders nothing when empty. Owns its own submit-confirm modal; the parent supplies the items and
 * the submit/clear handlers.
 */
export function OrderQueue({
  items,
  onClear,
  onSubmit,
  submitting = false,
  sent = 0,
  buyingPower = null,
  disabled = false,
  failures = [],
}: {
  items: QueueItem[];
  onClear: () => void;
  onSubmit: () => void;
  submitting?: boolean;
  /** How many the broker has answered so far, while submitting. */
  sent?: number;
  buyingPower?: number | null;
  /** Submitting is off, e.g. while the orders on screen may be out of date. */
  disabled?: boolean;
  failures?: string[];
}) {
  const isMobile = useMediaQuery("(max-width: 768px)");
  const { privacyMode } = useApp();
  const mask = createMask(privacyMode);
  const [confirm, setConfirm] = useState(false);

  if (items.length === 0) return null;

  const cancels = items.filter((i) => i.type === "cancel").length;
  const places = items.filter((i) => i.type === "place").length;
  const buyCost = (type: QueueItem["type"]) =>
    items.filter((i) => i.type === type && i.side === "BUY").reduce((s, i) => s + i.shares * i.price, 0);
  const placeCost = buyCost("place");
  // Cancelled buys give back the cash they were holding
  const available = buyingPower === null ? null : buyingPower + buyCost("cancel");
  const tooMuch = available !== null && placeCost > available;
  const costLine = placeCost > 0 && (
    <Text size="xs" c={tooMuch ? "red.4" : "dimmed"}>
      Buys total {mask(`$${fmt(placeCost)}`)}
      {available !== null && ` of ${mask(`$${fmt(available)}`)} available${tooMuch ? ". The broker may reject some" : ""}`}
    </Text>
  );
  const confirmMsg =
    cancels > 0 && places > 0
      ? `Submit ${cancels} cancellation${cancels !== 1 ? "s" : ""} and ${places} new order${places !== 1 ? "s" : ""}?`
      : cancels > 0
        ? `Submit ${cancels} cancellation${cancels !== 1 ? "s" : ""}?`
        : `Submit ${places} new order${places !== 1 ? "s" : ""}?`;

  return (
    <>
      <div style={{ position: "sticky", bottom: 0, zIndex: 20, marginTop: "auto" }}>
        <Stack
          gap="xs"
          p="sm"
          style={{
            border: "1px solid var(--mantine-color-blue-7)",
            borderRadius: 8,
            background: "var(--mantine-color-dark-7)",
            boxShadow: "0 8px 24px rgba(0, 0, 0, 0.5)",
          }}
        >
          <Group justify="space-between" align="center">
            <Text fw={700} size="xs">
              Queued Orders ({items.length})
              <Text span c="dimmed" fw={400}> · Limit · GTC · Ext Overnight</Text>
            </Text>
            <Button variant="subtle" color="gray" size="compact-xs" disabled={submitting} onClick={onClear}>Clear All</Button>
          </Group>

          <ScrollArea.Autosize mah={isMobile ? 150 : 220}>
            <Table fz="xs" verticalSpacing={3} horizontalSpacing="xs" withRowBorders={false}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Type</Table.Th>
                  <Table.Th>Side</Table.Th>
                  <Table.Th ta="right">Shares</Table.Th>
                  <Table.Th ta="right">Price</Table.Th>
                  <Table.Th />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {items.map((it) => (
                  <Table.Tr key={it.key}>
                    <Table.Td>
                      <Badge size="xs" color={it.type === "cancel" ? "red" : "teal"} variant="light">
                        {it.type === "cancel" ? "Cancel" : "Place"}
                      </Badge>
                    </Table.Td>
                    <Table.Td>
                      <Text size="xs" fw={600} c={it.side === "BUY" ? "teal" : "red"}>{it.side}</Text>
                      {it.note && <Text size="xs" c="dimmed">{mask(it.note)}</Text>}
                    </Table.Td>
                    <Table.Td ta="right">{mask(fmt(it.shares, 0))}</Table.Td>
                    <Table.Td ta="right">{mask(`$${fmt(it.price)}`)}</Table.Td>
                    <Table.Td ta="right">
                      <ActionIcon size="xs" color={it.type === "cancel" ? "red" : "teal"} variant="subtle" disabled={submitting} onClick={it.onRemove}>
                        <IconTrash size={13} />
                      </ActionIcon>
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </ScrollArea.Autosize>

          {failures.length > 0 && (
            <Alert color="red" variant="light" p="xs">
              {failures.map((f, i) => <Text key={i} size="xs">{f}</Text>)}
            </Alert>
          )}

          <Group justify="space-between" wrap="nowrap">
            <div>{submitting ? <Text size="xs" c="dimmed">Sent {sent} of {items.length}…</Text> : costLine}</div>
            <Button size="xs" loading={submitting} disabled={disabled} onClick={() => setConfirm(true)}>Submit Queue</Button>
          </Group>
        </Stack>
      </div>

      <Modal opened={confirm} onClose={() => setConfirm(false)} title="Submit Queue" size="sm">
        <Stack gap="md">
          <Text size="sm">{confirmMsg}</Text>
          {costLine}
          <Group justify="flex-end">
            <Button variant="subtle" color="gray" onClick={() => setConfirm(false)}>Cancel</Button>
            <Button disabled={disabled} onClick={() => { setConfirm(false); onSubmit(); }}>Submit</Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}
