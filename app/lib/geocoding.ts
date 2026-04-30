import { fetchJson } from "./http";
import type { Entry } from "./entries";

type NominatimResult = { lat: string; lon: string };

function buildGeocodeQuery(entry: Entry): string {
  const parts = [entry.address, entry.city, entry.zipcode, entry.country]
    .map((part) => (part || "").trim())
    .filter(Boolean);

  return parts.join(" ").replace(/\s+/g, " ").trim();
}

export async function geocodeEntry(entry: Entry): Promise<{ lat: number; lon: number } | null> {
  const query = buildGeocodeQuery(entry);
  if (!query) return null;

  try {
    const data = await fetchJson<NominatimResult[]>(
      `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`,
      {
        headers: { Accept: "application/json" },
        timeoutMs: 6000,
      }
    );

    if (!data.length) return null;

    const lat = parseFloat(data[0].lat);
    const lon = parseFloat(data[0].lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

    return { lat, lon };
  } catch {
    return null;
  }
}
