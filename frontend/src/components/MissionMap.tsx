import maplibregl, { type StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useMemo, useRef } from "react";
import { friendDotHtml, goingDotsHtml, markerHtml, placeMarkerHtml } from "@/components/categoryIcons";
import type { Category, Mission, Place, FriendLocation, IconName } from "@/lib/types";

export type LatLng = [number, number];

interface MissionMapProps {
  missions: Mission[];
  places: Place[];
  /** Saved place id -> category colour of a mission there in the next 30 days. */
  placeRings: Map<string, string>;
  categories: Category[];
  selectedId: string | null;
  userPosition: LatLng | null;
  focus: { point: LatLng; key: number } | null;
  onSelect: (id: string) => void;
  onSelectPlace: (id: string) => void;
  onMapClick: (latitude: number, longitude: number) => void;
  /** Friends who let me see their live location. */
  friendLocations?: FriendLocation[];
  onSelectFriend?: (friendId: string) => void;
  /** Temporary pins for missions friends shared with me (pending accept/deny). */
  sharePins?: Array<{ id: string; latitude: number; longitude: number; color: string; icon: IconName; title: string }>;
  onSelectShare?: (shareId: string) => void;
  /** Mission id -> colours of friends who accepted my invite to it. */
  going?: Map<string, string[]>;
}

const FALLBACK: LatLng = [51.0447, -114.0719];
const FONT = ["Noto Sans Bold"];
const road = (classes: string[]) => ["match", ["get", "class"], classes, true, false];

