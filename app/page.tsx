"use client";
import "leaflet/dist/leaflet.css";
import dynamic from "next/dynamic";
import Link from "next/link";
import { type ButtonHTMLAttributes, useEffect, useMemo, useRef, useState } from "react";
import CookieConsentModal from "./components/CookieConsentModal";
import Footer from "./components/Footer";
import styles from "./home.module.css";
import { geocodeEntry } from "./lib/geocoding";
import { hasValidCoords, normalizeEntry, type Entry, type EntryWithCoords, type GeocodeStats } from "./lib/entries";
import { supabase } from "./lib/supabase";

const MapWithClient = dynamic(() => import("./lib/MapClient"), { ssr: false });
const ATTEMPT_TTL_MS = 30 * 60 * 1000;

export default function Home() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [entriesLoading, setEntriesLoading] = useState(false);
  const [entriesError, setEntriesError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [search, setSearch] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState({
    type: "artist",
    title: "",
    description: "",
    country: "",
    city: "",
    zipcode: "",
    address: "",
    community: "",
    link: "",
    photo: null as File | null,
    consent_store: false,
    consent_share: false,
  });
  const isMountedRef = useRef(true);
  const geocodeRunActiveRef = useRef(false);
  const geocodeAttemptedAtRef = useRef<Map<number, number>>(new Map());

  useEffect(() => {
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  async function load() {
    setEntriesLoading(true);
    setEntriesError("");
    try {
      const { data, error } = await supabase
        .from("entries")
        .select("*")
        .eq("status", "approved")
        .order("id", { ascending: false });

      if (error) throw error;
      setEntries((data || []) as Entry[]);
    } catch (error: unknown) {
      setEntries([]);
      setEntriesError(error instanceof Error ? error.message : "Could not load entries");
    } finally {
      setEntriesLoading(false);
    }
  }
  useEffect(() => { load(); }, []);

  const geocodeQueue = useMemo(() => {
    const now = Date.now();
    return entries.filter((entry) => {
      if (hasValidCoords(entry)) return false;
      const attemptedAt = geocodeAttemptedAtRef.current.get(entry.id) ?? 0;
      return now - attemptedAt > ATTEMPT_TTL_MS;
    });
  }, [entries]);
  const geocodeQueueKey = useMemo(() => geocodeQueue.map((entry) => entry.id).join(","), [geocodeQueue]);

  useEffect(() => {
    let cancelled = false;
    if (!geocodeQueue.length || geocodeRunActiveRef.current) return;

    const stats: GeocodeStats = {
      attempts: 0,
      memoryCacheHits: 0,
      emptyResults: 0,
      throttledRetries: 0,
    };

    const enrichMissingCoordinates = async () => {
      geocodeRunActiveRef.current = true;
      setIsGeocoding(true);
      const resolvedById = new Map<number, { lat: number; lon: number }>();
      try {
        for (const entry of geocodeQueue) {
          if (cancelled) break;
          geocodeAttemptedAtRef.current.set(entry.id, Date.now());

          const coords = await geocodeEntry(entry, { stats });
          if (!coords) continue;
          const { error } = await supabase.from("entries").update(coords).eq("id", entry.id);
          if (error) {
            geocodeAttemptedAtRef.current.delete(entry.id);
            console.error(`[geocoding] failed to persist coords for entry ${entry.id}`, error);
            continue;
          }
          resolvedById.set(entry.id, coords);
        }
      } finally {
        if (resolvedById.size > 0 && isMountedRef.current) {
          setEntries((prev) =>
            prev.map((candidate) => {
              const coords = resolvedById.get(candidate.id);
              return coords ? { ...candidate, ...coords } : candidate;
            })
          );
        }
        geocodeRunActiveRef.current = false;
        if (isMountedRef.current) {
          setIsGeocoding(false);
          if (stats.attempts > 0) {
            console.info("[geocoding] stats", stats);
          }
        }
      }
    };

    enrichMissingCoordinates();

    return () => {
      cancelled = true;
    };
  }, [geocodeQueue, geocodeQueueKey]);

  const filtered = useMemo(() => {
    const s = (search || "").toLowerCase().trim();
    if (!s) return entries;
    return entries.filter(e => {
      const hay = [e.title, e.description, e.type, e.community, e.city, e.country, e.zipcode]
        .filter(Boolean).join(" ").toLowerCase();
      return hay.includes(s);
    });
  }, [entries, search]);

  const mapEntries = useMemo(() => (entries || []).map((entry) => normalizeEntry(entry)), [entries]);
  const visibleMarkersCount = useMemo(
    () => filtered.filter((entry): entry is EntryWithCoords => hasValidCoords(entry)).length,
    [filtered]
  );
  const pinsState = useMemo(() => {
    if (entriesLoading) return "initialFetch";
    if (entriesError) return "error";
    if (visibleMarkersCount === 0) {
      if (isGeocoding && filtered.length > 0) return "geocoding";
      return "empty";
    }
    return "ready";
  }, [entriesLoading, entriesError, visibleMarkersCount, isGeocoding, filtered.length]);

  async function handleSubmit() {
    const requiresAddress = form.type === "space";
    if (
      !form.title ||
      !form.description ||
      !form.country ||
      !form.city ||
      !form.zipcode ||
      (requiresAddress && !form.address.trim())
    ) {
      alert("Please fill in all required fields"); return;
    }
    if (!form.photo) { alert("Please upload a photo"); return; }

    setSubmitting(true);
    let photoUrl = "";
    try {
      const path = `${Date.now()}_${form.photo.name}`;
      const { error: upErr } = await supabase.storage.from("profile-photos").upload(path, form.photo);
      if (upErr) throw upErr;
      const { data } = supabase.storage.from("profile-photos").getPublicUrl(path);
      photoUrl = data.publicUrl;
    } catch (e) {
      console.error(e); alert("Image upload failed"); setSubmitting(false); return;
    }

    const row = {
      type: form.type,
      title: form.title,
      description: form.description,
      country: form.country,
      city: form.city,
      zipcode: form.zipcode,
      address: form.address || null,
      community: form.community || null,
      link: form.link || null,
      photo_url: photoUrl,
      lat: null, lon: null,
      consent_store: !!form.consent_store,
      consent_share: !!form.consent_share,
      status: "pending"
    };

    const { error } = await supabase.from("entries").insert([row]);
    setSubmitting(false);
    if (error) { alert(error.message); }
    else {
      setForm({
        type: "artist", title: "", description: "", country: "", city: "",
        zipcode: "", address: "", community: "", link: "", photo: null,
        consent_store: false, consent_share: false,
      });
      await load();
      alert("Submitted!");
    }
  }

  const Pill = ({
    className = "",
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & { className?: string }) => (
    <button {...props} className={`${styles.pill} ${className}`.trim()} />
  );

  const Card = ({ e }: { e: Entry }) => (
    <div className={styles.card}>
      <div className={styles.cardImage}>
        {e.photo_url ? (
          <img src={e.photo_url} alt={e.title}/>
        ) : null}
      </div>
      <div className={styles.cardBody}>
        <div className={styles.cardTitle}>{e.title}</div>
        <div className={styles.cardMeta}>
          {(e.type || "artist")} • {(e.community || "").toUpperCase()}
        </div>
        <div className={styles.cardLocation}>
          {(e.city ? e.city + ", " : "")}{e.country} {e.zipcode}
        </div>
      </div>
      <Link href={`/entry/${e.id}`} className={styles.cardLink}>
        OPEN ↗
      </Link>
    </div>
  );

  return (
    <div className={styles.layoutShell}>
      <CookieConsentModal/>
      {/* TOP NAV */}
      <div className={styles.topNav}>
        <Link href="/" className={styles.logoLink}>
          Culture Explorer
        </Link>

        <a href="https://linktr.ee/countercult" target="_blank" rel="noreferrer" className={styles.ctaLink}>
          Countercult Creatives ↗
        </a>
      </div>

      {/* Marquee */}
      <div className={styles.marquee}>
        <div className={styles.marqueeInner}>
          THIS MAP COLLECTS ARTISTS, CULTURAL SPACES, AND ARTIFACTS • ADD ENTRIES USING THE SUBMIT FORM • KEYWORDS HELP DISCOVERY •
        </div>
      </div>

      {/* Main */}
      <div className={styles.layoutMain}>
        {/* LEFT (white, scrollable) */}
        <div className={`${styles.col} ${styles.colLeft}`}>
          {/* SEARCH */}
          <div className={styles.searchSection}>
            <div className={styles.sectionTitle}>Search</div>

            <div className={styles.pillGroup}>
              <Pill onClick={() => setSearch("artist")}>Artist</Pill>
              <Pill onClick={() => setSearch("space")}>Space</Pill>
              <Pill onClick={() => setSearch("artifact")}>Artifact</Pill>
            </div>

            <input
              placeholder="Search by keyword"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              className={styles.searchInput}
            />
          </div>

          <div className={styles.divider} />

          {/* SUBMIT */}
          <div className={styles.submitSection}>
            <div className={styles.sectionTitle}>Submit</div>

            <button onClick={()=>setFormOpen(v=>!v)} className={styles.toggleFormBtn}>
              {formOpen ? "Close Form" : "Open Form"}
            </button>

            {formOpen && (
              <div className={styles.formContainer}>
                <select
                  value={form.type}
                  onChange={(e)=>setForm({...form,type:e.target.value})}
                  className={styles.select}
                >
                  <option value="artist">Artist</option>
                  <option value="space">Cultural Space</option>
                  <option value="artifact">Artifact</option>
                </select>

                <input className={styles.input} placeholder="Title *" value={form.title}
                  onChange={(e)=>setForm({...form,title:e.target.value})}/>

                <textarea className={styles.textarea} placeholder="Description *" value={form.description}
                  onChange={(e)=>setForm({...form,description:e.target.value})}/>

                <input className={styles.input} placeholder="Country *" value={form.country}
                  onChange={(e)=>setForm({...form,country:e.target.value})}/>

                <input className={styles.input} placeholder="City / Town *" value={form.city}
                  onChange={(e)=>setForm({...form,city:e.target.value})}/>

                <input className={styles.input} placeholder="ZIP Code *" value={form.zipcode}
                  onChange={(e)=>setForm({...form,zipcode:e.target.value})}/>

                <input
                  className={styles.input}
                  placeholder="Street Address (required for Cultural Spaces)"
                  value={form.address}
                  onChange={(e)=>setForm({...form,address:e.target.value})}
                  required={form.type === "space"}
                />

                <input className={styles.input} placeholder="Community / Subculture (optional)" value={form.community}
                  onChange={(e)=>setForm({...form,community:e.target.value})}/>

                <input className={styles.fileInput} type="file" accept="image/*"
                  onChange={(e)=>setForm({...form,photo:e.target.files?.[0]||null})}/>

                <input className={styles.input} placeholder="Optional link" value={form.link}
                  onChange={(e)=>setForm({...form,link:e.target.value})}/>

                <label className={styles.checkboxLabel}>
                  <input type="checkbox" checked={form.consent_store}
                         onChange={(e)=>setForm({...form,consent_store:e.target.checked})}/>
                  Allow us to store and process this data according to our <a href="https://countercultcreatives.com/privacy-policy/" style={{ color: "#000", textDecoration: "underline" }}>Privacy Policy</a>
                </label>
                <label className={styles.checkboxLabel}>
                  <input type="checkbox" checked={form.consent_share}
                         onChange={(e)=>setForm({...form,consent_share:e.target.checked})}/>
                  Allow us to share according to our <a href="https://countercultcreatives.com/privacy-policy/" style={{ color: "#000", textDecoration: "underline" }}>Privacy Policy</a>
                </label>

                <button onClick={handleSubmit} disabled={submitting} className={styles.submitButton}>
                  {submitting ? "Submitting..." : "Submit"}
                </button>
              </div>
            )}
          </div>

          <div className={styles.divider} />

          {/* DATABASE */}
          <div className={styles.databaseTitle}>Database</div>

          <div className={styles.cardGrid}>
            {filtered.map((e) => <Card key={e.id} e={e} />)}
            {filtered.length === 0 && (
              <div className={styles.emptyState}>
                No results yet — try a different keyword or add a submission.
              </div>
            )}
          </div>
          {entriesError && <div className={styles.emptyState}>Failed loading entries: {entriesError}</div>}
        </div>

        {/* MAP */}
        <div className={`${styles.col} ${styles.colRight}`}>
          <div className={styles.mapWrapperSingle}>
            <MapWithClient entries={mapEntries} filter={""} search={search} pinsState={pinsState}/>
          </div>
        </div>
      </div>

      {/* Footer (site-wide legal & links) */}
      <Footer />
    </div>
  );
}
