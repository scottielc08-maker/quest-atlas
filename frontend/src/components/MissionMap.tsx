import L, { type LatLngExpression } from "leaflet";
import { useEffect, useMemo, useState } from "react";
import { CircleMarker, MapContainer, Marker, Popup, TileLayer, useMap, useMapEvents } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import type { Category, Mission } from "@/lib/types";

interface MissionMapProps {
  missions: Mission[];
  categories: Category[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onMapPointSelect: (latitude: number, longitude: number) => void;
}

const fallbackCenter: LatLngExpression = [43.6532, -79.3832];
const symbols: Record<Category["icon"], string> = { heart: "♥", star: "★", house: "⌂", food: "♨", flame: "♨", zap: "ϟ", shield: "⬟", car: "▰", book: "▣", compass: "✥", trophy: "♛", crosshair: "⊕" };

function MapViewport({ position }: { position: [number, number] | null }) {
  const map = useMap();
  useEffect(() => { if (position) map.flyTo(position, 14, { duration: 0.8 }); }, [map, position]);
  return null;
}

function ClickCapture({ onSelect }: { onSelect: (latitude: number, longitude: number) => void }) {
  useMapEvents({ click: (event) => onSelect(event.latlng.lat, event.latlng.lng) });
  return null;
}

function markerIcon(category: Category | undefined) {
  const color = category?.color ?? "#ff2a85";
  const custom = category?.custom_icon?.match(/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i)?.[0];
  const content = custom ? `<img src="${custom}" alt="" style="width:22px;height:22px;object-fit:contain" />` : symbols[category?.icon ?? "star"];
  return L.divIcon({ className: "vicequest-marker", html: `<span style="--marker-color:${color}">${content}</span>`, iconSize: [48, 48], iconAnchor: [24, 24], popupAnchor: [0, -21] });
}

export default function MissionMap({ missions, categories, selectedId, onSelect, onMapPointSelect }: MissionMapProps) {
  const [position, setPosition] = useState<[number, number] | null>(null);
  const [status, setStatus] = useState("Location is off");
  const categoryById = useMemo(() => new globalThis.Map(categories.map((category) => [category.id, category])), [categories]);
  const locate = () => {
    if (!("geolocation" in navigator)) return setStatus("Location is unsupported");
    setStatus("Requesting location permission…");
    navigator.geolocation.getCurrentPosition(
      (result) => { setPosition([result.coords.latitude, result.coords.longitude]); setStatus(`You are here · ±${Math.round(result.coords.accuracy)} m`); },
      (error) => setStatus(error.code === 1 ? "Location permission denied" : "Location unavailable"),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    );
  };
  const missionsWithCoordinates = missions.filter((mission) => mission.latitude !== null && mission.longitude !== null);
  return <div data-testid="map-container-real" className="relative overflow-hidden rounded-[28px] border border-[#d8e4e8] bg-[#f4f7f6] shadow-[0_18px_50px_rgba(49,92,108,.18)]">
    <div className="absolute left-4 top-4 z-[500] flex flex-wrap items-center gap-2"><button data-testid="btn-recenter-my-location" onClick={locate} className="rounded-full border border-[#bad3dd] bg-white/95 px-4 py-2 font-mono text-[10px] uppercase tracking-[.15em] text-[#215164] shadow-sm transition-transform hover:-translate-y-0.5">{position ? "Recenter me" : "Use my location"}</button><span data-testid="map-location-status" className="rounded-full bg-white/90 px-3 py-2 font-mono text-[9px] uppercase tracking-[.1em] text-[#52717c]">{status}</span></div>
    <MapContainer center={fallbackCenter} zoom={12} scrollWheelZoom className="h-[min(72vh,690px)] min-h-[480px] w-full" zoomControl={false}>
      <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      <MapViewport position={position} />
      <ClickCapture onSelect={onMapPointSelect} />
      {position && <CircleMarker data-testid="marker-user-location" center={position} radius={10} pathOptions={{ color: "#2384a1", fillColor: "#6bd4e5", fillOpacity: 0.88, weight: 4 }}><Popup>You are here</Popup></CircleMarker>}
      {missionsWithCoordinates.map((mission) => { const category = categoryById.get(mission.category_id ?? ""); return <Marker key={mission.id} data-testid={`map-marker-blip-${mission.id}`} position={[mission.latitude as number, mission.longitude as number]} icon={markerIcon(category)} eventHandlers={{ click: () => onSelect(mission.id) }}><Popup><strong>{mission.title}</strong><br />{mission.location || "Pinned mission"}</Popup></Marker>; })}
    </MapContainer>
    <div data-testid="map-attribution-note" className="absolute bottom-2 right-2 z-[500] rounded bg-white/80 px-2 py-1 text-[9px] text-[#52717c]">Click anywhere to start a mission here · OpenStreetMap</div>
  </div>;
}
