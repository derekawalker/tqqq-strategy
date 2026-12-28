import { createClient } from "@supabase/supabase-js";

function supabase() {
  return createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
}

/**
 * The saved value, or null if nothing has been saved under `key`. Throws if the read fails:
 * callers save values derived from this one, so "couldn't read it" must never look like "empty".
 */
export async function readSetting<T>(key: string): Promise<T | null> {
  const { data, error } = await supabase()
    .from("settings")
    .select("value")
    .eq("key", key)
    .maybeSingle();
  if (error) throw new Error(`Reading setting ${key} failed: ${error.message}`);
  return (data?.value as T | undefined) ?? null;
}

export async function writeSetting<T>(key: string, value: T): Promise<void> {
  const { error } = await supabase().from("settings").upsert({ key, value });
  if (error) throw new Error(`Saving setting ${key} failed: ${error.message}`);
}

const BACKUP_KEYS = ["accounts", "activeAccountNumber", "balanceHistory"];
const BACKUP_RETENTION_DAYS = 30;

/** Returns all available backup dates, newest first, with a snapshot of how much data each has. */
export async function listBackups(): Promise<
  { date: string; balanceHistoryCount: number; keys: string[] }[]
> {
  const sb = supabase();
  const { data, error } = await sb
    .from("settings_backups")
    .select("date, value")
    .order("date", { ascending: false });
  if (error) throw new Error(`Listing backups failed: ${error.message}`);
  return data.map((row) => ({
    date: row.date as string,
    keys: Object.keys(row.value as Record<string, unknown>),
    balanceHistoryCount: Array.isArray((row.value as Record<string, unknown>).balanceHistory)
      ? ((row.value as Record<string, unknown>).balanceHistory as unknown[]).length
      : 0,
  }));
}

/**
 * Restore specific keys from a backup date back into the live settings table.
 * Defaults to restoring only balanceHistory to avoid overwriting account config.
 */
export async function restoreBackup(
  date: string,
  keys: string[] = ["balanceHistory"],
): Promise<void> {
  const sb = supabase();
  const { data, error } = await sb
    .from("settings_backups")
    .select("value")
    .eq("date", date)
    .single();
  if (error || !data) throw new Error(`No backup found for ${date}`);

  const backup = data.value as Record<string, unknown>;
  for (const key of keys) {
    if (!(key in backup)) continue;
    // Keep what's being replaced, so a mistaken restore can be undone
    await writeSetting(`${key}:beforeRestore`, await readSetting(key));
    await writeSetting(key, backup[key]);
  }
}

/**
 * Snapshots the keys that hold user configuration into `settings_backups`, keyed by date so
 * repeated calls on the same day overwrite rather than pile up. Older snapshots beyond the
 * retention window are pruned. Lets accidental overwrites of `settings` be recovered manually.
 */
export async function backupSettings(): Promise<void> {
  const sb = supabase();
  const { data, error } = await sb.from("settings").select("key, value").in("key", BACKUP_KEYS);
  if (error) throw new Error(`Reading settings to back up failed: ${error.message}`);

  const value = Object.fromEntries(data.map((row) => [row.key, row.value]));
  const date = new Date().toLocaleDateString("en-CA");
  const { error: saveError } = await sb.from("settings_backups").upsert({ date, value });
  if (saveError) throw new Error(`Saving backup failed: ${saveError.message}`);

  const cutoff = new Date(Date.now() - BACKUP_RETENTION_DAYS * 24 * 60 * 60 * 1000).toLocaleDateString("en-CA");
  await sb.from("settings_backups").delete().lt("date", cutoff);
}
