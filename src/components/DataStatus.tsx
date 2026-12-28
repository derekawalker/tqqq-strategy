"use client";

import { Alert, Loader, Paper, Text } from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";
import { usePathname } from "next/navigation";
import { useApp } from "@/lib/context/AppContext";
import type { Broker } from "@/lib/accounts";

const NAMES: Record<Broker, string> = { schwab: "Schwab", tastytrade: "tastytrade" };

function when(at: number): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString()
    ? time
    : `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${time}`;
}

/** Says when the account data on screen isn't live: still updating, or the update failed. */
export function DataStatus() {
  const { accounts, activeAccount, brokers, optionPricesPending } = useApp();
  const everyAccount = usePathname() === "/accounts";
  const shown = everyAccount ? accounts : activeAccount ? [activeAccount] : [];
  const names = [...new Set(shown.map((a) => a.broker ?? "schwab"))];

  const failed = names.filter((b) => brokers[b].status === "failed");
  const updating = names.filter((b) => brokers[b].status === "loading" && brokers[b].at !== null);
  const pill =
    updating.length > 0
      ? `Updating… showing ${when(Math.min(...updating.map((b) => brokers[b].at!)))}`
      : optionPricesPending && names.includes("tastytrade")
        ? "Updating option prices…"
        : null;

  return (
    <>
      {failed.map((b) => (
        <Alert key={b} color="orange" variant="light" icon={<IconAlertTriangle size={16} />} mb="md" title={`Couldn't load ${NAMES[b]}`}>
          {brokers[b].at !== null
            ? `Showing data from ${when(brokers[b].at)}. Orders are off until it loads. `
            : "Your account data is missing from this page. "}
          Refresh to try again.
        </Alert>
      ))}
      {/* Floats over the page: taking up space would shift the order buttons as it disappears. */}
      {pill && (
        <Paper
          role="status"
          shadow="md"
          radius="xl"
          px="sm"
          py={4}
          style={{
            position: "fixed",
            top: "calc(var(--app-shell-header-height, 56px) + 8px)",
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 90,
            pointerEvents: "none",
            display: "flex",
            alignItems: "center",
            gap: 8,
            whiteSpace: "nowrap",
            background: "var(--mantine-color-dark-5)",
          }}
        >
          <Loader size={12} color="gray" />
          <Text size="xs">{pill}</Text>
        </Paper>
      )}
    </>
  );
}
