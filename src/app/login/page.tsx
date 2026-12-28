"use client";

import { useEffect, useState } from "react";
import { Center, Stack, Paper, Text, PasswordInput, Button } from "@mantine/core";
import { Outfit } from "next/font/google";
import { safeNextPath } from "@/lib/nextPath";
import { clearBrokerCache } from "@/lib/brokerCache";
import { CARD_RADIUS } from "@/lib/cardStyles";

const outfit = Outfit({ subsets: ["latin"] });

export default function LoginPage() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // Landing here means the session ended, so account data shouldn't stay on the device.
  useEffect(clearBrokerCache, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (res.ok) {
        // A full load, not a client navigation: the app's data loads were refused before login.
        window.location.assign(safeNextPath(new URLSearchParams(window.location.search).get("next")));
      } else {
        const { error } = await res.json().catch(() => ({ error: null }));
        setError(res.status === 401 ? "Incorrect password." : (error ?? "Something went wrong."));
      }
    } catch {
      setError("Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Center style={{ minHeight: "100vh", background: "var(--mantine-color-dark-9)" }}>
      <Paper p="xl" radius={CARD_RADIUS} style={{ width: "100%", maxWidth: 360, background: "var(--mantine-color-dark-7)" }}>
        <form onSubmit={handleSubmit}>
          <Stack gap="md">
            <Text className={outfit.className} fw={700} size="xl" ta="center">TQQQ Strategy</Text>
            <PasswordInput
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.currentTarget.value)}
              error={error}
              autoComplete="current-password"
              autoFocus
            />
            <Button type="submit" loading={loading} fullWidth>
              Unlock
            </Button>
          </Stack>
        </form>
      </Paper>
    </Center>
  );
}
