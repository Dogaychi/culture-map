export type EntryType = "artist" | "space" | "artifact";
export type EntryStatus = "pending" | "approved" | "rejected";

export type Entry = {
  id: number;
  title: string;
  description?: string | null;
  type?: EntryType | string | null;
  country?: string | null;
  city?: string | null;
  zipcode?: string | null;
  address?: string | null;
  community?: string | null;
  link?: string | null;
  photo_url?: string | null;
  lat?: number | null;
  lon?: number | null;
  status?: EntryStatus | string | null;
  created_at?: string;
  updated_at?: string;
};

export type EntryWithCoords = Entry & { lat: number; lon: number };
export type GeocodeCoords = { lat: number; lon: number };

export type GeocodeStats = {
  attempts: number;
  memoryCacheHits: number;
  emptyResults: number;
  throttledRetries: number;
};

export function hasValidCoords(entry: Entry): entry is EntryWithCoords {
  return Number.isFinite(entry.lat) && Number.isFinite(entry.lon);
}

export function normalizeEntry(entry: Entry): Entry {
  return {
    ...entry,
    description: entry.description || "",
    country: entry.country || "",
    zipcode: entry.zipcode || "",
  };
}
