import { getLiveQuote } from "@/lib/liveQuote";
import { getCached, setCached } from "@/lib/ttlCache";

interface QuotePayload {
  price: number;
  changePercent: number;
  marketState: string | undefined;
}

// Short enough that the header still reads live, long enough to collapse the
// burst when several pages ask for it on mount.
const QUOTE_TTL_MS = 10_000;
const CACHE_KEY = "quote:TQQQ";

export async function GET() {
  const cached = getCached<QuotePayload>(CACHE_KEY, QUOTE_TTL_MS);
  if (cached) return Response.json(cached);

  try {
    const { price, previousClose, marketState } = await getLiveQuote("TQQQ");
    const changePercent = ((price - previousClose) / previousClose) * 100;

    const payload: QuotePayload = { price, changePercent, marketState };
    setCached(CACHE_KEY, payload);
    return Response.json(payload);
  } catch (err) {
    console.error("Yahoo Finance error:", err);
    return Response.json({ error: "Failed to fetch quote" }, { status: 502 });
  }
}
