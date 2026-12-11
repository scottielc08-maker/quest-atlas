import L, { type LatLngBoundsExpression } from "leaflet";
import { useEffect, useMemo, useRef } from "react";
import { CircleMarker, MapContainer, Marker, TileLayer, useMap, useMapEvents } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { markerHtml } from "@/components/categoryIcons";
import type { Category, Mission } from "@/lib/types";

export type LatLng = [number, number];

interface MissionMapProps {
  missions: Mission[];
  categories: Category[];
  selectedId: string | null;
  userPosition: LatLng | null;
  /** Bumped by the parent to fly the map to a point (mission pin or "recenter me"). */
  focus: { point: LatLng; key: number } | null;
  onSelect: (id: string) => void;
  onMapClick: (latitude: number, longitude: number) => void;
}

const FALLBACK_CENTER: LatLng = [43.6532, -79.3832];

function Controller({ focus, userPosition, missions }: { focus: MissionMapProps["focus"]; userPosition: LatLng | null; missions: Mission[] }) {
  const map = useMap();
  const framed = useRef(false);
  useEffect(() => { if (focus) map.flyTo(focus.point, Math.max(map.getZoom(), 15), { duration: 0.7 }); }, [map, focus]);
  // Frame once on load: the user's spot if known, otherwise every pinned mission.
  useEffect(() => {
    if (framed.current) return;
    if (userPosition) { map.setView(userPosition, 14); framed.current = true; return; }
    const pins = missions.filter((m) => m.latitude !== null && m.longitude !== null).map((m) => [m.latitude, m.longitude] as LatLng);
    if (pins.length) { map.fitBounds(pins as LatLngBoundsExpression, { padding: [60, 60], maxZoom: 14 }); framed.current = true; }
  }, [map, userPosition, missions]);
  // The map container resizes with the drawer and the phone keyboard; keep tiles filling it.
  useEffect(() => { const observer = new ResizeObserver(() => map.invalidateSize()); observer.observe(map.getContainer()); return () => observer.disconnect(); }, [map]);
  return null;
}

function ClickCapture({ onMapClick }: { onMapClick: MissionMapProps["onMapClick"] }) {
  useMapEvents({ click: (event) => onMapClick(event.latlng.lat, event.latlng.lng) });
  return null;
}

export default function MissionMap({ missions, categories, selectedId, userPosition, focus, onSelect, onMapClick }: MissionMapProps) {
  const categoryById = useMemo(() => new globalThis.Map(categories.map((category) => [category.id, category])), [categories]);
  const pinned = missions.filter((mission) => mission.latitude !== null && mission.longitude !== null);
  return (
    <div data-testid="map-container-real" className="vq-map h-full w-full">
      <MapContainer center={userPosition ?? FALLBACK_CENTER} zoom={13} zoomControl={false} className="h-full w-full">
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <Controller focus={focus} userPosition={userPosition} missions={missions} />
        <ClickCapture onMapClick={onMapClick} />
        {userPosition && <CircleMarker center={userPosition} radius={9} pathOptions={{ color: "#ffffff", weight: 3, fillColor: "#1d9bf0", fillOpacity: 1 }} />}
        {pinned.map((mission) => (
          <Marker
            key={`${mission.id}-${mission.id === selectedId}-${mission.category_id}`}
            position={[mission.latitude as number, mission.longitude as number]}
            icon={L.divIcon({ className: "vq-blip-wrap", html: markerHtml(categoryById.get(mission.category_id ?? ""), mission.id === selectedId), iconSize: [44, 44], iconAnchor: [22, 22] })}
            eventHandlers={{ click: (event) => { L.DomEvent.stopPropagation(event); onSelect(mission.id); } }}
            title={mission.title}
          />
        ))}
      </MapContainer>
    </div>
  );
}
