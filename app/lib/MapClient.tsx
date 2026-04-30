"use client";

import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useMemo } from "react";
import { MapContainer, Marker, Popup, TileLayer } from "react-leaflet";
import styles from "./MapClient.module.css";
import type { Entry, EntryWithCoords } from "./entries";
import { hasValidCoords } from "./entries";

/** neon yellow-green pin */
const PIN_HEX = "#E8FF3A";

const neonIcon = new L.DivIcon({
  className: "",
  html: `<div style="background:${PIN_HEX};width:16px;height:16px;border-radius:50%;
          border:2px solid #000;box-shadow:0 0 10px ${PIN_HEX},0 0 4px ${PIN_HEX} inset;"></div>`,
  iconSize: [16, 16],
  iconAnchor: [8, 8],
});

type MapPinsState = "initialFetch" | "geocoding" | "ready" | "empty" | "error";

export default function MapWithClient({
  entries = [],
  filter = "",
  search = "",
  pinsState = "ready",
}: {
  entries: Entry[];
  filter: string;
  search: string;
  pinsState?: MapPinsState;
}) {
  // lightweight filter for display (no network side effects)
  const filtered = useMemo(() => {
    const s = (search || "").toLowerCase().trim();
    return (entries || []).filter((e) => {
      if (filter && e.type !== filter) return false;
      if (!s) return true;
      const hay = [e.title, e.description, e.community, e.city, e.country, e.zipcode, e.type]
        .filter(Boolean).join(" ").toLowerCase();
      return hay.includes(s);
    });
  }, [entries, filter, search]);

  const markers: EntryWithCoords[] = filtered.filter(hasValidCoords);

  return (
    <div className={styles.mapContainer}>
      {(pinsState === "initialFetch" || pinsState === "geocoding") && (
        <div className={styles.loadingOverlay}>
          <div className={styles.loadingCard}>
            <div className={styles.spinner} />
            <div>{pinsState === "initialFetch" ? "Loading entries..." : "Enriching pin locations..."}</div>
          </div>
        </div>
      )}
      {pinsState === "empty" && (
        <div className={styles.stateOverlay}>
          <div className={styles.stateCard}>No pins found for the current filters.</div>
        </div>
      )}
      {pinsState === "error" && (
        <div className={styles.stateOverlay}>
          <div className={styles.stateCard}>Could not load pins right now.</div>
        </div>
      )}

      <MapContainer
        center={[20, 0]}
        zoom={2}
        className={styles.leafletRoot}
        scrollWheelZoom={true}
        dragging={true}
        doubleClickZoom={true}
        boxZoom={true}
        keyboard={true}
        touchZoom={true}
        worldCopyJump={false}
        zoomAnimation={true}
        markerZoomAnimation={true}
        fadeAnimation={true}
      >
        <TileLayer
          url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
          attribution="&copy; OpenStreetMap &copy; CARTO"
        />

        {markers.map((e) => (
          <Marker key={e.id} position={[e.lat, e.lon]} icon={neonIcon}>
            <Popup>
              <div className={styles.popup}>
                <strong className={styles.popupTitle}>{e.title}</strong>
                <div className={styles.popupDescription}>
                  {(() => {
                    const text = e.description || "";
                    return text.length > 100 ? `${text.slice(0, 100)}…` : text;
                  })()}
                </div>
                {e.community && (
                  <div className={styles.popupCommunity}>{e.community}</div>
                )}
                <div className={styles.popupLocation}>
                  {(e.city ? e.city + ", " : "")}{e.country} {e.zipcode}
                </div>

                {e.photo_url && (
                  <img
                    src={e.photo_url}
                    alt={e.title}
                    className={styles.popupImage}
                  />
                )}

                <div className={styles.popupActions}>
                  <a
                    href={`/entry/${e.id}`}
                    className={styles.popupButton}
                  >
                    MORE →
                  </a>
                  {e.link && (
                    <a
                      href={e.link}
                      target="_blank"
                      rel="noreferrer"
                      className={styles.popupButton}
                    >
                      LINK ↗
                    </a>
                  )}
                </div>
              </div>
            </Popup>
          </Marker>
        ))}
      </MapContainer>
    </div>
  );
}
