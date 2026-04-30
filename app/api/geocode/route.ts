import { NextRequest, NextResponse } from "next/server";

const NOMINATIM_SEARCH =
  "https://nominatim.openstreetmap.org/search";
const MIN_INTERVAL_MS = 1100;
const MAX_Q_LENGTH = 400;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const responseCache = new Map<
  string,
  { storedAt: number; payload: unknown; status: number }
>();

let lastUpstreamAt = 0;
let chain: Promise<void> = Promise.resolve();

function nominatimUserAgent(): string {
  const fromEnv = process.env.NOMINATIM_USER_AGENT?.trim();
  if (fromEnv) return fromEnv;
  return "culture-map/0.1.0 (set NOMINATIM_USER_AGENT to your public site URL and contact email per Nominatim usage policy)";
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const result = chain.then(() => task());
  chain = result.then(() => undefined).catch(() => undefined);
  return result;
}

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (!q || q.length > MAX_Q_LENGTH) {
    return NextResponse.json({ error: "invalid or missing q" }, { status: 400 });
  }

  const cacheKey = q.toLowerCase().replace(/\s+/g, " ");
  const hit = responseCache.get(cacheKey);
  if (hit && Date.now() - hit.storedAt < CACHE_TTL_MS) {
    return NextResponse.json(hit.payload, { status: hit.status });
  }

  return enqueue(async () => {
    const stale = responseCache.get(cacheKey);
    if (stale && Date.now() - stale.storedAt < CACHE_TTL_MS) {
      return NextResponse.json(stale.payload, { status: stale.status });
    }

    const elapsed = Date.now() - lastUpstreamAt;
    if (elapsed < MIN_INTERVAL_MS) {
      await sleep(MIN_INTERVAL_MS - elapsed);
    }
    lastUpstreamAt = Date.now();

    const url = `${NOMINATIM_SEARCH}?format=json&limit=1&q=${encodeURIComponent(q)}`;
    const upstream = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": nominatimUserAgent(),
      },
      cache: "no-store",
    });

    const status = upstream.status;
    let payload: unknown;
    try {
      payload = await upstream.json();
    } catch {
      payload = [];
    }

    if (status >= 200 && status < 300) {
      responseCache.set(cacheKey, {
        storedAt: Date.now(),
        payload,
        status: 200,
      });
    }

    return NextResponse.json(payload, { status });
  });
}
