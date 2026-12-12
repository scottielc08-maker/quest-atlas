import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { UserButton, useAuth, useUser } from "@clerk/react";
import { Activity, ArrowLeft, Bell, Bookmark, Check, ChevronRight, Heart, ImagePlus, LocateFixed, MapPin, Pencil, Plus, Radar, Search, SlidersHorizontal, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { apiDelete, apiGet, apiPatch, apiPost } from "@/lib/api";
import { enablePush, pushSupported } from "@/lib/push";
import MissionMap, { type LatLng } from "@/components/MissionMap";
import MissionForm, { draftToPayload, emptyDraft, missionToDraft, type MissionDraft } from "@/components/MissionForm";
import CategoryEditor, { emptyCategory, type CategoryDraft } from "@/components/CategoryEditor";
import StatsPanel, { useStatTimers } from "@/components/StatsPanel";
import { CategoryGlyph, Glyph } from "@/components/categoryIcons";
import type { Category, Mission, Notification, Place, PosterExtraction, Priority, Profile, PushConfig, Stat } from "@/lib/types";

type Panel = { kind: "closed" } | { kind: "list"; categoryId: string | null } | { kind: "upcoming" } | { kind: "stats" } | { kind: "mission"; missionId: string; back: "list" | "upcoming" } | { kind: "category-editor" };
type TimeFilter = "all" | "30d" | "3d" | "today";
const DAY = 86400000;
const UPCOMING_COLOR = "#b06bff";
const timeFilters: Array<{ value: TimeFilter; label: string }> = [{ value: "all", label: "Everything" }, { value: "30d", label: "Next 30 days" }, { value: "3d", label: "Next 3 days" }, { value: "today", label: "Today" }];
const priorityLabels: Record<Priority, string> = { low: "Chill", medium: "Normal", high: "High", critical: "Critical" };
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

  const on = Boolean(isSignedIn);
  const categories = useQuery({ queryKey: ["categories"], queryFn: () => apiGet<Category[]>("/categories"), enabled: on }).data ?? [];
  const missionsData = useQuery({ queryKey: ["missions"], queryFn: () => apiGet<Mission[]>("/missions"), enabled: on }).data;
  const profiles = useQuery({ queryKey: ["profiles"], queryFn: () => apiGet<Profile[]>("/profiles"), enabled: on }).data ?? [];
  const places = useQuery({ queryKey: ["places"], queryFn: () => apiGet<Place[]>("/places"), enabled: on }).data ?? [];
  const statsData = useQuery({ queryKey: ["stats"], queryFn: () => apiGet<Stat[]>("/stats"), enabled: on }).data;
  const pushConfig = useQuery({ queryKey: ["push"], queryFn: () => apiGet<PushConfig>("/push/config"), enabled: on }).data;
  const notifications = useQuery({ queryKey: ["notifications"], queryFn: () => apiGet<Notification[]>("/notifications"), enabled: on, refetchInterval: 60000 }).data ?? [];
  const missions = useMemo(() => missionsData ?? [], [missionsData]);
  const stats = useMemo(() => statsData ?? [], [statsData]);
  useStatTimers(stats);
  const categoryById = useMemo(() => new globalThis.Map(categories.map((c) => [c.id, c])), [categories]);
  const profileById = useMemo(() => new globalThis.Map(profiles.map((p) => [p.id, p])), [profiles]);
  const mapMissions = useMemo(() => missions.filter((m) => (priorityFilter === "all" || m.priority === priorityFilter) && inWindow(m, timeFilter)), [missions, priorityFilter, timeFilter]);
  const upcoming = useMemo(() => missions.filter((m) => m.status !== "completed" && m.include_in_upcoming && inWindow(m, "30d")).sort((a, b) => new Date(when(a) ?? 0).getTime() - new Date(when(b) ?? 0).getTime()), [missions]);
  const unreadCount = notifications.filter((n) => !n.read).length;
  const filtersActive = timeFilter !== "all" || priorityFilter !== "all";

  useEffect(() => {
    if (!isSignedIn) return;
    if (!("geolocation" in navigator)) { setLocationStatus("Location unsupported on this device"); return; }
    const id = navigator.geolocation.watchPosition((pos) => { setUserPosition([pos.coords.latitude, pos.coords.longitude]); setLocationStatus("Location on"); }, (err) => setLocationStatus(err.code === 1 ? "Location blocked — allow it in settings" : "Location unavailable"), { enableHighAccuracy: true, maximumAge: 30000, timeout: 15000 });
    return () => navigator.geolocation.clearWatch(id);
  }, [isSignedIn]);

  const flyTo = useCallback((point: LatLng) => setFocus({ point, key: Date.now() }), []);
  const refresh = () => ["missions", "notifications", "categories", "places", "profiles"].forEach((key) => void queryClient.invalidateQueries({ queryKey: [key] }));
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
  const savePlace = useMutation({ mutationFn: (body: { name: string; address: string; latitude: number; longitude: number }) => apiPost<Place>("/places", body), onSuccess: () => { setTapPoint(null); refresh(); toast.success("Place saved"); }, onError: () => toast.error("Couldn't save place") });
  const saveCategory = useMutation({ mutationFn: () => (editingCategoryId ? apiPatch<Category>(`/categories/${editingCategoryId}`, categoryDraft) : apiPost<Category>("/categories", categoryDraft)), onSuccess: (c) => { refresh(); setPanel({ kind: "list", categoryId: c.id }); toast.success("Category saved"); }, onError: () => toast.error("Category could not be saved") });
  const scanPoster = useMutation({ mutationFn: async (file: File) => { const body = new FormData(); body.append("image", file); return apiPost<PosterExtraction>("/scanner/extract", body); }, onSuccess: (r) => { setScanResult(r); const at = r.due_date ? new Date(r.due_date) : null; const pad = (n: number) => String(n).padStart(2, "0"); setMissionDraft((cur) => ({ ...cur, title: r.title || cur.title, description: [r.event_type, r.description].filter(Boolean).join(" — "), location: r.location || cur.location, latitude: r.location ? null : cur.latitude, longitude: r.location ? null : cur.longitude, date: at ? `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}` : cur.date, start_time: at ? `${pad(at.getHours())}:${pad(at.getMinutes())}` : cur.start_time, cost: r.cost !== null && r.cost !== undefined ? String(r.cost) : cur.cost })); toast.success("Poster read — review and save"); }, onError: () => toast.error("Couldn't read that poster") });

  if (!isLoaded) return <main className="grid min-h-dvh place-items-center bg-[#08070d] text-pink-300"><p data-testid="app-loading-message" className="font-mono text-xs uppercase tracking-[.25em]">Loading…</p></main>;
  if (!isSignedIn) return <Landing onSignIn={() => navigate("/sign-in")} />;

  const reverse = async (lat: number, lng: number) => { try { return (await apiGet<{ location: string }>(`/geocode/reverse?latitude=${lat}&longitude=${lng}`)).location.split(",").slice(0, 3).join(","); } catch { return ""; } };
  const openNewMission = (point: LatLng | null = null, categoryId?: string | null, address = "", placeId = "") => {
    setEditingMissionId(null); setScanResult(null); setTapPoint(null); setSelectedPlaceId(null);
    setMissionDraft({ ...emptyDraft, category_id: categoryId ?? "", latitude: point?.[0] ?? null, longitude: point?.[1] ?? null, location: address, place_id: placeId });
    setShowMissionForm(true);
    if (point && !address) void reverse(point[0], point[1]).then((loc) => setMissionDraft((cur) => (cur.latitude === point[0] && !cur.location ? { ...cur, location: loc } : cur)));
  };
  const openMission = (m: Mission, back: "list" | "upcoming" = "list") => { setSelectedId(m.id); setPanel({ kind: "mission", missionId: m.id, back }); if (m.latitude !== null && m.longitude !== null) flyTo([m.latitude, m.longitude]); };
  const openCategoryEditor = (c: Category | null) => { setEditingCategoryId(c?.id ?? null); setCategoryDraft(c ? { name: c.name, color: c.color, icon: c.icon, custom_icon: c.custom_icon } : emptyCategory); setPanel({ kind: "category-editor" }); };
  const closeOverlays = () => { setPanel({ kind: "closed" }); setSelectedId(null); setSelectedPlaceId(null); setTapPoint(null); setShowFilters(false); };
  const handleMapClick = (lat: number, lng: number) => {
    if (placingId) { patchMission.mutate({ id: placingId, changes: { latitude: lat, longitude: lng } }); setPlacingId(null); toast.success("Mission placed"); return; }
    if (panel.kind !== "closed" || selectedId || selectedPlaceId || tapPoint || showFilters) { closeOverlays(); return; }
    setTapPoint({ point: [lat, lng], address: "", naming: null });
    void reverse(lat, lng).then((address) => setTapPoint((cur) => (cur && cur.point[0] === lat ? { ...cur, address } : cur)));
  };
  const turnOnPush = async () => { try { await enablePush(); void queryClient.invalidateQueries({ queryKey: ["push"] }); toast.success("Phone pop-ups are on"); } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't turn on notifications"); } };
  const railBtn = (active: boolean) => `grid h-12 w-12 shrink-0 place-items-center rounded-xl text-white transition-transform active:scale-95 ${active ? "ring-2 ring-white" : ""}`;
  const togglePanel = (next: Panel) => setPanel(JSON.stringify(panel) === JSON.stringify(next) ? { kind: "closed" } : next);
  const selectedMission = missions.find((m) => m.id === selectedId) ?? null;
  const selectedPlace = places.find((p) => p.id === selectedPlaceId) ?? null;
  const panelMission = panel.kind === "mission" ? missions.find((m) => m.id === panel.missionId) ?? null : null;

  const Row = ({ m, back }: { m: Mission; back: "list" | "upcoming" }) => { const c = categoryById.get(m.category_id ?? ""); return <li><button data-testid={`mission-row-${m.id}`} onClick={() => openMission(m, back)} className="flex w-full items-center gap-3 border-b border-white/10 px-4 py-3 text-left active:bg-white/10"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-white" style={{ backgroundColor: c?.color ?? "#ff2a85" }}><CategoryGlyph category={c} size={15} /></span><span className="min-w-0 flex-1"><span data-testid={`mission-row-title-${m.id}`} className={`block truncate text-[15px] font-semibold ${m.status === "completed" ? "text-slate-500 line-through" : "text-white"}`}>{m.title}</span><span className="mt-0.5 flex flex-wrap gap-x-3 font-mono text-[10px] uppercase tracking-wide text-slate-300">{money(m.cost) && <span data-testid={`mission-row-cost-${m.id}`}>{money(m.cost)}</span>}{when(m) && <span data-testid={`mission-row-due-${m.id}`} className="text-[#ffc27a]">{dateLabel(when(m), m.all_day)}</span>}</span><Appreciate profile={profileById.get(m.profile_id ?? "")} testId={`mission-row-profile-${m.id}`} /></span><ChevronRight size={16} className="shrink-0 text-slate-400" /></button></li>; };

  return <main data-testid="vicequest-app" className="fixed inset-0 overflow-hidden bg-[#c4c9c4] text-zinc-100">
    <div className="absolute inset-0 left-16"><MissionMap missions={mapMissions} places={places} categories={categories} selectedId={selectedId} userPosition={userPosition} focus={focus} onSelect={(id) => { setSelectedId(id); setSelectedPlaceId(null); setTapPoint(null); setPanel({ kind: "closed" }); }} onSelectPlace={(id) => { setSelectedPlaceId(id); setSelectedId(null); setTapPoint(null); setPanel({ kind: "closed" }); }} onMapClick={handleMapClick} /></div>

    <nav data-testid="category-rail" className="vq-safe-top vq-safe-bottom absolute inset-y-0 left-0 z-[1100] flex w-16 flex-col items-center gap-2 overflow-y-auto border-r border-white/10 bg-[#3a4458] py-3">
      <div data-testid="logo-brand-mark" className="mb-1 grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-[#ff2a85] text-[#ff2a85]"><Radar size={20} /></div>
      <button data-testid="category-rail-all" title="All missions" onClick={() => togglePanel({ kind: "list", categoryId: null })} className={`${railBtn(panel.kind === "list" && panel.categoryId === null)} bg-[#4d5872]`}><Glyph name="compass" size={20} /></button>
      <button data-testid="category-rail-upcoming" title="Upcoming events" onClick={() => togglePanel({ kind: "upcoming" })} className={railBtn(panel.kind === "upcoming")} style={{ backgroundColor: UPCOMING_COLOR }}><Glyph name="disco" size={24} /></button>
      <button data-testid="category-rail-stats" title="Stats" onClick={() => togglePanel({ kind: "stats" })} className={`${railBtn(panel.kind === "stats")} bg-[#1b1920] text-[#b79cff]`}><Activity size={22} strokeWidth={2.6} /></button>
      <div className="my-1 h-px w-8 shrink-0 bg-white/15" />
      {categories.map((c) => <button key={c.id} data-testid={`category-rail-item-${c.id}`} title={c.name} onClick={() => togglePanel({ kind: "list", categoryId: c.id })} className={railBtn(panel.kind === "list" && panel.categoryId === c.id)} style={{ backgroundColor: c.color }}><CategoryGlyph category={c} size={22} /></button>)}
      <button data-testid="btn-create-category" title="Add category" onClick={() => openCategoryEditor(null)} className="mt-1 grid h-12 w-12 shrink-0 place-items-center rounded-xl border-2 border-dashed border-white/30 text-slate-200"><Plus size={20} /></button>
    </nav>

    {panel.kind !== "closed" && <aside data-testid="category-drawer" className="vq-safe-top vq-safe-bottom vq-slide absolute inset-y-0 left-16 z-[1090] flex w-[min(340px,calc(100vw-4rem))] flex-col bg-[#46526e]/[.97] shadow-[16px_0_40px_rgba(0,0,0,.3)] backdrop-blur-xl">
      {panel.kind === "list" && (() => { const c = panel.categoryId ? categoryById.get(panel.categoryId) : undefined; const rows = missions.filter((m) => (panel.categoryId === null || m.category_id === panel.categoryId) && m.title.toLowerCase().includes(search.toLowerCase())); return <>
        <div className="flex items-start justify-between gap-2 px-4 pb-3 pt-4"><div className="min-w-0"><div className="font-mono text-[10px] uppercase tracking-[.18em]" style={{ color: c?.color ?? "#ffc27a" }}>{c ? "Category" : "Everything"}</div><h2 data-testid="category-drawer-title" className="truncate font-heading text-3xl font-black uppercase leading-tight">{c?.name ?? "All missions"}</h2></div><button data-testid="category-drawer-close" onClick={() => setPanel({ kind: "closed" })} className="p-2 text-slate-300"><X size={20} /></button></div>
        <div className="px-4 pb-3"><label className="relative block"><Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={15} /><input data-testid="input-search-missions" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search" className="h-10 w-full rounded-xl bg-white/10 pl-9 pr-3 text-sm text-white outline-none" /></label></div>
        <ul data-testid="mission-list" className="flex-1 overflow-y-auto border-t border-white/10">{rows.map((m) => <Row key={m.id} m={m} back="list" />)}{rows.length === 0 && <li data-testid="empty-mission-state" className="px-4 py-8 text-center text-sm text-slate-300">No missions here yet.</li>}</ul>
        <div className="flex gap-2 border-t border-white/10 p-3"><button data-testid="btn-new-mission-in-category" onClick={() => openNewMission(null, panel.categoryId)} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#ff2a85] py-3 font-heading text-sm font-bold uppercase text-[#1b1020]"><Plus size={16} /> New mission</button>{c && <button data-testid={`category-edit-${c.id}`} onClick={() => openCategoryEditor(c)} className="rounded-xl bg-white/10 px-3 text-slate-200" title="Edit category"><Pencil size={16} /></button>}</div>
      </>; })()}

      {panel.kind === "upcoming" && <>
        <div className="flex items-start justify-between gap-2 px-4 pb-3 pt-4"><div><div className="font-mono text-[10px] uppercase tracking-[.18em]" style={{ color: UPCOMING_COLOR }}>Next 30 days</div><h2 data-testid="upcoming-title" className="font-heading text-3xl font-black uppercase leading-tight">Upcoming</h2></div><div className="flex items-center"><button data-testid="btn-edit-upcoming" onClick={() => setEditUpcoming((v) => !v)} className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold uppercase text-slate-100">{editUpcoming ? "Done" : "Edit"}</button><button data-testid="upcoming-close" onClick={() => setPanel({ kind: "closed" })} className="p-2 text-slate-300"><X size={20} /></button></div></div>
        {editUpcoming ? <ul data-testid="upcoming-edit-list" className="flex-1 overflow-y-auto border-t border-white/10">{missions.filter((m) => m.is_event).map((m) => <li key={m.id}><label className="flex items-center gap-3 border-b border-white/10 px-4 py-3"><input data-testid={`upcoming-toggle-${m.id}`} type="checkbox" checked={m.include_in_upcoming} onChange={(e) => patchMission.mutate({ id: m.id, changes: { include_in_upcoming: e.target.checked } })} className="h-5 w-5 accent-[#b06bff]" /><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{m.title}</span><span className="font-mono text-[10px] uppercase text-slate-300">{dateLabel(when(m), m.all_day) ?? "No upcoming date"}</span></span></label></li>)}</ul>
          : <ul data-testid="upcoming-list" className="flex-1 overflow-y-auto border-t border-white/10">{upcoming.map((m) => <Row key={m.id} m={m} back="upcoming" />)}{upcoming.length === 0 && <li data-testid="upcoming-empty" className="px-4 py-8 text-center text-sm text-slate-300">Nothing in the next 30 days.</li>}</ul>}
      </>}

      {panel.kind === "stats" && <StatsPanel stats={stats} onClose={() => setPanel({ kind: "closed" })} />}

      {panel.kind === "mission" && panelMission && (() => { const m = panelMission; const c = categoryById.get(m.category_id ?? ""); const sched = scheduleLabel(m); return <>
        <div className="flex items-center justify-between px-2 pt-3"><button data-testid="mission-detail-back" onClick={() => setPanel(panel.back === "upcoming" ? { kind: "upcoming" } : { kind: "list", categoryId: m.category_id })} className="flex items-center gap-1 p-2 font-mono text-[11px] uppercase tracking-wider text-slate-200"><ArrowLeft size={16} /> {panel.back === "upcoming" ? "Upcoming" : c?.name ?? "Missions"}</button><button data-testid="mission-detail-close" onClick={() => setPanel({ kind: "closed" })} className="p-2 text-slate-300"><X size={20} /></button></div>
        <div data-testid="mission-detail-hud-panel" className="flex-1 overflow-y-auto px-4 pb-4">
          <div className="mt-2 h-1 rounded" style={{ backgroundColor: c?.color ?? "#ff2a85" }} />
          <h2 data-testid="mission-detail-title" className="mt-3 font-heading text-2xl font-black uppercase leading-tight">{m.title}</h2>
          <div className="mt-2"><Appreciate profile={profileById.get(m.profile_id ?? "")} testId="mission-detail-profile" /></div>
          {m.description && <p data-testid="mission-detail-briefing" className="mt-2 text-[15px] leading-6 text-slate-200">{m.description}</p>}
          <dl className="mt-4 space-y-3 text-sm">
            {when(m) && <div data-testid="mission-detail-due-time"><dt className={lbl}>{m.is_event ? "When" : "Due"}</dt><dd className="mt-0.5 text-white">{dateLabel(when(m), m.all_day)}{m.end_date && !m.all_day && ` – ${new Date(m.end_date).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`} · <span className="text-[#ffc27a]"><Countdown iso={when(m)} /></span></dd>{sched && <dd data-testid="mission-detail-schedule" className="text-slate-300">{sched}</dd>}</div>}
            {money(m.cost) && <div data-testid="mission-detail-cost"><dt className={lbl}>Cost</dt><dd className="mt-0.5 text-white">{money(m.cost)}</dd></div>}
            <div data-testid="mission-detail-location"><dt className={lbl}>Location</dt><dd className="mt-0.5 text-white">{m.location || (m.latitude !== null ? "Pinned on map" : "None")}</dd></div>
            <div className="flex gap-6"><div><dt className={lbl}>Priority</dt><dd data-testid="mission-detail-priority" className="mt-0.5 text-white">{priorityLabels[m.priority]}</dd></div><div><dt className={lbl}>Type</dt><dd data-testid="mission-detail-type" className="mt-0.5 text-white">{m.is_event ? "Event" : "Mission"}</dd></div></div>
            {m.reminder_intervals.length > 0 && m.reminder_channels.length > 0 && <div data-testid="mission-detail-reminders"><dt className={lbl}>Reminders</dt><dd className="mt-0.5 text-white">{m.reminder_channels.map((ch) => (ch === "push" ? "Phone" : "Email")).join(" + ")} · {m.reminder_intervals.length} set</dd></div>}
          </dl>
          {m.latitude === null && <div data-testid="mission-detail-unpinned" className="mt-4 rounded-xl bg-[#ffb35c]/15 p-3 text-sm text-[#ffe0b8]">{m.location ? "That address couldn't be found on the map." : "This mission isn't on the map yet."}<div className="mt-2 flex flex-wrap gap-2"><button data-testid="btn-place-on-map" onClick={() => { setPlacingId(m.id); setPanel({ kind: "closed" }); toast("Tap the map where this mission is"); }} className="rounded-lg bg-[#ffb35c] px-3 py-2 text-xs font-bold uppercase text-[#1b1020]">Place on map</button>{userPosition && <button data-testid="btn-place-at-my-location" onClick={() => patchMission.mutate({ id: m.id, changes: { latitude: userPosition[0], longitude: userPosition[1] } })} className="rounded-lg border border-[#ffb35c] px-3 py-2 text-xs font-bold uppercase text-[#ffb35c]">Use my location</button>}</div></div>}
        </div>
        <div className="grid grid-cols-4 gap-2 border-t border-white/10 p-3">
          <button data-testid="mission-detail-show-on-map" disabled={m.latitude === null} onClick={() => { setPanel({ kind: "closed" }); if (m.latitude !== null && m.longitude !== null) flyTo([m.latitude, m.longitude]); }} className="flex flex-col items-center gap-1 py-2 text-[10px] uppercase text-slate-200 disabled:opacity-30"><MapPin size={18} />Map</button>
          <button data-testid="mission-card-complete-checkbox" onClick={() => patchMission.mutate({ id: m.id, changes: { status: m.status === "completed" ? "active" : "completed" } })} className="flex flex-col items-center gap-1 py-2 text-[10px] uppercase text-emerald-300"><Check size={18} />{m.status === "completed" ? "Reopen" : "Done"}</button>
          <button data-testid="mission-card-edit-button" onClick={() => { setEditingMissionId(m.id); setMissionDraft(missionToDraft(m)); setShowMissionForm(true); }} className="flex flex-col items-center gap-1 py-2 text-[10px] uppercase text-slate-200"><Pencil size={18} />Edit</button>
          <button data-testid="mission-card-delete-button" onClick={() => { if (window.confirm("Delete this mission?")) removeMission.mutate(m.id); }} className="flex flex-col items-center gap-1 py-2 text-[10px] uppercase text-rose-300"><Trash2 size={18} />Delete</button>
        </div>
      </>; })()}

      {panel.kind === "category-editor" && <CategoryEditor draft={categoryDraft} setDraft={setCategoryDraft} editing={Boolean(editingCategoryId)} pending={saveCategory.isPending} onSave={() => saveCategory.mutate()} onCancel={() => setPanel(editingCategoryId ? { kind: "list", categoryId: editingCategoryId } : { kind: "closed" })} onDelete={editingCategoryId ? () => { if (window.confirm("Delete this category? Its missions stay on your map.")) void apiDelete<void>(`/categories/${editingCategoryId}`).then(() => { refresh(); setPanel({ kind: "closed" }); }).catch(() => toast.error("Couldn't delete")); } : null} />}
    </aside>}

    <div className="vq-safe-top absolute right-3 top-0 z-[1080] flex items-center gap-2 pt-3">
      <button data-testid="btn-map-filters" onClick={() => setShowFilters((v) => !v)} className={`relative grid h-11 w-11 place-items-center rounded-full shadow-lg ${filtersActive ? "bg-[#ff2a85] text-[#1b1020]" : "bg-[#3a4458] text-white"}`} title="Filter map"><SlidersHorizontal size={18} /></button>
      <button data-testid="notification-radar-badge" onClick={() => setShowNotifications((v) => !v)} className="relative grid h-11 w-11 place-items-center rounded-full bg-[#3a4458] text-white shadow-lg"><Bell size={18} />{unreadCount > 0 && <span data-testid="notification-unread-count" className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-[#ff2a85] px-1 font-mono text-[10px] text-black">{unreadCount}</span>}</button>
      <div data-testid="auth-user-profile-badge" className="grid h-11 w-11 place-items-center rounded-full bg-[#3a4458] shadow-lg"><UserButton /></div>
    </div>
    {showFilters && <div data-testid="map-filter-menu" className="vq-pop absolute right-3 top-[4.5rem] z-[1200] w-[min(300px,calc(100vw-5.5rem))] rounded-2xl bg-[#46526e] p-4 shadow-2xl"><div className={lbl}>Show on map</div><div className="mt-2 flex flex-wrap gap-2">{timeFilters.map((f) => <button key={f.value} data-testid={`filter-time-${f.value}`} onClick={() => setTimeFilter(f.value)} className={`rounded-full px-3 py-1.5 text-sm font-semibold ${timeFilter === f.value ? "bg-white text-[#2f3850]" : "bg-white/10 text-slate-100"}`}>{f.label}</button>)}</div><div className={`${lbl} mt-4`}>Priority</div><div className="mt-2 flex flex-wrap gap-2">{(["all", "low", "medium", "high", "critical"] as const).map((p) => <button key={p} data-testid={`filter-priority-${p}`} onClick={() => setPriorityFilter(p)} className={`rounded-full px-3 py-1.5 text-sm font-semibold ${priorityFilter === p ? "bg-white text-[#2f3850]" : "bg-white/10 text-slate-100"}`}>{p === "all" ? "Any" : priorityLabels[p]}</button>)}</div><p data-testid="filter-count" className="mt-3 text-xs text-slate-300">{mapMissions.length} of {missions.length} on the map{timeFilter !== "all" && " (events only)"}</p></div>}
    {showNotifications && <div data-testid="notification-drawer" className="vq-pop absolute right-3 top-[4.5rem] z-[1200] max-h-[65dvh] w-[min(360px,calc(100vw-5.5rem))] overflow-y-auto rounded-2xl bg-[#46526e] p-3 shadow-2xl"><div className="mb-2 flex items-center justify-between"><h2 className="font-heading text-sm font-bold uppercase tracking-wider">Messages</h2><button data-testid="notification-drawer-close" onClick={() => setShowNotifications(false)} className="p-1 text-slate-300"><X size={16} /></button></div>
      {pushSupported() && (pushConfig?.subscribed ? <button data-testid="btn-test-push" onClick={() => void apiPost<{ sent: number }>("/push/test").then((r) => toast(r.sent ? "Test pop-up sent to your phone" : "No device reached — turn pop-ups on again"))} className="mb-2 w-full rounded-xl bg-white/10 py-2 text-xs font-bold uppercase text-slate-100">Send me a test pop-up</button> : <button data-testid="btn-enable-push" onClick={() => void turnOnPush()} className="mb-2 w-full rounded-xl bg-[#ff2a85] py-2.5 text-xs font-bold uppercase text-[#1b1020]">📱 Turn on phone pop-ups</button>)}
      {!pushSupported() && <p data-testid="push-unsupported" className="mb-2 rounded-xl bg-white/10 p-2 text-xs text-slate-200">For phone pop-ups on iPhone: Share → Add to Home Screen, then open ViceQuest from your home screen.</p>}
      {notifications.length === 0 ? <p data-testid="notification-empty-state" className="py-4 text-sm text-slate-300">Nothing yet.</p> : notifications.map((n) => <div key={n.id} data-testid={`notification-item-${n.id}`} className="mb-2 rounded-xl border-l-2 border-[#ff2a85] bg-white/10 p-3"><div className="text-xs font-bold uppercase">{n.title}</div><p className="mt-1 text-sm text-slate-100">{n.message}</p><span className="mt-1 block font-mono text-[9px] uppercase text-slate-400">{n.delivery_channel === "email" ? "Emailed" : n.delivery_channel === "push" ? "Phone pop-up" : "In app"}</span></div>)}</div>}

    {placingId && <div data-testid="placing-banner" className="vq-safe-top absolute left-1/2 top-3 z-[1080] flex -translate-x-1/2 items-center gap-3 rounded-full bg-[#ffb35c] px-4 py-2 text-sm font-bold text-[#1b1020] shadow-lg">Tap the map to place it <button data-testid="placing-cancel" onClick={() => setPlacingId(null)}><X size={16} /></button></div>}

    {tapPoint && <div data-testid="map-tap-chooser" className="vq-pop absolute bottom-0 left-[calc(4rem+0.75rem)] right-[4.75rem] z-[1070] mb-4 max-w-md rounded-2xl bg-[#46526e]/95 p-4 shadow-2xl backdrop-blur">
      <p data-testid="map-tap-address" className="truncate text-sm text-slate-200">{tapPoint.address || "Dropped pin"}</p>
      {tapPoint.naming === null ? <div className="mt-3 grid grid-cols-2 gap-2"><button data-testid="btn-tap-new-mission" onClick={() => openNewMission(tapPoint.point, null, tapPoint.address)} className="flex items-center justify-center gap-1.5 rounded-xl bg-[#ff2a85] py-3 text-sm font-bold uppercase text-[#1b1020]"><Plus size={15} /> Mission</button><button data-testid="btn-tap-save-place" onClick={() => setTapPoint({ ...tapPoint, naming: "" })} className="flex items-center justify-center gap-1.5 rounded-xl bg-white py-3 text-sm font-bold uppercase text-[#2f3850]"><Bookmark size={15} /> Save place</button></div>
        : <div className="mt-3 flex gap-2"><input data-testid="input-place-name" autoFocus value={tapPoint.naming} onChange={(e) => setTapPoint({ ...tapPoint, naming: e.target.value })} placeholder="Name it (e.g. Home)" className="h-12 min-w-0 flex-1 rounded-xl bg-white/10 px-3 text-base text-white outline-none" /><button data-testid="btn-confirm-save-place" disabled={!tapPoint.naming.trim() || savePlace.isPending} onClick={() => savePlace.mutate({ name: (tapPoint.naming ?? "").trim(), address: tapPoint.address, latitude: tapPoint.point[0], longitude: tapPoint.point[1] })} className="grid w-12 shrink-0 place-items-center rounded-xl bg-white text-[#2f3850] disabled:opacity-40"><Check size={18} /></button></div>}
    </div>}

    {selectedPlace && <div data-testid="map-place-card" className="vq-pop absolute bottom-0 left-[calc(4rem+0.75rem)] right-[4.75rem] z-[1070] mb-4 max-w-md rounded-2xl border-t-4 border-white bg-[#3a4458]/95 p-4 shadow-2xl backdrop-blur"><div className="flex items-start gap-3"><span className="vq-place shrink-0" style={{ width: 36, height: 36 }}><Bookmark size={16} fill="currentColor" /></span><div className="min-w-0 flex-1"><h3 data-testid="map-place-card-title" className="font-heading text-lg font-black uppercase">{selectedPlace.name}</h3>{selectedPlace.address && <p className="truncate text-sm text-slate-300">{selectedPlace.address}</p>}</div><button data-testid="map-place-card-close" onClick={() => setSelectedPlaceId(null)} className="p-1 text-slate-300"><X size={18} /></button></div><div className="mt-3 flex gap-2"><button data-testid="btn-place-new-mission" onClick={() => openNewMission([selectedPlace.latitude, selectedPlace.longitude], null, selectedPlace.address || selectedPlace.name, selectedPlace.id)} className="flex-1 rounded-xl bg-[#ff2a85] py-2.5 text-sm font-bold uppercase text-[#1b1020]">Mission here</button><button data-testid="btn-delete-place" onClick={() => { if (window.confirm(`Remove saved place “${selectedPlace.name}”?`)) void apiDelete<void>(`/places/${selectedPlace.id}`).then(() => { setSelectedPlaceId(null); refresh(); }); }} className="rounded-xl bg-white/10 px-4 text-rose-300"><Trash2 size={16} /></button></div></div>}

    {selectedMission && panel.kind === "closed" && (() => { const m = selectedMission; const c = categoryById.get(m.category_id ?? ""); return <div data-testid="map-mission-card" className="vq-pop absolute bottom-0 left-[calc(4rem+0.75rem)] right-[4.75rem] z-[1070] mb-4 max-w-md overflow-hidden rounded-2xl border-t-4 bg-[#3a4458]/95 shadow-2xl backdrop-blur" style={{ borderTopColor: c?.color ?? "#ff2a85" }}><div className="flex gap-3 p-4"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-white" style={{ backgroundColor: c?.color ?? "#ff2a85" }}><CategoryGlyph category={c} size={20} /></span><div className="min-w-0 flex-1"><h3 data-testid="map-mission-card-title" className="font-heading text-lg font-black uppercase leading-tight">{m.title}</h3><Appreciate profile={profileById.get(m.profile_id ?? "")} testId="map-mission-card-profile" />{m.description && <p className="mt-1 line-clamp-2 text-sm text-slate-200">{m.description}</p>}<div className="mt-1.5 flex flex-wrap gap-x-3 font-mono text-[10px] uppercase text-slate-300">{money(m.cost) && <span>{money(m.cost)}</span>}{when(m) && <span className="text-[#ffc27a]">{dateLabel(when(m), m.all_day)}</span>}</div></div><button data-testid="map-mission-card-close" onClick={() => setSelectedId(null)} className="self-start p-1 text-slate-300"><X size={18} /></button></div><button data-testid="map-mission-card-details" onClick={() => openMission(m)} className="flex w-full items-center justify-center gap-1 border-t border-white/10 py-2.5 font-mono text-[11px] uppercase tracking-wider text-slate-100">Details <ChevronRight size={14} /></button></div>; })()}

    <div className="vq-safe-bottom absolute bottom-0 right-3 z-[1080] flex flex-col items-end gap-3 pb-4">
      <button data-testid="btn-recenter-my-location" onClick={() => (userPosition ? flyTo(userPosition) : toast(locationStatus))} title={locationStatus} className={`grid h-12 w-12 place-items-center rounded-full bg-white shadow-lg ${userPosition ? "text-[#1d9bf0]" : "text-slate-400"}`}><LocateFixed size={20} /></button>
      <button data-testid="btn-open-poster-scanner" onClick={() => { setScanResult(null); setShowScanner(true); }} title="Scan a poster" className="grid h-12 w-12 place-items-center rounded-full bg-[#3a4458] text-cyan-300 shadow-lg"><ImagePlus size={20} /></button>
      <button data-testid="btn-open-create-mission" onClick={() => openNewMission(null, panel.kind === "list" ? panel.categoryId : null)} title="New mission" className="grid h-16 w-16 place-items-center rounded-full bg-[#ff2a85] text-[#1b1020] shadow-[0_8px_24px_rgba(255,42,133,.45)] active:scale-95"><Plus size={28} /></button>
    </div>
    <span data-testid="map-location-status" className="sr-only">{locationStatus}</span>

    {showMissionForm && <MissionForm draft={missionDraft} setDraft={setMissionDraft} categories={categories} profiles={profiles} places={places} email={user?.primaryEmailAddress?.emailAddress ?? "your account email"} editing={Boolean(editingMissionId)} pending={saveMission.isPending} userPosition={userPosition} pushReady={Boolean(pushConfig?.subscribed)} onUseMyLocation={() => { if (!userPosition) return toast(locationStatus); setMissionDraft((cur) => ({ ...cur, latitude: userPosition[0], longitude: userPosition[1], location: "", place_id: "" })); void reverse(userPosition[0], userPosition[1]).then((loc) => setMissionDraft((cur) => (cur.latitude === userPosition[0] && !cur.location ? { ...cur, location: loc } : cur))); }} onClose={() => setShowMissionForm(false)} onSave={() => saveMission.mutate(missionDraft)} onOpenScanner={() => setShowScanner(true)} />}

    {showScanner && <div data-testid="modal-poster-scanner" className="fixed inset-0 z-[1300] flex items-end justify-center bg-black/50 sm:items-center"><div className="vq-safe-bottom vq-pop w-full max-w-lg rounded-t-[28px] bg-[#46526e] p-5 sm:rounded-[28px]"><div className="mb-4 flex items-start justify-between"><h2 data-testid="scanner-title" className="font-heading text-2xl font-black uppercase">Scan a poster</h2><button data-testid="scanner-close" onClick={() => setShowScanner(false)} className="p-1 text-slate-300"><X size={20} /></button></div><p className="text-sm text-slate-200">Take a photo or pick a screenshot. The title, date, time, place and price get filled in for you.</p><input data-testid="poster-file-input" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setScanFile(e.target.files?.[0] ?? null)} className="mt-4 block w-full text-sm text-slate-200 file:mr-3 file:rounded-full file:border-0 file:bg-cyan-300 file:px-4 file:py-2 file:font-bold file:text-[#1b1020]" />{scanResult && <div data-testid="scanner-result-preview" className="mt-4 rounded-2xl bg-white/10 p-3"><div className="font-bold">{scanResult.title || "Untitled event"}</div><p className="text-sm text-slate-300">{[scanResult.event_type, scanResult.location, scanResult.due_date && dateLabel(scanResult.due_date), money(scanResult.cost)].filter(Boolean).join(" · ")}</p></div>}<div className="mt-5 flex gap-2"><button data-testid="btn-start-ocr-scan" disabled={!scanFile || scanPoster.isPending} onClick={() => scanFile && scanPoster.mutate(scanFile)} className="flex-1 rounded-2xl bg-cyan-300 py-3 font-bold uppercase text-[#1b1020] disabled:opacity-40">{scanPoster.isPending ? "Reading…" : "Read poster"}</button>{scanResult && <button data-testid="btn-import-scanned-mission" onClick={() => { setShowScanner(false); setShowMissionForm(true); }} className="flex-1 rounded-2xl bg-[#ff2a85] py-3 font-bold uppercase text-[#1b1020]">Use it</button>}</div></div></div>}
  </main>;
}