// GTA-map look: flat grey land, white streets, lavender-cased highways, teal water, green parks, few labels.
const STYLE: StyleSpecification = {
  version: 8,
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  sources: { omt: { type: "vector", url: "https://tiles.openfreemap.org/planet" } },
  layers: [
    { id: "land", type: "background", paint: { "background-color": "#c4c9c4" } },
    { id: "green", type: "fill", source: "omt", "source-layer": "landcover", filter: ["match", ["get", "class"], ["grass", "wood", "farmland"], true, false], paint: { "fill-color": "#6f9f6a", "fill-opacity": 0.85 } },
    { id: "parks", type: "fill", source: "omt", "source-layer": "park", paint: { "fill-color": "#68a062" } },
    { id: "sand", type: "fill", source: "omt", "source-layer": "landcover", filter: ["==", ["get", "class"], "sand"], paint: { "fill-color": "#ecd08c" } },
    { id: "water", type: "fill", source: "omt", "source-layer": "water", paint: { "fill-color": "#1b8db3" } },
    { id: "rivers", type: "line", source: "omt", "source-layer": "waterway", paint: { "line-color": "#1b8db3", "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1, 16, 5] } },
    { id: "buildings", type: "fill", source: "omt", "source-layer": "building", minzoom: 14, paint: { "fill-color": "#8f9a92", "fill-opacity": 0.75 } },
    { id: "minor", type: "line", source: "omt", "source-layer": "transportation", filter: road(["minor", "service", "tertiary", "track"]) as never, layout: { "line-cap": "round" }, paint: { "line-color": "#eceeea", "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.4, 16, 5] } },
    { id: "major", type: "line", source: "omt", "source-layer": "transportation", filter: road(["primary", "secondary", "trunk"]) as never, layout: { "line-cap": "round" }, paint: { "line-color": "#f7f7f4", "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.8, 16, 9] } },
    { id: "highway-case", type: "line", source: "omt", "source-layer": "transportation", filter: road(["motorway"]) as never, paint: { "line-color": "#a99de0", "line-width": ["interpolate", ["linear"], ["zoom"], 8, 2, 16, 15] } },
    { id: "highway", type: "line", source: "omt", "source-layer": "transportation", filter: road(["motorway"]) as never, paint: { "line-color": "#f2f1f7", "line-width": ["interpolate", ["linear"], ["zoom"], 8, 1, 16, 10] } },
    { id: "street-names", type: "symbol", source: "omt", "source-layer": "transportation_name", minzoom: 15, layout: { "symbol-placement": "line", "text-field": ["get", "name"], "text-font": FONT, "text-size": 10 }, paint: { "text-color": "#6b726c", "text-halo-color": "#eceeea", "text-halo-width": 1.2 } },
    { id: "areas", type: "symbol", source: "omt", "source-layer": "place", filter: ["match", ["get", "class"], ["city", "town", "suburb", "neighbourhood"], true, false], layout: { "text-field": ["upcase", ["get", "name"]], "text-font": FONT, "text-size": ["match", ["get", "class"], ["city", "town"], 16, 11], "text-letter-spacing": 0.04, "text-padding": 0, "text-allow-overlap": false, "symbol-sort-key": ["match", ["get", "class"], ["city", "town"], 0, 1] }, paint: { "text-color": "#ffffff", "text-halo-color": "#2d3230", "text-halo-width": 1.6 } },
  ],
};

export default function MissionMap({ missions, places, placeRings, categories, selectedId, userPosition, focus, onSelect, onSelectPlace, onMapClick, friendLocations = [], onSelectFriend, sharePins = [], onSelectShare, going }: MissionMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const markers = useRef<maplibregl.Marker[]>([]);
  const userMarker = useRef<maplibregl.Marker | null>(null);
  const friendMarkers = useRef<maplibregl.Marker[]>([]);
  const shareMarkers = useRef<maplibregl.Marker[]>([]);
  const framed = useRef(false);
  const handlers = useRef({ onSelect, onSelectPlace, onMapClick, onSelectFriend, onSelectShare });
  handlers.current = { onSelect, onSelectPlace, onMapClick, onSelectFriend, onSelectShare };
  const categoryById = useMemo(() => new globalThis.Map(categories.map((c) => [c.id, c])), [categories]);

  useEffect(() => {
    if (!container.current) return;
    const instance = new maplibregl.Map({ container: container.current, style: STYLE, center: [FALLBACK[1], FALLBACK[0]], zoom: 11, attributionControl: { compact: true }, pitchWithRotate: false, dragRotate: false });
    instance.touchZoomRotate.disableRotation();
    // Blips shrink as you zoom out so the whole city stays readable.
    const size = () => container.current?.style.setProperty("--blip", `${Math.round(Math.min(30, Math.max(21, (instance.getZoom() - 8) * 3.2)))}px`);
    instance.on("zoom", size);
    size();
    instance.on("click", (e) => handlers.current.onMapClick(e.lngLat.lat, e.lngLat.lng));
    map.current = instance;
    return () => { instance.remove(); map.current = null; };
  }, []);

  // Sync blips whenever data or selection changes.
  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    markers.current.forEach((m) => m.remove());
    const add = (html: string, lng: number, lat: number, label: string, onClick: () => void, testId: string) => {
      const el = document.createElement("button");
      el.className = "vq-marker";
      el.innerHTML = html;
      el.title = label;
      el.dataset.testid = testId;
      el.addEventListener("click", (event) => { event.stopPropagation(); onClick(); });
      return new maplibregl.Marker({ element: el }).setLngLat([lng, lat]).addTo(instance);
    };
    markers.current = [
      ...places.map((p) => add(placeMarkerHtml(p.color, placeRings.get(p.id) ?? null) + goingDotsHtml(missions.filter((m) => m.place_id === p.id).flatMap((m) => going?.get(m.id) ?? [])), p.longitude, p.latitude, p.name, () => handlers.current.onSelectPlace(p.id), `map-place-${p.id}`)),
      ...missions.filter((m) => m.latitude !== null && m.longitude !== null && !(m.place_id && places.some((p) => p.id === m.place_id))).map((m) => add(markerHtml(categoryById.get(m.category_id ?? ""), m.id === selectedId) + goingDotsHtml(going?.get(m.id)), m.longitude as number, m.latitude as number, m.title, () => handlers.current.onSelect(m.id), `map-marker-blip-${m.id}`)),
    ];
  }, [missions, places, placeRings, categoryById, selectedId, going]);

  // Shared-with-me pins: sender's colour + icon inside a white glowing, pulsing ring until accepted or denied.
  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    shareMarkers.current.forEach((m) => m.remove());
    shareMarkers.current = sharePins.map((p) => {
      const el = document.createElement("button");
      el.className = "vq-share";
      el.style.setProperty("--share-color", p.color);
      el.dataset.testid = `map-share-${p.id}`;
      el.title = `${p.title} — shared with you`;
      el.innerHTML = `<span class="vq-share__pin">${friendDotHtml(p.icon)}</span>`;
      el.addEventListener("click", (event) => { event.stopPropagation(); handlers.current.onSelectShare?.(p.id); });
      return new maplibregl.Marker({ element: el }).setLngLat([p.longitude, p.latitude]).addTo(instance);
    });
  }, [sharePins]);

  // Friends' live dots, coloured with their friend colour; faded once the position is over 15 minutes old.
  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    friendMarkers.current.forEach((m) => m.remove());
    friendMarkers.current = friendLocations.map((f) => {
      const el = document.createElement("button");
      el.className = `vq-friend${Date.now() - new Date(f.updated_at).getTime() > 15 * 60000 ? " vq-friend--stale" : ""}`;
      el.style.setProperty("--friend-color", f.color);
      el.dataset.testid = `map-friend-${f.friend_id}`;
      el.title = `${f.name} · live`;
      const dot = document.createElement("span");
      dot.className = "vq-friend__dot";
      dot.innerHTML = friendDotHtml(f.icon);
      const name = document.createElement("span");
      name.className = "vq-friend__name";
      name.textContent = f.name;
      el.append(dot, name);
      el.addEventListener("click", (event) => { event.stopPropagation(); handlers.current.onSelectFriend?.(f.friend_id); });
      return new maplibregl.Marker({ element: el, anchor: "top" }).setLngLat([f.longitude, f.latitude]).addTo(instance);
    });
  }, [friendLocations]);

  useEffect(() => {
    const instance = map.current;
    if (!instance) return;
    if (userPosition) {
      if (!userMarker.current) {
        const dot = document.createElement("div");
        dot.className = "vq-me";
        dot.dataset.testid = "marker-user-location";
        userMarker.current = new maplibregl.Marker({ element: dot }).setLngLat([userPosition[1], userPosition[0]]).addTo(instance);
      } else userMarker.current.setLngLat([userPosition[1], userPosition[0]]);
    }
    if (framed.current) return;
    if (userPosition) { instance.jumpTo({ center: [userPosition[1], userPosition[0]], zoom: 13 }); framed.current = true; return; }
    const pins = missions.filter((m) => m.latitude !== null && m.longitude !== null);
    if (pins.length) {
      const bounds = new maplibregl.LngLatBounds();
      pins.forEach((m) => bounds.extend([m.longitude as number, m.latitude as number]));
      instance.fitBounds(bounds, { padding: 60, maxZoom: 13, duration: 0 });
      framed.current = true;
    }
  }, [userPosition, missions]);

  useEffect(() => { if (focus && map.current) map.current.flyTo({ center: [focus.point[1], focus.point[0]], zoom: Math.max(map.current.getZoom(), 14.5), duration: 700 }); }, [focus]);

  return <div ref={container} data-testid="map-container-real" className="vq-map h-full w-full" />;
}
