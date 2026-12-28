/**
 * Listed put strikes for a symbol, at the expiry nearest a target DTE —
 * lets the Options page snap its modeled $0.50-grid strikes to real
 * tradable contracts (TQQQ lists $1 strikes in some price bands).
 */

import { getListedPutStrikes } from "@/lib/schwab/chains";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const symbol = searchParams.get("symbol") ?? "TQQQ";
  const targetDte = Number(searchParams.get("targetDte") ?? "7");

  if (process.env.DEMO_MODE === "true") {
    return Response.json({ strikes: [], expiry: null });
  }

  try {
    return Response.json(await getListedPutStrikes(symbol, targetDte));
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to fetch option chain";
    return Response.json({ error: message }, { status: 500 });
  }
}
