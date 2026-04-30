import { fetchJson } from "./http";
import type { Entry, GeocodeCoords, GeocodeStats } from "./entries";

type NominatimResult = { lat: string; lon: string };
const MIN_REQUEST_INTERVAL_MS = 1100;
const MAX_RETRIES = 2;
const memoryCache = new Map<string, GeocodeCoords | null>();

let lastRequestAt = 0;

function normalizePart(value: string | null | undefined): string {
  return (value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[^\p{L}\p{N}\s\-]/gu, "");
}

function buildQueryFromParts(parts: Array<string | null | undefined>): string {
  return parts
    .map((part) => (part || "").trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildFallbackQueries(entry: Entry): string[] {
  const address = normalizePart(entry.address);
  const city = normalizePart(entry.city);
  const zipcode = normalizePart(entry.zipcode);
  const country = normalizePart(entry.country);

  const variants = [
    buildQueryFromParts([address, city, zipcode, country]),
    buildQueryFromParts([city, zipcode, country]),
    buildQueryFromParts([city, country]),
  ].filter(Boolean);

  return Array.from(new Set(variants));
}

function toCacheKey(query: string): string {
  return query.toLowerCase().trim().replace(/\s+/g, " ");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForRateLimit(stats: GeocodeStats): Promise<void> {
  const elapsed = Date.now() - lastRequestAt;
  if (elapsed >= MIN_REQUEST_INTERVAL_MS) return;

  stats.throttledRetries += 1;
  await sleep(MIN_REQUEST_INTERVAL_MS - elapsed);
}

async function requestNominatim(query: string, stats: GeocodeStats): Promise<GeocodeCoords | null> {
  let attempt = 0;
  while (attempt <= MAX_RETRIES) {
    await waitForRateLimit(stats);
    lastRequestAt = Date.now();

    try {
      const data = await fetchJson<NominatimResult[]>(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`,
        {
          headers: { Accept: "application/json" },
          timeoutMs: 7000,
        }
      );

      if (!data.length) return null;

      const lat = parseFloat(data[0].lat);
      const lon = parseFloat(data[0].lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

      return { lat, lon };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "";
      const retryable = message.includes("429") || message.includes("5") || message.includes("abort");
      if (!retryable || attempt === MAX_RETRIES) return null;
      stats.throttledRetries += 1;
      await sleep(700 * 2 ** attempt);
      attempt += 1;
    }
  }
  return null;
}

export async function geocodeEntry(
  entry: Entry,
  options: {
    stats?: GeocodeStats;
  } = {}
): Promise<GeocodeCoords | null> {
  const queries = buildFallbackQueries(entry);
  if (!queries.length) return null;
  const stats = options.stats;
  const attemptedKeys: string[] = [];

  for (const query of queries) {
    const key = toCacheKey(query);
    attemptedKeys.push(key);
    if (memoryCache.has(key)) {
      if (stats) stats.memoryCacheHits += 1;
      const cached = memoryCache.get(key) ?? null;
      if (cached) {
        return cached;
      }
      // Keep trying broader fallbacks when this layer is known-empty.
      continue;
    }

    if (stats) stats.attempts += 1;
    const result = await requestNominatim(query, stats ?? {
      attempts: 0,
      memoryCacheHits: 0,
      emptyResults: 0,
      throttledRetries: 0,
    });
    if (result) {
      // Promote successful fallback coordinates to all attempted layers.
      for (const attemptedKey of attemptedKeys) {
        memoryCache.set(attemptedKey, result);
      }
      return result;
    }
    memoryCache.set(key, null);
  }

  if (stats) stats.emptyResults += 1;
  return null;
}
