import { hasTastytradeCredentials } from "@/lib/tastytrade/config";
import { getOptionMarks } from "@/lib/tastytrade/quotes";

const MAX_SYMBOLS = 100;

/**
 * Live prices for option symbols (?symbols=a,b), as { symbol: price per share }. Separate from the
 * data route because the price feed can take several seconds, and orders shouldn't wait on it.
 * Symbols with no live quote are left out.
 */
export async function GET(req: Request) {
  if (!hasTastytradeCredentials()) return Response.json({});
  const symbols = (new URL(req.url).searchParams.get("symbols") ?? "").split(",").filter(Boolean);
  return Response.json(Object.fromEntries(await getOptionMarks(symbols.slice(0, MAX_SYMBOLS))));
}
