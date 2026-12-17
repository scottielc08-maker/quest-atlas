import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { UserButton, useAuth, useUser } from "@clerk/react";
import { Activity, ArrowLeft, Send, Users, Bell, Bookmark, CalendarDays, Check, ChevronRight, Heart, ImagePlus, LocateFixed, MapPin, Pencil, Plus, Radar, Search, SlidersHorizontal, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from "@/lib/api";
import { enablePush, pushSupported } from "@/lib/push";
import MissionMap, { type LatLng } from "@/components/MissionMap";
import MissionForm, { draftToPayload, emptyDraft, missionToDraft, type MissionDraft } from "@/components/MissionForm";
import CategoryEditor, { emptyCategory, type CategoryDraft } from "@/components/CategoryEditor";
import { MissionPhotoImage } from "@/components/MissionPhoto";
import CalendarView from "@/components/CalendarView";
import ColorPicker from "@/components/ColorPicker";
import IconPicker from "@/components/IconPicker";
import FriendsPanel from "@/components/FriendsPanel";
import FriendSettingsModal from "@/components/FriendSettingsModal";
import FriendView from "@/components/FriendView";
import HideFromFriends from "@/components/HideFromFriends";
import ShareComposer from "@/components/ShareComposer";
import ShareReview from "@/components/ShareReview";
import { SentReplies } from "@/components/PendingShares";
import { PENDING_INVITE_KEY } from "@/pages/Invite";
import StatsPanel, { useStatTimers } from "@/components/StatsPanel";
import { CategoryGlyph, Glyph } from "@/components/categoryIcons";
import type { Category, Friend, FriendLocation, IconName, IncomingShare, SentShare, LocationStatus, Mission, Notification, Place, PosterExtraction, Priority, Profile, PushConfig, Stat } from "@/lib/types";

type Panel = { kind: "closed" } | { kind: "list"; categoryId: string | null } | { kind: "upcoming" } | { kind: "stats" } | { kind: "mission"; missionId: string; back: "list" | "upcoming" } | { kind: "category-editor" } | { kind: "friends" };
type TimeFilter = "all" | "30d" | "3d" | "today";
const DAY = 86400000;
const UPCOMING_COLOR = "#b06bff";
type RailLook = Record<"upcoming" | "stats", { icon: IconName; color: string }>;
const defaultLook: RailLook = { upcoming: { icon: "disco", color: UPCOMING_COLOR }, stats: { icon: "zap", color: "#1b1920" } };
function LookEditor({ value, onChange }: { value: { icon: IconName; color: string }; onChange: (patch: Partial<{ icon: IconName; color: string }>) => void }) {
  return <div data-testid="rail-look-editor" className="mx-4 mb-3 rounded-2xl bg-white/10 p-3"><ColorPicker testId="look-color" value={value.color} onChange={(color) => onChange({ color })} swatchSize={26} /><div className="mt-3"><IconPicker testId="look-icon" value={value.icon} color={value.color} onChange={(icon) => onChange({ icon })} cell="h-8" size={15} /></div></div>;
}
const timeFilters: Array<{ value: TimeFilter; label: string }> = [{ value: "all", label: "Everything" }, { value: "30d", label: "Next 30 days" }, { value: "3d", label: "Next 3 days" }, { value: "today", label: "Today" }];
const priorityLabels: Record<Priority, string> = { low: "Standard", medium: "Standard", high: "High priority", critical: "Critical" };
const priorityColor: Record<Priority, string | null> = { low: null, medium: null, high: "#ffb020", critical: "#ff4d4d" };
const weekdayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const lbl = "block font-mono text-[10px] uppercase tracking-[.14em] text-slate-400";

const when = (m: Mission) => m.next_occurrence ?? m.due_date;
const money = (cost: number | null) => (cost === null || cost === undefined ? null : `$${cost % 1 === 0 ? cost : cost.toFixed(2)}`);
const dateLabel = (iso: string | null, allDay = false) => (iso ? new Date(iso).toLocaleString(undefined, allDay ? { weekday: "short", month: "short", day: "numeric" } : { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : null);
const endOfToday = () => { const d = new Date(); d.setHours(23, 59, 59, 999); return d.getTime(); };
function inWindow(m: Mission, filter: TimeFilter) {
  if (filter === "all") return true;
  const at = when(m);
  if (!m.is_event || !at) return false;
  const t = new Date(at).getTime();
  const end = m.end_date ? Math.max(t, new Date(m.end_date).getTime()) : t;
  const limit = filter === "today" ? endOfToday() : Date.now() + (filter === "3d" ? 3 : 30) * DAY;
  return end >= Date.now() - 3600000 && t <= limit;
}
function scheduleLabel(m: Mission) {
  if (m.schedule_type === "recurring") return m.recurrence_freq === "weekly" ? `Every ${m.recurrence_weekdays.map((d) => weekdayNames[d]).join(", ")}` : `Monthly on day ${m.recurrence_month_days.join(", ")}`;
  if (m.schedule_type === "multiple") return `${m.extra_dates.length + 1} dates`;
  return null;
}

function Countdown({ iso }: { iso: string | null }) {
  const [, tick] = useState(0);
  useEffect(() => { if (!iso) return; const t = window.setInterval(() => tick((v) => v + 1), 1000); return () => window.clearInterval(t); }, [iso]);
  if (!iso) return null;
  const s = Math.ceil((new Date(iso).getTime() - Date.now()) / 1000);
  if (Number.isNaN(s)) return null;
  if (s <= 0) return <>NOW / PAST</>;
  if (s < 60) return <>{s} SEC</>;
  if (s < 3600) return <>{Math.ceil(s / 60)} MIN</>;
  if (s < 86400) return <>{Math.ceil(s / 3600)} HRS</>;
  return <>{Math.ceil(s / 86400)} DAYS</>;
}

function Appreciate({ profile, testId }: { profile: Profile | undefined; testId: string }) {
  if (!profile) return null;
  return <span data-testid={testId} className="flex items-center gap-1 text-xs font-semibold text-slate-200"><span className="flex items-center font-bold" style={{ color: profile.heart_color }}>+<Heart size={13} fill={profile.heart_color} stroke={profile.heart_color} /></span>{profile.name} will appreciate this.</span>;
}

function Landing({ onSignIn }: { onSignIn: () => void }) {
  return <main className="relative grid min-h-dvh place-items-center overflow-hidden bg-[#08070d] px-6 text-white"><div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(circle at 70% 15%, rgba(255,42,133,.18), transparent 35%), radial-gradient(circle at 20% 90%, rgba(255,122,0,.14), transparent 30%)" }} /><div className="relative z-10 max-w-xl"><div data-testid="landing-brand-mark" className="font-heading text-6xl font-black uppercase leading-[.88] tracking-[-.07em] sm:text-7xl">Vice<span className="text-[#ff2a85]">Quest</span></div><h1 data-testid="landing-headline" className="mt-6 font-heading text-3xl font-black uppercase leading-tight sm:text-5xl">Your missions. <span className="text-[#ff7a00]">Your map.</span></h1><p data-testid="landing-description" className="mt-5 text-base leading-7 text-zinc-400">Pin what you want to get done, see it on the map around you, and get a nudge before it starts.</p><button data-testid="landing-sign-in-button" onClick={onSignIn} className="mt-8 inline-flex items-center gap-3 rounded-lg bg-[#ff2a85] px-6 py-4 font-heading text-sm font-bold uppercase tracking-[.16em] text-[#08070d]">Enter <ChevronRight size={17} /></button></div></main>;
}

export default function Home() {
  const navigate = useNavigate();
  const { isLoaded, isSignedIn } = useAuth();
  const { user } = useUser();
  const queryClient = useQueryClient();
  const [panel, setPanel] = useState<Panel>({ kind: "closed" });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [tapPoint, setTapPoint] = useState<{ point: LatLng; address: string; naming: string | null } | null>(null);
  const [search, setSearch] = useState("");
  const [timeFilter, setTimeFilter] = useState<TimeFilter>("all");
  const [priorityFilter, setPriorityFilter] = useState<Priority | "all">("all");
  const [showFilters, setShowFilters] = useState(false);
  const [editUpcoming, setEditUpcoming] = useState(false);
  const [userPosition, setUserPosition] = useState<LatLng | null>(null);
  const [locationStatus, setLocationStatus] = useState("Finding you…");
  const [focus, setFocus] = useState<{ point: LatLng; key: number } | null>(null);
  const [placingId, setPlacingId] = useState<string | null>(null);
  const [showMissionForm, setShowMissionForm] = useState(false);
  const [missionDraft, setMissionDraft] = useState<MissionDraft>(emptyDraft);
  const [editingMissionId, setEditingMissionId] = useState<string | null>(null);
  const [categoryDraft, setCategoryDraft] = useState<CategoryDraft>(emptyCategory);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [showScanner, setShowScanner] = useState(false);
  const [scanFile, setScanFile] = useState<File | null>(null);
  const [scanResult, setScanResult] = useState<PosterExtraction | null>(null);
  const [showNotifications, setShowNotifications] = useState(false);
  const [look, setLook] = useState<RailLook>(() => { try { return { ...defaultLook, ...JSON.parse(localStorage.getItem("vq-rail-look") ?? "{}") }; } catch { return defaultLook; } });
  const [showCalendar, setShowCalendar] = useState(false);
  const [friendSetup, setFriendSetup] = useState<Friend | null>(null);
  const [viewFriendId, setViewFriendId] = useState<string | null>(null);
  const [placeHidden, setPlaceHidden] = useState<string[]>([]);
  const [reviewShareId, setReviewShareId] = useState<string | null>(null);
  const [sharingMissionId, setSharingMissionId] = useState<string | null>(null);
  const [sharesView, setSharesView] = useState<"incoming" | "sent" | null>(null);
  // Deep links from share alerts: /?share=<id> opens Accept/Deny, /?shares=sent opens my sent shares + replies.
  const [linkTarget, setLinkTarget] = useState<string | null>(() => window.location.search);
  const [setupSeen, setSetupSeen] = useState<string[]>([]);
  const [lookEditing, setLookEditing] = useState<"upcoming" | "stats" | null>(null);
  const saveLook = (key: "upcoming" | "stats", patch: Partial<RailLook["upcoming"]>) => { const next = { ...look, [key]: { ...look[key], ...patch } }; setLook(next); localStorage.setItem("vq-rail-look", JSON.stringify(next)); };

  const on = Boolean(isSignedIn);
  const categories = useQuery({ queryKey: ["categories"], queryFn: () => apiGet<Category[]>("/categories"), enabled: on }).data ?? [];
  const missionsData = useQuery({ queryKey: ["missions"], queryFn: () => apiGet<Mission[]>("/missions"), enabled: on }).data;
  const profiles = useQuery({ queryKey: ["profiles"], queryFn: () => apiGet<Profile[]>("/profiles"), enabled: on }).data ?? [];
  const places = useQuery({ queryKey: ["places"], queryFn: () => apiGet<Place[]>("/places"), enabled: on }).data ?? [];
  const statsData = useQuery({ queryKey: ["stats"], queryFn: () => apiGet<Stat[]>("/stats"), enabled: on }).data;
  const pushConfig = useQuery({ queryKey: ["push"], queryFn: () => apiGet<PushConfig>("/push/config"), enabled: on }).data;
  const friends = useQuery({ queryKey: ["friends"], queryFn: () => apiGet<Friend[]>("/friends"), enabled: on }).data ?? [];
  const friendLocationsData = useQuery({ queryKey: ["friend-locations"], queryFn: () => apiGet<FriendLocation[]>("/friends/locations"), enabled: on && friends.length > 0, refetchInterval: 30000 }).data;
  const friendLocations = useMemo(() => friendLocationsData ?? [], [friendLocationsData]);
  const incomingData = useQuery({ queryKey: ["shares"], queryFn: () => apiGet<IncomingShare[]>("/shares/incoming"), enabled: on && friends.length > 0, refetchInterval: 60000 }).data;
  const incomingShares = useMemo(() => incomingData ?? [], [incomingData]);
  const sharePins = useMemo(() => incomingShares.filter((s) => s.mission.latitude !== null && s.mission.longitude !== null).map((s) => ({ id: s.id, latitude: s.mission.latitude as number, longitude: s.mission.longitude as number, color: s.sender_color, icon: s.sender_icon, title: s.mission.title })), [incomingShares]);
  const sentData = useQuery({ queryKey: ["shares-sent"], queryFn: () => apiGet<SentShare[]>("/shares/sent"), enabled: on && friends.length > 0, refetchInterval: 60000 }).data;
  const sentShares = useMemo(() => sentData ?? [], [sentData]);
  // "Going together": friends who accepted my invites, keyed by my mission, drawn as dots on its pin.
  const going = useMemo(() => {
    const byMission = new globalThis.Map<string, string[]>();
    sentShares.filter((s) => s.kind === "invite" && s.status === "accepted" && s.source_mission_id).forEach((s) => byMission.set(s.source_mission_id as string, [...(byMission.get(s.source_mission_id as string) ?? []), s.recipient_color]));
    return byMission;
  }, [sentShares]);
  const notifications = useQuery({ queryKey: ["notifications"], queryFn: () => apiGet<Notification[]>("/notifications"), enabled: on, refetchInterval: 60000 }).data ?? [];
  const missions = useMemo(() => missionsData ?? [], [missionsData]);
  const stats = useMemo(() => statsData ?? [], [statsData]);
  useStatTimers(stats);
  const categoryById = useMemo(() => new globalThis.Map(categories.map((c) => [c.id, c])), [categories]);
  const profileById = useMemo(() => new globalThis.Map(profiles.map((p) => [p.id, p])), [profiles]);
  const mapMissions = useMemo(() => missions.filter((m) => (priorityFilter === "all" || m.priority === priorityFilter) && inWindow(m, timeFilter)), [missions, priorityFilter, timeFilter]);
  const upcoming = useMemo(() => {
    const now = Date.now() - 3600000, limit = Date.now() + 30 * DAY;
    return missions.filter((m) => m.status !== "completed" && m.include_in_upcoming && m.is_event).flatMap((m) => {
      const dates = m.schedule_type === "multiple" && m.due_date ? [m.due_date, ...m.extra_dates] : [when(m)];
      return dates.filter((d): d is string => Boolean(d)).filter((d) => { const t = new Date(d).getTime(); return t >= now && t <= limit; }).map((at) => ({ m, at }));
    }).sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  }, [missions]);
  const placeRings = useMemo(() => { const rings = new globalThis.Map<string, string>(); missions.filter((m) => m.place_id && m.status !== "completed" && inWindow(m, "30d")).sort((a, b) => new Date(when(a) ?? 0).getTime() - new Date(when(b) ?? 0).getTime()).forEach((m) => { if (!rings.has(m.place_id as string)) rings.set(m.place_id as string, categoryById.get(m.category_id ?? "")?.color ?? "#ff2a85"); }); return rings; }, [missions, categoryById]);
  const unreadCount = notifications.filter((n) => !n.read).length;
  const filtersActive = timeFilter !== "all" || priorityFilter !== "all";

  useEffect(() => {
    if (!isSignedIn) return;
    if (!("geolocation" in navigator)) { setLocationStatus("Location unsupported on this device"); return; }
    const id = navigator.geolocation.watchPosition((pos) => { setUserPosition([pos.coords.latitude, pos.coords.longitude]); setLocationStatus("Location on"); }, (err) => setLocationStatus(err.code === 1 ? "Location blocked — allow it in settings" : "Location unavailable"), { enableHighAccuracy: true, maximumAge: 30000, timeout: 15000 });
    return () => navigator.geolocation.clearWatch(id);
  }, [isSignedIn]);

  const myName = user?.firstName || user?.username || user?.primaryEmailAddress?.emailAddress?.split("@")[0] || "A friend";

  // An invite link opened earlier (signed out, or just signed up) is accepted as soon as we're signed in.
  useEffect(() => {
    const token = isSignedIn ? localStorage.getItem(PENDING_INVITE_KEY) : null;
    if (!token) return;
    localStorage.removeItem(PENDING_INVITE_KEY);
    apiPost<Friend>(`/friends/invites/${token}/accept`, { display_name: myName })
      .then((f) => { void queryClient.invalidateQueries({ queryKey: ["friends"] }); toast.success(`You and ${f.name} are now friends`); setFriendSetup(f); })
      .catch((e: unknown) => toast.error(e instanceof Error ? e.message : "That invite link didn't work"));
  }, [isSignedIn, myName, queryClient]);

  // Anyone not set up yet (e.g. a friend who accepted my invite while I was away) gets the setup modal once per visit.
  useEffect(() => {
    if (friendSetup) return;
    const pending = friends.find((f) => !f.setup_done && !setupSeen.includes(f.id));
    if (pending) setFriendSetup(pending);
  }, [friends, friendSetup, setupSeen]);

  // Live location: while at least one friend may see it, send my position (on move, and every minute while open).
  const sharingLocation = friends.some((f) => f.allow_location);
  const latestPosition = useRef<LatLng | null>(null);
  const lastSent = useRef<{ at: number; pos: LatLng } | null>(null);
  latestPosition.current = userPosition;
  useEffect(() => {
    if (!sharingLocation) { lastSent.current = null; return; }
    const send = (force: boolean) => {
      const pos = latestPosition.current;
      if (!pos || (document.visibilityState === "hidden" && !force)) return;
      const prev = lastSent.current;
      const moved = prev ? Math.hypot((pos[0] - prev.pos[0]) * 111000, (pos[1] - prev.pos[1]) * 70000) : Infinity;
      if (!force && prev && moved < 40 && Date.now() - prev.at < 60000) return;
      lastSent.current = { at: Date.now(), pos };
      void apiPut<LocationStatus>("/location", { latitude: pos[0], longitude: pos[1] }).catch(() => { lastSent.current = null; });
    };
    send(false);
    const timer = window.setInterval(() => send(true), 60000);
    const onVisible = () => { if (document.visibilityState === "visible") send(true); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [sharingLocation, userPosition]);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (e: MessageEvent) => { if (e.data?.type === "vq-open" && typeof e.data.url === "string") setLinkTarget(new URL(e.data.url).search); };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, []);
  useEffect(() => {
    if (!linkTarget || !isSignedIn) return;
    const params = new URLSearchParams(linkTarget);
    const shareId = params.get("share");
    if (params.get("shares") === "sent") { setSharesView("sent"); setPanel({ kind: "friends" }); }
    else if (shareId) {
      if (!incomingData) return; // wait for shares to load
      if (incomingShares.some((s) => s.id === shareId)) setReviewShareId(shareId);
      else toast("That share was already answered");
    }
    setLinkTarget(null);
    if (window.location.search) window.history.replaceState(null, "", window.location.pathname);
  }, [linkTarget, isSignedIn, incomingData, incomingShares]);

  const flyTo = useCallback((point: LatLng) => setFocus({ point, key: Date.now() }), []);
  const refresh = () => ["missions", "notifications", "categories", "places", "profiles", "calendar", "friends"].forEach((key) => void queryClient.invalidateQueries({ queryKey: [key] }));
  const saveMission = useMutation({
    mutationFn: (draft: MissionDraft) => { const payload = { ...draftToPayload(draft), near_latitude: userPosition?.[0] ?? null, near_longitude: userPosition?.[1] ?? null }; return editingMissionId ? apiPatch<Mission>(`/missions/${editingMissionId}`, payload) : apiPost<Mission>("/missions", payload); },
    onSuccess: (m) => {
      setShowMissionForm(false); setEditingMissionId(null); setMissionDraft(emptyDraft); refresh(); setSelectedId(m.id);
      if (m.latitude !== null && m.longitude !== null) { flyTo([m.latitude, m.longitude]); toast.success("Mission pinned on your map"); } else if (m.location) toast.warning("Couldn't find that address. Open the mission and tap “Place on map”."); else toast.success("Mission saved");
    },
    onError: () => toast.error("Mission could not be saved"),
  });
  const patchMission = useMutation({ mutationFn: ({ id, changes }: { id: string; changes: Partial<Mission> }) => apiPatch<Mission>(`/missions/${id}`, changes), onSuccess: refresh, onError: () => toast.error("Update failed") });
  const removeMission = useMutation({ mutationFn: (id: string) => apiDelete<void>(`/missions/${id}`), onSuccess: () => { setSelectedId(null); setPanel({ kind: "closed" }); refresh(); toast.success("Mission removed"); } });
  const savePlace = useMutation({ mutationFn: (body: { name: string; address: string; latitude: number; longitude: number; hidden_from: string[] }) => apiPost<Place>("/places", body), onSuccess: () => { setTapPoint(null); refresh(); toast.success("Place saved"); }, onError: () => toast.error("Couldn't save place") });
  const saveCategory = useMutation({ mutationFn: () => (editingCategoryId ? apiPatch<Category>(`/categories/${editingCategoryId}`, categoryDraft) : apiPost<Category>("/categories", categoryDraft)), onSuccess: (c) => { refresh(); setPanel({ kind: "list", categoryId: c.id }); toast.success("Category saved"); }, onError: () => toast.error("Category could not be saved") });
  const scanPoster = useMutation({ mutationFn: async (file: File) => { const body = new FormData(); body.append("image", file); return apiPost<PosterExtraction>("/scanner/extract", body); }, onSuccess: (r) => { setScanResult(r); const at = r.due_date ? new Date(r.due_date) : null; const pad = (n: number) => String(n).padStart(2, "0"); setMissionDraft((cur) => ({ ...cur, title: r.title || cur.title, description: [r.event_type, r.description].filter(Boolean).join(" — "), location: r.location || cur.location, latitude: r.location ? null : cur.latitude, longitude: r.location ? null : cur.longitude, is_deadline: false, date: r.date || (at ? `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}` : cur.date), start_time: r.start_time || cur.start_time, end_time: r.end_time || cur.end_time, cost: r.cost !== null && r.cost !== undefined ? String(r.cost) : cur.cost })); toast.success("Poster read — review and save"); }, onError: () => toast.error("Couldn't read that poster") });

  if (!isLoaded) return <main className="grid min-h-dvh place-items-center bg-[#08070d] text-pink-300"><p data-testid="app-loading-message" className="font-mono text-xs uppercase tracking-[.25em]">Loading…</p></main>;
  if (!isSignedIn) return <Landing onSignIn={() => navigate("/sign-in")} />;

  const reverse = async (lat: number, lng: number) => { try { return (await apiGet<{ location: string }>(`/geocode/reverse?latitude=${lat}&longitude=${lng}`)).location.split(",").slice(0, 3).join(","); } catch { return ""; } };
  const openNewMission = (point: LatLng | null = null, categoryId?: string | null, address = "", placeId = "", date = "") => {
    setEditingMissionId(null); setScanResult(null); setTapPoint(null); setSelectedPlaceId(null);
    setMissionDraft({ ...emptyDraft, category_id: categoryId ?? categories.find((c) => c.name.toLowerCase() === "general")?.id ?? "", latitude: point?.[0] ?? null, longitude: point?.[1] ?? null, location: address, place_id: placeId, date });
    setShowMissionForm(true);
    if (point && !address) void reverse(point[0], point[1]).then((loc) => setMissionDraft((cur) => (cur.latitude === point[0] && !cur.location ? { ...cur, location: loc } : cur)));
  };
  const openMission = (m: Mission, back: "list" | "upcoming" = "list") => { setSelectedId(m.id); setPanel({ kind: "mission", missionId: m.id, back }); if (m.latitude !== null && m.longitude !== null) flyTo([m.latitude, m.longitude]); };
  const openCategoryEditor = (c: Category | null) => { setEditingCategoryId(c?.id ?? null); setCategoryDraft(c ? { name: c.name, color: c.color, icon: c.icon, custom_icon: c.custom_icon, hidden_from: c.hidden_from ?? [] } : emptyCategory); setPanel({ kind: "category-editor" }); };
  const closeOverlays = () => { setPanel({ kind: "closed" }); setSelectedId(null); setSelectedPlaceId(null); setTapPoint(null); setShowFilters(false); };
  const handleMapClick = (lat: number, lng: number) => {
    if (placingId) { patchMission.mutate({ id: placingId, changes: { latitude: lat, longitude: lng } }); setPlacingId(null); toast.success("Mission placed"); return; }
    if (panel.kind !== "closed" || selectedId || selectedPlaceId || tapPoint || showFilters) { closeOverlays(); return; }
    setTapPoint({ point: [lat, lng], address: "", naming: null });
    void reverse(lat, lng).then((address) => setTapPoint((cur) => (cur && cur.point[0] === lat ? { ...cur, address } : cur)));
  };
  const turnOnPush = async () => { try { await enablePush(); void queryClient.invalidateQueries({ queryKey: ["push"] }); toast.success("Phone pop-ups are on"); } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't turn on notifications"); } };
  const slim = panel.kind !== "closed";
  const railBtn = (active: boolean) => `grid ${slim ? "h-8 w-8 rounded-lg" : "h-12 w-12"} shrink-0 place-items-center rounded-xl text-white transition-transform active:scale-95 ${active ? "ring-2 ring-white" : ""}`;
  const togglePanel = (next: Panel) => setPanel(JSON.stringify(panel) === JSON.stringify(next) ? { kind: "closed" } : next);
  const selectedMission = missions.find((m) => m.id === selectedId) ?? null;
  const selectedPlace = places.find((p) => p.id === selectedPlaceId) ?? null;
  const panelMission = panel.kind === "mission" ? missions.find((m) => m.id === panel.missionId) ?? null : null;

  const Row = ({ m, back, at }: { m: Mission; back: "list" | "upcoming"; at?: string }) => { const c = categoryById.get(m.category_id ?? ""); return <li><button data-testid={`mission-row-${m.id}`} onClick={() => openMission(m, back)} className="flex w-full items-center gap-3 border-b border-white/10 px-4 py-3 text-left active:bg-white/10"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-white" style={{ backgroundColor: c?.color ?? "#ff2a85" }}><CategoryGlyph category={c} size={15} /></span><span className="min-w-0 flex-1"><span data-testid={`mission-row-title-${m.id}`} className={`block truncate text-[15px] font-semibold ${m.status === "completed" ? "text-slate-500 line-through" : "text-white"}`}>{m.title}</span><span className="mt-0.5 flex flex-wrap gap-x-3 font-mono text-[10px] uppercase tracking-wide text-slate-300">{money(m.cost) && <span data-testid={`mission-row-cost-${m.id}`}>{money(m.cost)}</span>}{(at ?? when(m)) && <span data-testid={`mission-row-due-${m.id}`} className="text-white">{m.is_deadline ? "Due " : ""}{dateLabel(at ?? when(m), m.all_day)}</span>}{priorityColor[m.priority] && <span data-testid={`mission-row-priority-${m.id}`} style={{ color: priorityColor[m.priority] ?? undefined }}>{priorityLabels[m.priority]}</span>}</span><Appreciate profile={profileById.get(m.profile_id ?? "")} testId={`mission-row-profile-${m.id}`} /></span><ChevronRight size={16} className="shrink-0 text-slate-400" /></button></li>; };

  return <main data-testid="vicequest-app" className="fixed inset-0 overflow-hidden bg-[#c4c9c4] text-zinc-100">
    <div className={`absolute inset-0 ${slim ? "left-10" : "left-16"}`}><MissionMap missions={mapMissions} places={places} placeRings={placeRings} categories={categories} selectedId={selectedId} userPosition={userPosition} focus={focus} onSelect={(id) => { setSelectedId(id); setSelectedPlaceId(null); setTapPoint(null); setPanel({ kind: "closed" }); }} onSelectPlace={(id) => { setSelectedPlaceId(id); setSelectedId(null); setTapPoint(null); setPanel({ kind: "closed" }); }} onMapClick={handleMapClick} friendLocations={friendLocations} onSelectFriend={(id) => { setSelectedId(null); setSelectedPlaceId(null); setTapPoint(null); setViewFriendId(id); }} sharePins={sharePins} onSelectShare={(id) => setReviewShareId(id)} going={going} /></div>

    <nav data-testid="category-rail" className={`vq-safe-top vq-safe-bottom absolute inset-y-0 left-0 z-[1100] flex ${slim ? "w-10" : "w-16"} flex-col items-center gap-2 transition-[width] duration-200 overflow-y-auto border-r border-white/10 bg-[#3a4458] pb-3`}>
      <button data-testid="drawer-friends-tab" title="Friends" onClick={() => togglePanel({ kind: "friends" })}
        className={`relative mb-1 flex ${slim ? "h-9" : "h-12"} w-full shrink-0 items-center justify-center border-b-[5px] transition-colors duration-150 ${panel.kind === "friends" ? "border-[#9fb3e0] bg-[#68749a] text-white" : "border-[#6b7593] bg-[#58637f] text-[#a9bbe6] active:bg-[#636e8c]"}`}>
        <Users size={slim ? 16 : 26} fill="currentColor" strokeWidth={1.4} />
        {(friends.some((f) => !f.setup_done) || incomingShares.length > 0) && <span data-testid="friends-tab-badge" className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#ff2a85]" />}
      </button>
      <div data-testid="logo-brand-mark" className={`mb-1 grid ${slim ? "h-7 w-7" : "h-10 w-10"} shrink-0 place-items-center rounded-lg border border-[#ff2a85] text-[#ff2a85]`}><Radar size={slim ? 14 : 20} /></div>
      <button data-testid="category-rail-all" title="All missions" onClick={() => togglePanel({ kind: "list", categoryId: null })} className={`${railBtn(panel.kind === "list" && panel.categoryId === null)} bg-[#4d5872]`}><Glyph name="compass" size={slim ? 14 : 20} /></button>
      <button data-testid="category-rail-upcoming" title="Upcoming events" onClick={() => togglePanel({ kind: "upcoming" })} className={railBtn(panel.kind === "upcoming")} style={{ backgroundColor: look.upcoming.color }}><Glyph name={look.upcoming.icon} size={slim ? 16 : 24} /></button>
      <button data-testid="category-rail-stats" title="Stats" onClick={() => togglePanel({ kind: "stats" })} className={railBtn(panel.kind === "stats")} style={{ backgroundColor: look.stats.color }}>{look.stats.icon === "zap" ? <Activity size={slim ? 15 : 22} strokeWidth={2.6} /> : <Glyph name={look.stats.icon} size={slim ? 15 : 22} />}</button>
      <div className="my-1 h-px w-8 shrink-0 bg-white/15" />
      {categories.map((c) => <button key={c.id} data-testid={`category-rail-item-${c.id}`} title={c.name} onClick={() => togglePanel({ kind: "list", categoryId: c.id })} className={railBtn(panel.kind === "list" && panel.categoryId === c.id)} style={{ backgroundColor: c.color }}><CategoryGlyph category={c} size={slim ? 15 : 22} /></button>)}
      <button data-testid="btn-create-category" title="Add category" onClick={() => openCategoryEditor(null)} className={`mt-1 grid ${slim ? "h-8 w-8" : "h-12 w-12"} shrink-0 place-items-center rounded-xl border-2 border-dashed border-white/30 text-slate-200`}><Plus size={slim ? 14 : 20} /></button>
    </nav>

    {panel.kind !== "closed" && <aside data-testid="category-drawer" className="vq-safe-top vq-safe-bottom vq-slide absolute inset-y-0 left-10 z-[1090] flex w-[min(340px,calc(100vw-2.5rem))] flex-col bg-[#46526e]/[.97] shadow-[16px_0_40px_rgba(0,0,0,.3)] backdrop-blur-xl">
      {panel.kind === "list" && (() => { const c = panel.categoryId ? categoryById.get(panel.categoryId) : undefined; const rows = missions.filter((m) => (panel.categoryId === null || m.category_id === panel.categoryId) && m.title.toLowerCase().includes(search.toLowerCase())); return <>
        <div className="flex items-start justify-between gap-2 px-4 pb-3 pt-4"><div className="min-w-0"><div className="font-mono text-[10px] uppercase tracking-[.18em]" style={{ color: c?.color ?? "#ffc27a" }}>{c ? "Category" : "Everything"}</div><h2 data-testid="category-drawer-title" className="truncate font-heading text-3xl font-black uppercase leading-tight">{c?.name ?? "All missions"}</h2></div><button data-testid="category-drawer-close" onClick={() => setPanel({ kind: "closed" })} className="p-2 text-slate-300"><X size={20} /></button></div>
        <div className="px-4 pb-3"><label className="relative block"><Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} /><input data-testid="input-search-missions" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search" className="h-10 w-full rounded-xl bg-white/10 pl-9 pr-3 text-sm text-white outline-none" /></label></div>
        <ul data-testid="mission-list" className="flex-1 overflow-y-auto border-t border-white/10">{rows.map((m) => <Row key={m.id} m={m} back="list" />)}{rows.length === 0 && <li data-testid="empty-mission-state" className="px-4 py-8 text-center text-sm text-slate-300">No missions here yet.</li>}</ul>
        <div className="flex gap-2 border-t border-white/10 p-3"><button data-testid="btn-new-mission-in-category" onClick={() => openNewMission(null, panel.categoryId)} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#ff2a85] py-3 font-heading text-sm font-bold uppercase text-[#1b1020]"><Plus size={16} /> New mission</button>{c && <button data-testid={`category-edit-${c.id}`} onClick={() => openCategoryEditor(c)} className="rounded-xl bg-white/10 px-3 text-slate-200" title="Edit category"><Pencil size={16} /></button>}</div>
      </>; })()}

      {panel.kind === "upcoming" && <>
        <div className="flex items-start justify-between gap-2 px-4 pb-3 pt-4"><div><div className="font-mono text-[10px] uppercase tracking-[.18em]" style={{ color: UPCOMING_COLOR }}>Next 30 days</div><h2 data-testid="upcoming-title" className="font-heading text-3xl font-black uppercase leading-tight">Upcoming</h2></div><div className="flex items-center"><button data-testid="btn-look-upcoming" onClick={() => setLookEditing(lookEditing === "upcoming" ? null : "upcoming")} className="p-2 text-slate-300" title="Icon & color"><Pencil size={15} /></button><button data-testid="btn-edit-upcoming" onClick={() => setEditUpcoming((v) => !v)} className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold uppercase text-slate-100">{editUpcoming ? "Done" : "Edit"}</button><button data-testid="upcoming-close" onClick={() => setPanel({ kind: "closed" })} className="p-2 text-slate-300"><X size={20} /></button></div></div>
        {lookEditing === "upcoming" && <LookEditor value={look.upcoming} onChange={(p) => saveLook("upcoming", p)} />}
        {editUpcoming ? <ul data-testid="upcoming-edit-list" className="flex-1 overflow-y-auto border-t border-white/10">{missions.filter((m) => m.is_event).map((m) => <li key={m.id}><label className="flex items-center gap-3 border-b border-white/10 px-4 py-3"><input data-testid={`upcoming-toggle-${m.id}`} type="checkbox" checked={m.include_in_upcoming} onChange={(e) => patchMission.mutate({ id: m.id, changes: { include_in_upcoming: e.target.checked } })} className="h-5 w-5 accent-[#b06bff]" /><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{m.title}</span><span className="font-mono text-[10px] uppercase text-slate-300">{dateLabel(when(m), m.all_day) ?? "No upcoming date"}</span></span></label></li>)}</ul>
          : <ul data-testid="upcoming-list" className="flex-1 overflow-y-auto border-t border-white/10">{upcoming.map(({ m, at }) => <Row key={`${m.id}-${at}`} m={m} at={at} back="upcoming" />)}{upcoming.length === 0 && <li data-testid="upcoming-empty" className="px-4 py-8 text-center text-sm text-slate-300">Nothing in the next 30 days.</li>}</ul>}
      </>}

      {panel.kind === "stats" && <><div className="flex justify-end px-2 pt-2"><button data-testid="btn-look-stats" onClick={() => setLookEditing(lookEditing === "stats" ? null : "stats")} className="flex items-center gap-1 rounded-full bg-white/10 px-3 py-1 text-[10px] font-bold uppercase text-slate-200"><Pencil size={12} /> Icon & color</button></div>{lookEditing === "stats" && <LookEditor value={look.stats} onChange={(p) => saveLook("stats", p)} />}<StatsPanel stats={stats} onClose={() => setPanel({ kind: "closed" })} /></>}

      {panel.kind === "mission" && panelMission && (() => { const m = panelMission; const c = categoryById.get(m.category_id ?? ""); const sched = scheduleLabel(m); return <>
        <div className="flex items-center justify-between px-2 pt-3"><button data-testid="mission-detail-back" onClick={() => setPanel(panel.back === "upcoming" ? { kind: "upcoming" } : { kind: "list", categoryId: m.category_id })} className="flex items-center gap-1 p-2 font-mono text-[11px] uppercase tracking-wider text-slate-200"><ArrowLeft size={16} /> {panel.back === "upcoming" ? "Upcoming" : c?.name ?? "Missions"}</button><button data-testid="mission-detail-close" onClick={() => setPanel({ kind: "closed" })} className="p-2 text-slate-300"><X size={20} /></button></div>
        <div data-testid="mission-detail-hud-panel" className="flex-1 overflow-y-auto px-4 pb-4">
          <div className="mt-2 h-1 rounded" style={{ backgroundColor: c?.color ?? "#ff2a85" }} />
          <h2 data-testid="mission-detail-title" className="mt-3 font-heading text-2xl font-black uppercase leading-tight">{m.title}</h2>
          {(() => { const goingFriends = sentShares.filter((x) => x.kind === "invite" && x.status === "accepted" && x.source_mission_id === m.id); return goingFriends.length > 0 && <div data-testid="mission-detail-going" className="mt-2 flex items-center gap-2">
            <span className="flex items-center rounded-full bg-[#2a3142] p-[3px] shadow">{goingFriends.slice(0, 4).map((x, i) => <span key={x.id} data-testid={`mission-detail-going-dot-${x.id}`} title={x.recipient_name} className={`h-3 w-3 rounded-full border-2 border-white ${i ? "-ml-1" : ""}`} style={{ backgroundColor: x.recipient_color }} />)}{goingFriends.length > 4 && <span className="px-1 text-[10px] font-black text-white">+{goingFriends.length - 4}</span>}</span>
            <span className="text-xs font-semibold text-slate-200">{goingFriends.map((x) => x.recipient_name).join(", ")} {goingFriends.length === 1 ? "is" : "are"} going</span></div>; })()}
          <div className="mt-2"><Appreciate profile={profileById.get(m.profile_id ?? "")} testId="mission-detail-profile" /></div>
          {m.has_photo && <MissionPhotoImage missionId={m.id} version={m.updated_at} />}
          {m.description && <p data-testid="mission-detail-briefing" className="mt-2 text-[15px] leading-6 text-slate-200">{m.description}</p>}
          <dl className="mt-4 space-y-3 text-sm">
            {when(m) && <div data-testid="mission-detail-due-time"><dt className={lbl}>{m.is_event ? "When" : "Due"}</dt><dd className="mt-0.5 text-white">{dateLabel(when(m), m.all_day)}{m.end_date && !m.all_day && ` – ${new Date(m.end_date).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`} · <span className="text-white"><Countdown iso={when(m)} /></span></dd>{sched && <dd data-testid="mission-detail-schedule" className="text-slate-300">{sched}</dd>}</div>}
            {money(m.cost) && <div data-testid="mission-detail-cost"><dt className={lbl}>Cost</dt><dd className="mt-0.5 text-white">{money(m.cost)}</dd></div>}
            <div data-testid="mission-detail-location"><dt className={lbl}>Location</dt><dd className="mt-0.5 text-white">{m.location || (m.latitude !== null ? "Pinned on map" : "None")}</dd></div>
            <div className="flex gap-6"><div><dt className={lbl}>Priority</dt><dd data-testid="mission-detail-priority" className="mt-0.5 font-semibold" style={{ color: priorityColor[m.priority] ?? "#ffffff" }}>{priorityLabels[m.priority]}</dd></div><div><dt className={lbl}>Type</dt><dd data-testid="mission-detail-type" className="mt-0.5 text-white">{m.is_event ? "Event" : m.is_deadline ? "Deadline" : "Mission"}</dd></div></div>
            {m.reminder_intervals.length > 0 && m.reminder_channels.length > 0 && <div data-testid="mission-detail-reminders"><dt className={lbl}>Reminders</dt><dd className="mt-0.5 text-white">{m.reminder_channels.map((ch) => (ch === "push" ? "Phone" : "Email")).join(" + ")} · {m.reminder_intervals.length} set</dd></div>}
          </dl>
          {(() => { const mine = sentShares.filter((s) => s.source_mission_id === m.id); return mine.length > 0 && <div data-testid="mission-detail-invites" className="mt-5"><div className="mb-2 font-mono text-[10px] uppercase tracking-[.18em] text-[#9fb3e0]">Shared with · {mine.filter((s) => s.status === "accepted").length} of {mine.length} accepted</div><SentReplies shares={mine} testId="mission-detail-replies" /></div>; })()}
          {m.latitude === null && <div data-testid="mission-detail-unpinned" className="mt-4 rounded-xl bg-[#ffb35c]/15 p-3 text-sm text-[#ffe0b8]">{m.location ? "That address couldn't be found on the map." : "This mission isn't on the map yet."}<div className="mt-2 flex flex-wrap gap-2"><button data-testid="btn-place-on-map" onClick={() => { setPlacingId(m.id); setPanel({ kind: "closed" }); toast("Tap the map where this mission is"); }} className="rounded-lg bg-[#ffb35c] px-3 py-2 text-xs font-bold uppercase text-[#1b1020]">Place on map</button>{userPosition && <button data-testid="btn-place-at-my-location" onClick={() => patchMission.mutate({ id: m.id, changes: { latitude: userPosition[0], longitude: userPosition[1] } })} className="rounded-lg border border-[#ffb35c] px-3 py-2 text-xs font-bold uppercase text-[#ffb35c]">Use my location</button>}</div></div>}
        </div>
        <div className="grid grid-cols-5 gap-1 border-t border-white/10 p-3">
          <button data-testid="mission-detail-show-on-map" disabled={m.latitude === null} onClick={() => { setPanel({ kind: "closed" }); if (m.latitude !== null && m.longitude !== null) flyTo([m.latitude, m.longitude]); }} className="flex flex-col items-center gap-1 py-2 text-[10px] uppercase text-slate-200 disabled:opacity-30"><MapPin size={18} />Map</button>
          <button data-testid="mission-card-complete-checkbox" onClick={() => patchMission.mutate({ id: m.id, changes: { status: m.status === "completed" ? "active" : "completed" } })} className="flex flex-col items-center gap-1 py-2 text-[10px] uppercase text-emerald-300"><Check size={18} />{m.status === "completed" ? "Reopen" : "Done"}</button>
          <button data-testid="mission-card-share-button" onClick={() => { if (friends.length === 0) { toast("Invite a friend first from the Friends tab"); return; } setSharingMissionId(m.id); }} className="flex flex-col items-center gap-1 py-2 text-[10px] uppercase text-[#9fb3e0]"><Send size={18} />Share</button>
          <button data-testid="mission-card-edit-button" onClick={() => { setEditingMissionId(m.id); setMissionDraft(missionToDraft(m)); setShowMissionForm(true); }} className="flex flex-col items-center gap-1 py-2 text-[10px] uppercase text-slate-200"><Pencil size={18} />Edit</button>
          <button data-testid="mission-card-delete-button" onClick={() => { if (window.confirm("Delete this mission?")) removeMission.mutate(m.id); }} className="flex flex-col items-center gap-1 py-2 text-[10px] uppercase text-rose-300"><Trash2 size={18} />Delete</button>
        </div>
      </>; })()}

      {panel.kind === "friends" && <FriendsPanel friends={friends} myName={myName} onOpen={(id) => setViewFriendId(id)} onClose={() => setPanel({ kind: "closed" })} locations={friendLocations} shares={incomingShares} onReview={(id) => setReviewShareId(id)} sent={sentShares} sharesView={sharesView} setSharesView={setSharesView} />}
      {panel.kind === "category-editor" && <CategoryEditor friends={friends} draft={categoryDraft} setDraft={setCategoryDraft} editing={Boolean(editingCategoryId)} pending={saveCategory.isPending} onSave={() => saveCategory.mutate()} onCancel={() => setPanel(editingCategoryId ? { kind: "list", categoryId: editingCategoryId } : { kind: "closed" })} onDelete={editingCategoryId ? () => { if (window.confirm("Delete this category? Its missions stay on your map.")) void apiDelete<void>(`/categories/${editingCategoryId}`).then(() => { refresh(); setPanel({ kind: "closed" }); }).catch(() => toast.error("Couldn't delete")); } : null} />}
    </aside>}

    <div className="vq-safe-top absolute right-3 top-0 z-[1080] flex items-center gap-1.5 pt-3">
      <button data-testid="btn-open-calendar" onClick={() => { setShowCalendar(true); setShowFilters(false); setShowNotifications(false); }} className="grid h-10 w-10 place-items-center rounded-full bg-[#3a4458] text-white shadow-lg transition-transform active:scale-90" title="Calendar"><CalendarDays size={17} /></button>
      <button data-testid="btn-map-filters" onClick={() => setShowFilters((v) => !v)} className={`relative grid h-10 w-10 place-items-center rounded-full shadow-lg transition-transform active:scale-90 ${filtersActive ? "bg-[#ff2a85] text-[#1b1020]" : "bg-[#3a4458] text-white"}`} title="Filter map"><SlidersHorizontal size={17} /></button>
      <button data-testid="notification-radar-badge" onClick={() => setShowNotifications((v) => !v)} className="relative grid h-10 w-10 place-items-center rounded-full bg-[#3a4458] text-white shadow-lg transition-transform active:scale-90"><Bell size={17} />{unreadCount > 0 && <span data-testid="notification-unread-count" className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-[#ff2a85] px-1 font-mono text-[10px] text-black">{unreadCount}</span>}</button>
      <div data-testid="auth-user-profile-badge" className="grid h-10 w-10 place-items-center rounded-full bg-[#3a4458] shadow-lg"><UserButton /></div>
    </div>
    {showFilters && <div data-testid="map-filter-menu" className="vq-pop absolute right-3 top-[4.5rem] z-[1200] w-[min(300px,calc(100vw-5.5rem))] rounded-2xl bg-[#46526e] p-4 shadow-2xl"><div className={lbl}>Show on map</div><div className="mt-2 flex flex-wrap gap-2">{timeFilters.map((f) => <button key={f.value} data-testid={`filter-time-${f.value}`} onClick={() => setTimeFilter(f.value)} className={`rounded-full px-3 py-1.5 text-sm font-semibold ${timeFilter === f.value ? "bg-white text-[#2f3850]" : "bg-white/10 text-slate-100"}`}>{f.label}</button>)}</div><div className={`${lbl} mt-4`}>Priority</div><div className="mt-2 flex flex-wrap gap-2">{(["all", "low", "medium", "high", "critical"] as const).map((p) => <button key={p} data-testid={`filter-priority-${p}`} onClick={() => setPriorityFilter(p)} className={`rounded-full px-3 py-1.5 text-sm font-semibold ${priorityFilter === p ? "bg-white text-[#2f3850]" : "bg-white/10 text-slate-100"}`}>{p === "all" ? "Any" : priorityLabels[p]}</button>)}</div><p data-testid="filter-count" className="mt-3 text-xs text-slate-300">{mapMissions.length} of {missions.length} on the map{timeFilter !== "all" && " (events only)"}</p></div>}
    {showNotifications && <div data-testid="notification-drawer" className="vq-pop absolute right-3 top-[4.5rem] z-[1200] max-h-[65dvh] w-[min(360px,calc(100vw-5.5rem))] overflow-y-auto rounded-2xl bg-[#46526e] p-3 shadow-2xl"><div className="mb-2 flex items-center justify-between"><h2 className="font-heading text-sm font-bold uppercase tracking-wider">Messages</h2><button data-testid="notification-drawer-close" onClick={() => setShowNotifications(false)} className="p-1 text-slate-300"><X size={16} /></button></div>
      {pushSupported() && (pushConfig?.subscribed ? <button data-testid="btn-test-push" onClick={() => void apiPost<{ sent: number }>("/push/test").then((r) => toast(r.sent ? "Test pop-up sent to your phone" : "No device reached — turn pop-ups on again"))} className="mb-2 w-full rounded-xl bg-white/10 py-2 text-xs font-bold uppercase text-slate-100">Send me a test pop-up</button> : <button data-testid="btn-enable-push" onClick={() => void turnOnPush()} className="mb-2 w-full rounded-xl bg-[#ff2a85] py-2.5 text-xs font-bold uppercase text-[#1b1020]">📱 Turn on phone pop-ups</button>)}
      {!pushSupported() && <p data-testid="push-unsupported" className="mb-2 rounded-xl bg-white/10 p-2 text-xs text-slate-200">For phone pop-ups on iPhone: Share → Add to Home Screen, then open ViceQuest from your home screen.</p>}
      {notifications.length === 0 ? <p data-testid="notification-empty-state" className="py-4 text-sm text-slate-300">Nothing yet.</p> : notifications.map((n) => <div key={n.id} data-testid={`notification-item-${n.id}`} className="mb-2 rounded-xl border-l-2 border-[#ff2a85] bg-white/10 p-3"><div className="text-xs font-bold uppercase">{n.title}</div><p className="mt-1 text-sm text-slate-100">{n.message}</p>{n.share_id && incomingShares.some((s) => s.id === n.share_id) && <button data-testid={`notification-review-${n.id}`} onClick={() => { setShowNotifications(false); setReviewShareId(n.share_id); }} className="mt-2 rounded-full bg-white px-3 py-1 text-[10px] font-bold uppercase text-[#2f3850]">Review</button>}<span className="mt-1 block font-mono text-[9px] uppercase text-slate-400">{n.delivery_channel === "email" ? "Emailed" : n.delivery_channel === "push" ? "Phone pop-up" : "In app"}</span></div>)}</div>}

    {placingId && <div data-testid="placing-banner" className="vq-safe-top absolute left-1/2 top-3 z-[1080] flex -translate-x-1/2 items-center gap-3 rounded-full bg-[#ffb35c] px-4 py-2 text-sm font-bold text-[#1b1020] shadow-lg">Tap the map to place it <button data-testid="placing-cancel" onClick={() => setPlacingId(null)}><X size={16} /></button></div>}

    {tapPoint && <div data-testid="map-tap-chooser" className="vq-pop absolute bottom-0 left-[calc(4rem+0.75rem)] right-[4.75rem] z-[1070] mb-4 max-w-md rounded-2xl bg-[#46526e]/95 p-4 shadow-2xl backdrop-blur">
      <p data-testid="map-tap-address" className="truncate text-sm text-slate-200">{tapPoint.address || "Dropped pin"}</p>
      {tapPoint.naming === null ? <div className="mt-3 grid grid-cols-2 gap-2"><button data-testid="btn-tap-new-mission" onClick={() => openNewMission(tapPoint.point, null, tapPoint.address)} className="flex items-center justify-center gap-1.5 rounded-xl bg-[#ff2a85] py-3 text-sm font-bold uppercase text-[#1b1020]"><Plus size={15} /> Mission</button><button data-testid="btn-tap-save-place" onClick={() => { setPlaceHidden([]); setTapPoint({ ...tapPoint, naming: "" }); }} className="flex items-center justify-center gap-1.5 rounded-xl bg-white py-3 text-sm font-bold uppercase text-[#2f3850]"><Bookmark size={15} /> Save place</button></div>
        : <div className="mt-3 flex gap-2"><input data-testid="input-place-name" autoFocus value={tapPoint.naming} onChange={(e) => setTapPoint({ ...tapPoint, naming: e.target.value })} placeholder="Name it (e.g. Home)" className="h-12 min-w-0 flex-1 rounded-xl bg-white/10 px-3 text-base text-white outline-none" /><button data-testid="btn-confirm-save-place" disabled={!tapPoint.naming.trim() || savePlace.isPending} onClick={() => savePlace.mutate({ name: (tapPoint.naming ?? "").trim(), address: tapPoint.address, latitude: tapPoint.point[0], longitude: tapPoint.point[1], hidden_from: placeHidden })} className="grid w-12 shrink-0 place-items-center rounded-xl bg-white text-[#2f3850] disabled:opacity-40"><Check size={18} /></button></div>}
      {tapPoint.naming !== null && <div className="mt-2"><HideFromFriends friends={friends} value={placeHidden} onChange={setPlaceHidden} testId="place-hide-from-friends" /></div>}
    </div>}

    {selectedPlace && <div data-testid="map-place-card" className="vq-pop absolute bottom-0 left-[calc(4rem+0.75rem)] right-[4.75rem] z-[1070] mb-4 max-w-md rounded-2xl border-t-4 border-white bg-[#3a4458]/95 p-4 shadow-2xl backdrop-blur"><div className="flex items-start gap-3"><span className="vq-place shrink-0" style={{ width: 36, height: 36, background: selectedPlace.color }}><Bookmark size={16} fill="currentColor" /></span><div className="min-w-0 flex-1"><h3 data-testid="map-place-card-title" className="font-heading text-lg font-black uppercase">{selectedPlace.name}</h3>{selectedPlace.address && <p className="truncate text-sm text-slate-300">{selectedPlace.address}</p>}</div><button data-testid="map-place-card-close" onClick={() => setSelectedPlaceId(null)} className="p-1 text-slate-300"><X size={18} /></button></div><div className="mt-3"><ColorPicker testId="place-color-picker" square swatchSize={24} value={selectedPlace.color} onChange={(color) => void apiPatch<Place>(`/places/${selectedPlace.id}`, { color }).then(refresh)} /></div><div className="mt-3"><HideFromFriends friends={friends} value={selectedPlace.hidden_from ?? []} onChange={(hidden_from) => void apiPatch<Place>(`/places/${selectedPlace.id}`, { hidden_from }).then(refresh)} testId="place-card-hide-from-friends" /></div><div className="mt-3 flex gap-2"><button data-testid="btn-place-new-mission" onClick={() => openNewMission([selectedPlace.latitude, selectedPlace.longitude], null, selectedPlace.address || selectedPlace.name, selectedPlace.id)} className="flex-1 rounded-xl bg-[#ff2a85] py-2.5 text-sm font-bold uppercase text-[#1b1020]">Mission here</button><button data-testid="btn-delete-place" onClick={() => { if (window.confirm(`Remove saved place “${selectedPlace.name}”?`)) void apiDelete<void>(`/places/${selectedPlace.id}`).then(() => { setSelectedPlaceId(null); refresh(); }); }} className="rounded-xl bg-white/10 px-4 text-rose-300"><Trash2 size={16} /></button></div></div>}

    {selectedMission && panel.kind === "closed" && (() => { const m = selectedMission; const c = categoryById.get(m.category_id ?? ""); return <div data-testid="map-mission-card" className="vq-pop absolute bottom-0 left-[calc(4rem+0.75rem)] right-[4.75rem] z-[1070] mb-4 max-w-md overflow-hidden rounded-2xl border-t-4 bg-[#3a4458]/95 shadow-2xl backdrop-blur" style={{ borderTopColor: c?.color ?? "#ff2a85" }}><div className="flex gap-3 p-4"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-white" style={{ backgroundColor: c?.color ?? "#ff2a85" }}><CategoryGlyph category={c} size={20} /></span><div className="min-w-0 flex-1"><h3 data-testid="map-mission-card-title" className="font-heading text-lg font-black uppercase leading-tight">{m.title}</h3><Appreciate profile={profileById.get(m.profile_id ?? "")} testId="map-mission-card-profile" />{m.description && <p className="mt-1 line-clamp-2 text-sm text-slate-200">{m.description}</p>}<div className="mt-1.5 flex flex-wrap gap-x-3 font-mono text-[10px] uppercase text-slate-300">{money(m.cost) && <span>{money(m.cost)}</span>}{when(m) && <span className="text-white">{dateLabel(when(m), m.all_day)}</span>}{priorityColor[m.priority] && <span style={{ color: priorityColor[m.priority] ?? undefined }}>{priorityLabels[m.priority]}</span>}</div></div><button data-testid="map-mission-card-close" onClick={() => setSelectedId(null)} className="self-start p-1 text-slate-300"><X size={18} /></button></div><button data-testid="map-mission-card-details" onClick={() => openMission(m)} className="flex w-full items-center justify-center gap-1 border-t border-white/10 py-2.5 font-mono text-[11px] uppercase tracking-wider text-slate-100">Details <ChevronRight size={14} /></button></div>; })()}

    <div className="vq-safe-bottom absolute bottom-0 right-3 z-[1080] flex flex-col items-end gap-3 pb-4">
      <button data-testid="btn-recenter-my-location" onClick={() => (userPosition ? flyTo(userPosition) : toast(locationStatus))} title={locationStatus} className={`grid h-12 w-12 place-items-center rounded-full bg-white shadow-lg ${userPosition ? "text-[#1d9bf0]" : "text-slate-400"}`}><LocateFixed size={20} /></button>
      <button data-testid="btn-open-poster-scanner" onClick={() => { setScanResult(null); setShowScanner(true); }} title="Scan a poster" className="grid h-12 w-12 place-items-center rounded-full bg-[#3a4458] text-cyan-300 shadow-lg"><ImagePlus size={20} /></button>
      <button data-testid="btn-open-create-mission" onClick={() => openNewMission(null, panel.kind === "list" ? panel.categoryId : null)} title="New mission" className="grid h-16 w-16 place-items-center rounded-full bg-[#ff2a85] text-[#1b1020] shadow-[0_8px_24px_rgba(255,42,133,.45)] active:scale-95"><Plus size={28} /></button>
    </div>
    <span data-testid="map-location-status" className="sr-only">{locationStatus}</span>

    {showMissionForm && <MissionForm draft={missionDraft} setDraft={setMissionDraft} categories={categories} profiles={profiles} places={places} email={user?.primaryEmailAddress?.emailAddress ?? "your account email"} editing={Boolean(editingMissionId)} editingId={editingMissionId} friends={friends} pending={saveMission.isPending} pushReady={Boolean(pushConfig?.subscribed)} onClose={() => setShowMissionForm(false)} onSave={() => saveMission.mutate(missionDraft)} onOpenScanner={() => setShowScanner(true)} />}

    {viewFriendId && friends.some((f) => f.id === viewFriendId) && <FriendView friends={friends} myName={myName} friendId={viewFriendId} live={friendLocations.find((l) => l.friend_id === viewFriendId)} onClose={() => setViewFriendId(null)} onEditSettings={() => { const f = friends.find((x) => x.id === viewFriendId); if (f) setFriendSetup(f); }} />}
    {sharingMissionId && missions.some((m) => m.id === sharingMissionId) && <ShareComposer friends={friends} myName={myName} mission={missions.find((m) => m.id === sharingMissionId)} onClose={() => setSharingMissionId(null)} />}
    {reviewShareId && incomingShares.some((s) => s.id === reviewShareId) && <ShareReview key={reviewShareId} share={incomingShares.find((s) => s.id === reviewShareId) as IncomingShare} categories={categories} onClose={() => setReviewShareId(null)} onAccepted={(id) => setSelectedId(id)} />}
    {friendSetup && <FriendSettingsModal key={friendSetup.id} friend={friendSetup} onRemoved={() => setViewFriendId(null)} onClose={() => { setSetupSeen((s) => [...s, friendSetup.id]); setFriendSetup(null); }} />}
    {showCalendar && <CalendarView categories={categories} onClose={() => setShowCalendar(false)} onNewOnDay={(day) => openNewMission(null, null, "", "", day)} onOpenMission={(id) => { const m = missions.find((x) => x.id === id); if (m) { setShowCalendar(false); openMission(m, "upcoming"); } }} />}
    {showScanner && <div data-testid="modal-poster-scanner" className="fixed inset-0 z-[1300] flex items-end justify-center bg-black/50 sm:items-center"><div className="vq-safe-bottom vq-pop w-full max-w-lg rounded-t-[28px] bg-[#46526e] p-5 sm:rounded-[28px]"><div className="mb-4 flex items-start justify-between"><h2 data-testid="scanner-title" className="font-heading text-2xl font-black uppercase">Scan a poster</h2><button data-testid="scanner-close" onClick={() => setShowScanner(false)} className="p-1 text-slate-300"><X size={20} /></button></div><p className="text-sm text-slate-200">Take a photo or pick a screenshot. The title, date, time, place and price get filled in for you.</p><input data-testid="poster-file-input" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setScanFile(e.target.files?.[0] ?? null)} className="mt-4 block w-full text-sm text-slate-200 file:mr-3 file:rounded-full file:border-0 file:bg-cyan-300 file:px-4 file:py-2 file:font-bold file:text-[#1b1020]" />{scanResult && <div data-testid="scanner-result-preview" className="mt-4 rounded-2xl bg-white/10 p-3"><div className="font-bold">{scanResult.title || "Untitled event"}</div><p className="text-sm text-slate-300">{[scanResult.event_type, scanResult.location, scanResult.date, [scanResult.start_time, scanResult.end_time].filter(Boolean).join("–"), money(scanResult.cost)].filter(Boolean).join(" · ")}</p></div>}<div className="mt-5 flex gap-2"><button data-testid="btn-start-ocr-scan" disabled={!scanFile || scanPoster.isPending} onClick={() => scanFile && scanPoster.mutate(scanFile)} className="flex-1 rounded-2xl bg-cyan-300 py-3 font-bold uppercase text-[#1b1020] disabled:opacity-40">{scanPoster.isPending ? "Reading…" : "Read poster"}</button>{scanResult && <button data-testid="btn-import-scanned-mission" onClick={() => { setShowScanner(false); setShowMissionForm(true); }} className="flex-1 rounded-2xl bg-[#ff2a85] py-3 font-bold uppercase text-[#1b1020]">Use it</button>}</div></div></div>}
  </main>;
}
