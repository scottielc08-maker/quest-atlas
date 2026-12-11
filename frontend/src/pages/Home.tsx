import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { UserButton, useAuth, useUser } from "@clerk/react";
import { ArrowLeft, Bell, Check, ChevronRight, ImagePlus, LocateFixed, MapPin, Pencil, Plus, Radar, Search, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { apiDelete, apiGet, apiPatch, apiPost } from "@/lib/api";
import MissionMap, { type LatLng } from "@/components/MissionMap";
import { CategoryGlyph, Glyph, iconChoices } from "@/components/categoryIcons";
import type { Category, IconName, Mission, MissionStatus, Notification, PosterExtraction, Priority, ReminderInterval } from "@/lib/types";

interface MissionDraft {
  title: string; description: string; category_id: string; location: string; latitude: number | null; longitude: number | null;
  priority: Priority; status: MissionStatus; due_date: string; cost: string; reminder_channels: Array<"email">; reminder_intervals: ReminderInterval[];
}
interface CategoryDraft { name: string; color: string; icon: IconName; custom_icon: string | null }
type Panel = { kind: "closed" } | { kind: "list"; categoryId: string | null } | { kind: "mission"; missionId: string } | { kind: "category-editor" };

const emptyMission: MissionDraft = { title: "", description: "", category_id: "", location: "", latitude: null, longitude: null, priority: "medium", status: "active", due_date: "", cost: "", reminder_channels: [], reminder_intervals: [] };
const emptyCategory: CategoryDraft = { name: "", color: "#ff2a85", icon: "star", custom_icon: null };
const swatches = ["#ff2a85", "#ff7a00", "#facc15", "#10b981", "#00c2d1", "#3b82f6", "#a855f7", "#f43f5e"];
const reminderChoices: Array<{ value: ReminderInterval; label: string }> = [{ value: "at_deadline", label: "At deadline" }, { value: "15m", label: "15 min prior" }, { value: "1h", label: "1 hour prior" }, { value: "6h", label: "6 hours prior" }, { value: "1d", label: "1 day prior" }, { value: "3d", label: "3 days prior" }, { value: "1w", label: "1 week prior" }];
const priorityLabels: Record<Priority, string> = { low: "Low", medium: "Standard", high: "High", critical: "Critical" };
const field = "mt-1.5 h-12 w-full rounded-lg border border-[#45506a] bg-[#262e3d] px-3 text-base text-white outline-none focus:border-[#ff2a85]";
const label = "block font-mono text-[10px] uppercase tracking-[.14em] text-slate-400";

function Countdown({ dueDate }: { dueDate: string | null }) {
  const [, tick] = useState(0);
  useEffect(() => { if (!dueDate) return; const timer = window.setInterval(() => tick((v) => v + 1), 1000); return () => window.clearInterval(timer); }, [dueDate]);
  if (!dueDate) return null;
  const seconds = Math.ceil((new Date(dueDate).getTime() - Date.now()) / 1000);
  if (Number.isNaN(seconds)) return null;
  if (seconds <= 0) return <>OVERDUE</>;
  if (seconds < 60) return <>{seconds} SEC LEFT</>;
  if (seconds < 3600) return <>{Math.ceil(seconds / 60)} MIN LEFT</>;
  if (seconds < 86400) return <>{Math.ceil(seconds / 3600)} HRS LEFT</>;
  return <>{Math.ceil(seconds / 86400)} DAYS LEFT</>;
}

const money = (cost: number | null) => (cost === null || cost === undefined ? null : `$${cost % 1 === 0 ? cost : cost.toFixed(2)}`);
const dueLabel = (due: string | null) => (due ? new Date(due).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : null);
function inputDate(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function Landing({ onSignIn }: { onSignIn: () => void }) {
  return <main className="relative grid min-h-dvh place-items-center overflow-hidden bg-[#08070d] px-6 text-white"><div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(circle at 70% 15%, rgba(255,42,133,.18), transparent 35%), radial-gradient(circle at 20% 90%, rgba(255,122,0,.14), transparent 30%)" }} /><div className="relative z-10 max-w-xl"><div data-testid="landing-brand-mark" className="font-heading text-6xl font-black uppercase leading-[.88] tracking-[-.07em] sm:text-7xl">Vice<span className="text-[#ff2a85]">Quest</span></div><h1 data-testid="landing-headline" className="mt-6 font-heading text-3xl font-black uppercase leading-tight sm:text-5xl">Your missions. <span className="text-[#ff7a00]">Your map.</span></h1><p data-testid="landing-description" className="mt-5 text-base leading-7 text-zinc-400">Pin what you want to get done, see it on the map around you, and get a nudge before the deadline.</p><button data-testid="landing-sign-in-button" onClick={onSignIn} className="mt-8 inline-flex items-center gap-3 rounded-lg bg-[#ff2a85] px-6 py-4 font-heading text-sm font-bold uppercase tracking-[.16em] text-[#08070d]">Enter <ChevronRight size={17} /></button></div></main>;
}

export default function Home() {
  const navigate = useNavigate();
  const { isLoaded, isSignedIn } = useAuth();
  const { user } = useUser();
  const queryClient = useQueryClient();
  const [panel, setPanel] = useState<Panel>({ kind: "closed" });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [userPosition, setUserPosition] = useState<LatLng | null>(null);
  const [locationStatus, setLocationStatus] = useState("Finding you…");
  const [focus, setFocus] = useState<{ point: LatLng; key: number } | null>(null);
  const [placingId, setPlacingId] = useState<string | null>(null);
  const [showMissionForm, setShowMissionForm] = useState(false);
  const [missionDraft, setMissionDraft] = useState<MissionDraft>(emptyMission);
  const [editingMissionId, setEditingMissionId] = useState<string | null>(null);
  const [categoryDraft, setCategoryDraft] = useState<CategoryDraft>(emptyCategory);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [showScanner, setShowScanner] = useState(false);
  const [scanFile, setScanFile] = useState<File | null>(null);
  const [scanResult, setScanResult] = useState<PosterExtraction | null>(null);
  const [showNotifications, setShowNotifications] = useState(false);

  const categoriesQuery = useQuery({ queryKey: ["categories"], queryFn: () => apiGet<Category[]>("/categories"), enabled: Boolean(isSignedIn), retry: false });
  const missionsQuery = useQuery({ queryKey: ["missions"], queryFn: () => apiGet<Mission[]>("/missions"), enabled: Boolean(isSignedIn), retry: false });
  const notificationsQuery = useQuery({ queryKey: ["notifications"], queryFn: () => apiGet<Notification[]>("/notifications"), enabled: Boolean(isSignedIn), refetchInterval: 60000, retry: false });
  const categories = useMemo(() => categoriesQuery.data ?? [], [categoriesQuery.data]);
  const missions = useMemo(() => missionsQuery.data ?? [], [missionsQuery.data]);
  const notifications = notificationsQuery.data ?? [];
  const categoryById = useMemo(() => new globalThis.Map(categories.map((c) => [c.id, c])), [categories]);
  const unreadCount = notifications.filter((n) => !n.read).length;
  const selectedMission = missions.find((m) => m.id === selectedId) ?? null;
  const panelMission = panel.kind === "mission" ? missions.find((m) => m.id === panel.missionId) ?? null : null;
  const listMissions = panel.kind === "list" ? missions.filter((m) => (panel.categoryId === null || m.category_id === panel.categoryId) && m.title.toLowerCase().includes(search.toLowerCase())) : [];

  // Default to the user's own location: start watching as soon as they're in the app.
  useEffect(() => {
    if (!isSignedIn) return;
    if (!("geolocation" in navigator)) { setLocationStatus("Location unsupported on this device"); return; }
    const id = navigator.geolocation.watchPosition(
      (pos) => { setUserPosition([pos.coords.latitude, pos.coords.longitude]); setLocationStatus("Location on"); },
      (err) => setLocationStatus(err.code === 1 ? "Location blocked — allow it in settings" : "Location unavailable"),
      { enableHighAccuracy: true, maximumAge: 30000, timeout: 15000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [isSignedIn]);

  const flyTo = useCallback((point: LatLng) => setFocus({ point, key: Date.now() }), []);
  const refresh = () => ["missions", "notifications", "categories"].forEach((key) => void queryClient.invalidateQueries({ queryKey: [key] }));

  const saveMission = useMutation({
    mutationFn: (draft: MissionDraft) => {
      const cost = draft.cost.trim() === "" ? null : Number(draft.cost.replace(/[^0-9.]/g, ""));
      const payload = { ...draft, category_id: draft.category_id || null, cost: cost !== null && Number.isFinite(cost) ? cost : null, due_date: draft.due_date ? new Date(draft.due_date).toISOString() : null, near_latitude: userPosition?.[0] ?? null, near_longitude: userPosition?.[1] ?? null };
      return editingMissionId ? apiPatch<Mission>(`/missions/${editingMissionId}`, payload) : apiPost<Mission>("/missions", payload);
    },
    onSuccess: (mission) => {
      setShowMissionForm(false); setEditingMissionId(null); setMissionDraft(emptyMission); refresh(); setSelectedId(mission.id);
      if (mission.latitude !== null && mission.longitude !== null) { flyTo([mission.latitude, mission.longitude]); toast.success("Mission pinned on your map"); }
      else if (mission.location) toast.warning("Couldn't find that address. Open the mission and tap “Place on map”.");
      else toast.success("Mission saved");
    },
    onError: () => toast.error("Mission could not be saved"),
  });
  const patchMission = useMutation({ mutationFn: ({ id, changes }: { id: string; changes: Partial<Mission> }) => apiPatch<Mission>(`/missions/${id}`, changes), onSuccess: (m) => { refresh(); if (m.latitude !== null && m.longitude !== null) flyTo([m.latitude, m.longitude]); }, onError: () => toast.error("Update failed") });
  const removeMission = useMutation({ mutationFn: (id: string) => apiDelete<void>(`/missions/${id}`), onSuccess: () => { setSelectedId(null); setPanel({ kind: "closed" }); refresh(); toast.success("Mission removed"); } });
  const saveCategory = useMutation({ mutationFn: () => (editingCategoryId ? apiPatch<Category>(`/categories/${editingCategoryId}`, categoryDraft) : apiPost<Category>("/categories", categoryDraft)), onSuccess: (c) => { refresh(); setPanel({ kind: "list", categoryId: c.id }); toast.success("Category saved"); }, onError: () => toast.error("Category could not be saved") });
  const scanPoster = useMutation({ mutationFn: async (file: File) => { const body = new FormData(); body.append("image", file); return apiPost<PosterExtraction>("/scanner/extract", body); }, onSuccess: (r) => { setScanResult(r); setMissionDraft((cur) => ({ ...cur, title: r.title || cur.title, description: [r.event_type, r.description].filter(Boolean).join(" — "), location: r.location || cur.location, latitude: r.location ? null : cur.latitude, longitude: r.location ? null : cur.longitude, due_date: inputDate(r.due_date) || cur.due_date, cost: r.cost !== null && r.cost !== undefined ? String(r.cost) : cur.cost })); toast.success("Poster read — review and save"); }, onError: () => toast.error("Couldn't read that poster") });

  if (!isLoaded) return <main className="grid min-h-dvh place-items-center bg-[#08070d] text-pink-300"><p data-testid="app-loading-message" className="font-mono text-xs uppercase tracking-[.25em]">Loading…</p></main>;
  if (!isSignedIn) return <Landing onSignIn={() => navigate("/sign-in")} />;

  const reverseInto = async (latitude: number, longitude: number) => {
    try { const r = await apiGet<{ location: string }>(`/geocode/reverse?latitude=${latitude}&longitude=${longitude}`); setMissionDraft((cur) => (cur.latitude === latitude && !cur.location ? { ...cur, location: r.location.split(",").slice(0, 3).join(",") } : cur)); } catch { /* the pin is enough */ }
  };
  const openNewMission = (point: LatLng | null = null, categoryId?: string | null) => {
    setEditingMissionId(null); setScanResult(null);
    setMissionDraft({ ...emptyMission, category_id: categoryId ?? "", latitude: point?.[0] ?? null, longitude: point?.[1] ?? null });
    setShowMissionForm(true);
    if (point) void reverseInto(point[0], point[1]);
  };
  const openEditMission = (m: Mission) => { setEditingMissionId(m.id); setMissionDraft({ title: m.title, description: m.description, category_id: m.category_id ?? "", location: m.location, latitude: m.latitude, longitude: m.longitude, priority: m.priority, status: m.status, due_date: inputDate(m.due_date), cost: m.cost === null ? "" : String(m.cost), reminder_channels: m.reminder_channels, reminder_intervals: m.reminder_intervals }); setShowMissionForm(true); };
  const openMission = (m: Mission) => { setSelectedId(m.id); setPanel({ kind: "mission", missionId: m.id }); if (m.latitude !== null && m.longitude !== null) flyTo([m.latitude, m.longitude]); };
  const openCategoryEditor = (c: Category | null) => { setEditingCategoryId(c?.id ?? null); setCategoryDraft(c ? { name: c.name, color: c.color, icon: c.icon, custom_icon: c.custom_icon } : emptyCategory); setPanel({ kind: "category-editor" }); };
  const handleMapClick = (latitude: number, longitude: number) => {
    if (placingId) { patchMission.mutate({ id: placingId, changes: { latitude, longitude } }); setPlacingId(null); toast.success("Mission placed"); return; }
    if (panel.kind !== "closed" || selectedId) { setPanel({ kind: "closed" }); setSelectedId(null); return; }
    openNewMission([latitude, longitude]);
  };
  const recenter = () => (userPosition ? flyTo(userPosition) : toast(locationStatus));
  const railItem = (active: boolean) => `grid h-12 w-12 place-items-center rounded-xl transition-transform active:scale-95 ${active ? "ring-2 ring-white" : ""}`;

  return <main data-testid="vicequest-app" className="fixed inset-0 overflow-hidden bg-[#dfe9ee] text-zinc-100">
    {/* Map fills the screen; everything else floats above it. */}
    <div className="absolute inset-0 left-16"><MissionMap missions={missions} categories={categories} selectedId={selectedId} userPosition={userPosition} focus={focus} onSelect={(id) => { setSelectedId(id); setPanel({ kind: "closed" }); }} onMapClick={handleMapClick} /></div>

    {/* Level 1: the icon rail */}
    <nav data-testid="category-rail" className="vq-safe-top vq-safe-bottom absolute inset-y-0 left-0 z-[1100] flex w-16 flex-col items-center gap-2 overflow-y-auto border-r border-[#45506a] bg-[#2a3242] py-3">
      <div data-testid="logo-brand-mark" className="mb-1 grid h-10 w-10 place-items-center rounded-lg border border-[#ff2a85] text-[#ff2a85]"><Radar size={20} /></div>
      <button data-testid="category-rail-all" title="All missions" onClick={() => setPanel(panel.kind === "list" && panel.categoryId === null ? { kind: "closed" } : { kind: "list", categoryId: null })} className={`${railItem(panel.kind === "list" && panel.categoryId === null)} bg-[#3a4458] text-white`}><Glyph name="compass" size={20} /></button>
      {categories.map((c) => <button key={c.id} data-testid={`category-rail-item-${c.id}`} title={c.name} onClick={() => setPanel(panel.kind === "list" && panel.categoryId === c.id ? { kind: "closed" } : { kind: "list", categoryId: c.id })} className={`${railItem(panel.kind === "list" && panel.categoryId === c.id)} text-white`} style={{ backgroundColor: c.color }}><CategoryGlyph category={c} size={22} /></button>)}
      <button data-testid="btn-create-category" title="Add category" onClick={() => openCategoryEditor(null)} className="mt-1 grid h-12 w-12 shrink-0 place-items-center rounded-xl border-2 border-dashed border-[#5b6884] text-slate-300"><Plus size={20} /></button>
    </nav>

    {/* Levels 2 and 3: the slide-out panel */}
    {panel.kind !== "closed" && <aside data-testid="category-drawer" className="vq-safe-top vq-safe-bottom vq-slide absolute inset-y-0 left-16 z-[1090] flex w-[min(340px,calc(100vw-4rem))] flex-col border-r border-[#45506a] bg-[#323b4d]/[.97] shadow-[16px_0_40px_rgba(0,0,0,.35)] backdrop-blur-xl">
      {panel.kind === "list" && (() => { const c = panel.categoryId ? categoryById.get(panel.categoryId) : undefined; return <>
        <div className="flex items-start justify-between gap-2 px-4 pb-3 pt-4"><div className="min-w-0"><div className="font-mono text-[10px] uppercase tracking-[.18em]" style={{ color: c?.color ?? "#ff7a00" }}>{c ? "Category" : "Everything"}</div><h2 data-testid="category-drawer-title" className="truncate font-heading text-3xl font-black uppercase leading-tight">{c?.name ?? "All missions"}</h2></div><button data-testid="category-drawer-close" onClick={() => setPanel({ kind: "closed" })} className="p-2 text-slate-400"><X size={20} /></button></div>
        <div className="px-4 pb-3"><label className="relative block"><Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={15} /><input data-testid="input-search-missions" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search" className="h-10 w-full rounded-lg border border-[#45506a] bg-[#262e3d] pl-9 pr-3 text-sm text-white outline-none focus:border-[#ff2a85]" /></label></div>
        <ul data-testid="mission-list" className="flex-1 overflow-y-auto border-t border-[#45506a]">
          {listMissions.map((m) => { const mc = categoryById.get(m.category_id ?? ""); return <li key={m.id}><button data-testid={`mission-row-${m.id}`} onClick={() => openMission(m)} className="flex w-full items-center gap-3 border-b border-[#45506a]/70 px-4 py-3 text-left active:bg-white/10"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-white" style={{ backgroundColor: mc?.color ?? "#ff2a85" }}><CategoryGlyph category={mc} size={16} /></span><span className="min-w-0 flex-1"><span data-testid={`mission-row-title-${m.id}`} className={`block truncate text-[15px] font-semibold ${m.status === "completed" ? "text-slate-500 line-through" : "text-white"}`}>{m.title}</span><span className="mt-0.5 flex gap-3 font-mono text-[10px] uppercase tracking-wide text-slate-400">{money(m.cost) && <span data-testid={`mission-row-cost-${m.id}`}>{money(m.cost)}</span>}{m.due_date && <span data-testid={`mission-row-due-${m.id}`} className="text-[#ffb35c]"><Countdown dueDate={m.due_date} /></span>}</span></span><ChevronRight size={16} className="shrink-0 text-slate-500" /></button></li>; })}
          {listMissions.length === 0 && <li data-testid="empty-mission-state" className="px-4 py-8 text-center text-sm text-slate-400">No missions here yet.</li>}
        </ul>
        <div className="flex gap-2 border-t border-[#45506a] p-3"><button data-testid="btn-new-mission-in-category" onClick={() => openNewMission(null, panel.categoryId)} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#ff2a85] py-3 font-heading text-sm font-bold uppercase text-[#08070d]"><Plus size={16} /> New mission</button>{c && <button data-testid={`category-edit-${c.id}`} onClick={() => openCategoryEditor(c)} className="rounded-lg border border-[#45506a] px-3 text-slate-300" title="Edit category"><Pencil size={16} /></button>}</div>
      </>; })()}

      {panel.kind === "mission" && panelMission && (() => { const m = panelMission; const c = categoryById.get(m.category_id ?? ""); return <>
        <div className="flex items-center justify-between px-2 pt-3"><button data-testid="mission-detail-back" onClick={() => setPanel({ kind: "list", categoryId: m.category_id })} className="flex items-center gap-1 p-2 font-mono text-[11px] uppercase tracking-wider text-slate-300"><ArrowLeft size={16} /> {c?.name ?? "Missions"}</button><button data-testid="mission-detail-close" onClick={() => setPanel({ kind: "closed" })} className="p-2 text-slate-400"><X size={20} /></button></div>
        <div data-testid="mission-detail-hud-panel" className="flex-1 overflow-y-auto px-4 pb-4">
          <div className="mt-2 h-1 rounded" style={{ backgroundColor: c?.color ?? "#ff2a85" }} />
          <h2 data-testid="mission-detail-title" className="mt-3 font-heading text-2xl font-black uppercase leading-tight">{m.title}</h2>
          {m.description && <p data-testid="mission-detail-briefing" className="mt-2 text-[15px] leading-6 text-slate-300">{m.description}</p>}
          <dl className="mt-4 space-y-3 text-sm">
            {m.due_date && <div data-testid="mission-detail-due-time"><dt className={label}>Due</dt><dd className="mt-0.5 text-white">{dueLabel(m.due_date)} · <span className="text-[#ffb35c]"><Countdown dueDate={m.due_date} /></span></dd></div>}
            {money(m.cost) && <div data-testid="mission-detail-cost"><dt className={label}>Cost</dt><dd className="mt-0.5 text-white">{money(m.cost)}</dd></div>}
            <div data-testid="mission-detail-location"><dt className={label}>Location</dt><dd className="mt-0.5 text-white">{m.location || (m.latitude !== null ? "Pinned on map" : "None")}</dd></div>
            <div className="flex gap-6"><div><dt className={label}>Priority</dt><dd data-testid="mission-detail-priority" className="mt-0.5 text-white">{priorityLabels[m.priority]}</dd></div><div><dt className={label}>Status</dt><dd data-testid="mission-detail-status" className="mt-0.5 capitalize text-white">{m.status}</dd></div></div>
            {m.reminder_intervals.length > 0 && m.reminder_channels.includes("email") && <div data-testid="mission-detail-reminders"><dt className={label}>Email reminders</dt><dd className="mt-0.5 text-white">{m.reminder_intervals.map((v) => reminderChoices.find((r) => r.value === v)?.label).join(", ")}</dd></div>}
          </dl>
          {m.latitude === null && <div data-testid="mission-detail-unpinned" className="mt-4 rounded-lg border border-[#ffb35c]/40 bg-[#ffb35c]/10 p-3 text-sm text-[#ffd9a8]">{m.location ? "That address couldn't be found on the map." : "This mission isn't on the map yet."}<div className="mt-2 flex flex-wrap gap-2"><button data-testid="btn-place-on-map" onClick={() => { setPlacingId(m.id); setPanel({ kind: "closed" }); toast("Tap the map where this mission is"); }} className="rounded-md bg-[#ffb35c] px-3 py-2 text-xs font-bold uppercase text-[#08070d]">Place on map</button>{userPosition && <button data-testid="btn-place-at-my-location" onClick={() => patchMission.mutate({ id: m.id, changes: { latitude: userPosition[0], longitude: userPosition[1] } })} className="rounded-md border border-[#ffb35c] px-3 py-2 text-xs font-bold uppercase text-[#ffb35c]">Use my location</button>}</div></div>}
        </div>
        <div className="grid grid-cols-4 gap-2 border-t border-[#45506a] p-3">
          <button data-testid="mission-detail-show-on-map" disabled={m.latitude === null} onClick={() => { setPanel({ kind: "closed" }); if (m.latitude !== null && m.longitude !== null) flyTo([m.latitude, m.longitude]); }} className="flex flex-col items-center gap-1 rounded-lg py-2 text-[10px] uppercase text-slate-300 disabled:opacity-30"><MapPin size={18} />Map</button>
          <button data-testid="mission-card-complete-checkbox" onClick={() => patchMission.mutate({ id: m.id, changes: { status: m.status === "completed" ? "active" : "completed" } })} className="flex flex-col items-center gap-1 rounded-lg py-2 text-[10px] uppercase text-emerald-300"><Check size={18} />{m.status === "completed" ? "Reopen" : "Done"}</button>
          <button data-testid="mission-card-edit-button" onClick={() => openEditMission(m)} className="flex flex-col items-center gap-1 rounded-lg py-2 text-[10px] uppercase text-slate-300"><Pencil size={18} />Edit</button>
          <button data-testid="mission-card-delete-button" onClick={() => { if (window.confirm("Delete this mission?")) removeMission.mutate(m.id); }} className="flex flex-col items-center gap-1 rounded-lg py-2 text-[10px] uppercase text-rose-300"><Trash2 size={18} />Delete</button>
        </div>
      </>; })()}

      {panel.kind === "category-editor" && <CategoryEditor draft={categoryDraft} setDraft={setCategoryDraft} editing={Boolean(editingCategoryId)} pending={saveCategory.isPending} onSave={() => saveCategory.mutate()} onCancel={() => setPanel(editingCategoryId ? { kind: "list", categoryId: editingCategoryId } : { kind: "closed" })} onDelete={editingCategoryId ? () => { if (window.confirm("Delete this category? Its missions stay on your map.")) void apiDelete<void>(`/categories/${editingCategoryId}`).then(() => { refresh(); setPanel({ kind: "closed" }); }).catch(() => toast.error("Couldn't delete")); } : null} />}
    </aside>}

    {/* Top-right: alerts and account */}
    <div className="vq-safe-top absolute right-3 top-0 z-[1080] flex items-center gap-2 pt-3">
      <button data-testid="notification-radar-badge" onClick={() => setShowNotifications((v) => !v)} className="relative grid h-11 w-11 place-items-center rounded-full bg-[#2a3242] text-white shadow-lg"><Bell size={18} />{unreadCount > 0 && <span data-testid="notification-unread-count" className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-[#ff2a85] px-1 font-mono text-[10px] text-black">{unreadCount}</span>}</button>
      <div data-testid="auth-user-profile-badge" className="grid h-11 w-11 place-items-center rounded-full bg-[#2a3242] shadow-lg"><UserButton /></div>
    </div>
    {showNotifications && <div data-testid="notification-drawer" className="vq-safe-top absolute right-3 top-16 z-[1200] max-h-[60dvh] w-[min(360px,calc(100vw-5.5rem))] overflow-y-auto rounded-xl border border-[#45506a] bg-[#323b4d] p-3 shadow-2xl"><div className="mb-2 flex items-center justify-between"><h2 className="font-heading text-sm font-bold uppercase tracking-wider">Alerts</h2><button data-testid="notification-drawer-close" onClick={() => setShowNotifications(false)} className="p-1 text-slate-400"><X size={16} /></button></div>{notifications.length === 0 ? <p data-testid="notification-empty-state" className="py-4 text-sm text-slate-400">Nothing yet.</p> : notifications.map((n) => <div key={n.id} data-testid={`notification-item-${n.id}`} className="mb-2 rounded-lg border-l-2 border-[#ff2a85] bg-[#262e3d] p-3"><div className="text-xs font-bold uppercase">{n.title}</div><p className="mt-1 text-sm text-slate-300">{n.message}</p><span className="mt-1 block font-mono text-[9px] uppercase text-slate-500">{n.delivery_channel === "email" ? "Emailed" : "In app"}</span></div>)}</div>}

    {/* Placing banner */}
    {placingId && <div data-testid="placing-banner" className="vq-safe-top absolute left-1/2 top-3 z-[1080] flex -translate-x-1/2 items-center gap-3 rounded-full bg-[#ffb35c] px-4 py-2 text-sm font-bold text-[#08070d] shadow-lg">Tap the map to place it <button data-testid="placing-cancel" onClick={() => setPlacingId(null)}><X size={16} /></button></div>}

    {/* Tap-a-pin info card (GTA-style) */}
    {selectedMission && panel.kind === "closed" && (() => { const m = selectedMission; const c = categoryById.get(m.category_id ?? ""); return <div data-testid="map-mission-card" className="vq-safe-bottom absolute bottom-0 left-[calc(4rem+0.75rem)] right-[4.75rem] z-[1070] mb-4 max-w-md overflow-hidden rounded-xl border-t-4 bg-[#2a3242]/95 shadow-2xl backdrop-blur" style={{ borderTopColor: c?.color ?? "#ff2a85" }}><div className="flex gap-3 p-4"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-white" style={{ backgroundColor: c?.color ?? "#ff2a85" }}><CategoryGlyph category={c} size={22} /></span><div className="min-w-0 flex-1"><h3 data-testid="map-mission-card-title" className="font-heading text-lg font-black uppercase leading-tight">{m.title}</h3>{m.description && <p className="mt-1 line-clamp-2 text-sm text-slate-300">{m.description}</p>}<div className="mt-1.5 flex flex-wrap gap-3 font-mono text-[10px] uppercase text-slate-400">{money(m.cost) && <span>{money(m.cost)}</span>}{m.due_date && <span className="text-[#ffb35c]"><Countdown dueDate={m.due_date} /></span>}{m.location && <span className="truncate">{m.location}</span>}</div></div><button data-testid="map-mission-card-close" onClick={() => setSelectedId(null)} className="self-start p-1 text-slate-400"><X size={18} /></button></div><button data-testid="map-mission-card-details" onClick={() => openMission(m)} className="flex w-full items-center justify-center gap-1 border-t border-[#45506a] py-2.5 font-mono text-[11px] uppercase tracking-wider text-slate-200">Details <ChevronRight size={14} /></button></div>; })()}

    {/* Bottom-right floating actions */}
    <div className="vq-safe-bottom absolute bottom-0 right-3 z-[1080] flex flex-col items-end gap-3 pb-4">
      <button data-testid="btn-recenter-my-location" onClick={recenter} title={locationStatus} className={`grid h-12 w-12 place-items-center rounded-full bg-white shadow-lg ${userPosition ? "text-[#1d9bf0]" : "text-slate-400"}`}><LocateFixed size={20} /></button>
      <button data-testid="btn-open-poster-scanner" onClick={() => { setScanResult(null); setShowScanner(true); }} title="Scan a poster" className="grid h-12 w-12 place-items-center rounded-full bg-[#2a3242] text-cyan-300 shadow-lg"><ImagePlus size={20} /></button>
      <button data-testid="btn-open-create-mission" onClick={() => openNewMission(null, panel.kind === "list" ? panel.categoryId : null)} title="New mission" className="grid h-16 w-16 place-items-center rounded-full bg-[#ff2a85] text-[#08070d] shadow-[0_8px_24px_rgba(255,42,133,.45)] active:scale-95"><Plus size={28} /></button>
    </div>
    <span data-testid="map-location-status" className="sr-only">{locationStatus}</span>

    {showMissionForm && <MissionForm draft={missionDraft} setDraft={setMissionDraft} categories={categories} email={user?.primaryEmailAddress?.emailAddress ?? "your account email"} editing={Boolean(editingMissionId)} pending={saveMission.isPending} userPosition={userPosition} onUseMyLocation={() => { if (!userPosition) return toast(locationStatus); setMissionDraft((cur) => ({ ...cur, latitude: userPosition[0], longitude: userPosition[1], location: "" })); void reverseInto(userPosition[0], userPosition[1]); }} onClose={() => setShowMissionForm(false)} onSave={() => saveMission.mutate(missionDraft)} onOpenScanner={() => setShowScanner(true)} />}

    {showScanner && <div data-testid="modal-poster-scanner" className="fixed inset-0 z-[1300] flex items-end justify-center bg-black/70 sm:items-center"><div className="vq-safe-bottom w-full max-w-lg rounded-t-2xl border border-[#45506a] bg-[#323b4d] p-5 sm:rounded-2xl"><div className="mb-4 flex items-start justify-between"><h2 data-testid="scanner-title" className="font-heading text-2xl font-black uppercase">Scan a poster</h2><button data-testid="scanner-close" onClick={() => setShowScanner(false)} className="p-1 text-slate-400"><X size={20} /></button></div><p className="text-sm text-slate-300">Take a photo or pick a screenshot. The title, date, time, place and price get filled in for you.</p><input data-testid="poster-file-input" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setScanFile(e.target.files?.[0] ?? null)} className="mt-4 block w-full text-sm text-slate-300 file:mr-3 file:rounded-md file:border-0 file:bg-cyan-300 file:px-3 file:py-2 file:font-bold file:text-[#08070d]" />{scanResult && <div data-testid="scanner-result-preview" className="mt-4 rounded-lg bg-[#262e3d] p-3"><div className="font-bold">{scanResult.title || "Untitled event"}</div><p className="text-sm text-slate-400">{[scanResult.event_type, scanResult.location, scanResult.due_date && dueLabel(scanResult.due_date), money(scanResult.cost)].filter(Boolean).join(" · ")}</p></div>}<div className="mt-5 flex gap-2"><button data-testid="btn-start-ocr-scan" disabled={!scanFile || scanPoster.isPending} onClick={() => scanFile && scanPoster.mutate(scanFile)} className="flex-1 rounded-lg bg-cyan-300 py-3 font-bold uppercase text-[#08070d] disabled:opacity-40">{scanPoster.isPending ? "Reading…" : "Read poster"}</button>{scanResult && <button data-testid="btn-import-scanned-mission" onClick={() => { setShowScanner(false); setShowMissionForm(true); }} className="flex-1 rounded-lg bg-[#ff2a85] py-3 font-bold uppercase text-[#08070d]">Use it</button>}</div></div></div>}
  </main>;
}

function MissionForm({ draft, setDraft, categories, email, editing, pending, userPosition, onUseMyLocation, onClose, onSave, onOpenScanner }: { draft: MissionDraft; setDraft: (d: MissionDraft) => void; categories: Category[]; email: string; editing: boolean; pending: boolean; userPosition: LatLng | null; onUseMyLocation: () => void; onClose: () => void; onSave: () => void; onOpenScanner: () => void }) {
  const toggleInterval = (v: ReminderInterval) => setDraft({ ...draft, reminder_intervals: draft.reminder_intervals.includes(v) ? draft.reminder_intervals.filter((x) => x !== v) : [...draft.reminder_intervals, v] });
  return <div data-testid="modal-mission-form" className="fixed inset-0 z-[1250] flex items-end justify-center bg-black/70 sm:items-center"><div className="vq-safe-bottom flex max-h-[92dvh] w-full max-w-xl flex-col rounded-t-2xl border border-[#45506a] bg-[#323b4d] sm:rounded-2xl">
    <div className="flex items-center justify-between border-b border-[#45506a] px-5 py-4"><div><h2 data-testid="mission-form-title" className="font-heading text-xl font-black uppercase">{editing ? "Edit mission" : "New mission"}</h2><p data-testid="mission-form-required-note" className="text-xs text-slate-400">Only the title is required.</p></div><button data-testid="mission-form-close" onClick={onClose} className="p-1 text-slate-400"><X size={20} /></button></div>
    <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
      <label className={label}>Title *<input data-testid="input-mission-title" autoFocus value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="What's the mission?" className={field} /></label>
      <button data-testid="btn-open-poster-scanner-from-form" onClick={onOpenScanner} className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-cyan-300"><ImagePlus size={14} /> Fill in from a poster</button>
      <label className={label}>Details<textarea data-testid="input-mission-description" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} rows={2} className={`${field} h-auto py-3`} /></label>
      <div className="grid grid-cols-2 gap-3"><label className={label}>Category<select data-testid="select-mission-category" value={draft.category_id} onChange={(e) => setDraft({ ...draft, category_id: e.target.value })} className={field}><option value="">General</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label className={label}>Cost<input data-testid="input-mission-cost" inputMode="decimal" value={draft.cost} onChange={(e) => setDraft({ ...draft, cost: e.target.value })} placeholder="$0" className={field} /></label></div>
      <div><label className={label}>Location<input data-testid="input-mission-location" value={draft.location} onChange={(e) => setDraft({ ...draft, location: e.target.value, latitude: null, longitude: null })} placeholder="Address or place name" className={field} /></label><div className="mt-2 flex items-center justify-between gap-2"><button data-testid="btn-use-my-location" onClick={onUseMyLocation} disabled={!userPosition} className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-[#5fb8ff] disabled:opacity-40"><LocateFixed size={14} /> Use my current location</button>{draft.latitude !== null && <span data-testid="mission-coordinate-attached" className="flex items-center gap-1 font-mono text-[10px] uppercase text-emerald-300"><MapPin size={12} /> Pin set</span>}</div></div>
      <div className="grid grid-cols-2 gap-3"><label className={label}>Priority<select data-testid="select-mission-priority" value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: e.target.value as Priority })} className={field}>{(Object.keys(priorityLabels) as Priority[]).map((p) => <option key={p} value={p}>{priorityLabels[p]}</option>)}</select></label><label className={label}>Status<select data-testid="select-mission-status" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as MissionStatus })} className={field}><option value="active">Active</option><option value="pending">Pending</option><option value="completed">Completed</option></select></label></div>
      <label className={label}>Due date<input data-testid="input-mission-due-date" type="datetime-local" value={draft.due_date} onChange={(e) => setDraft({ ...draft, due_date: e.target.value, reminder_intervals: e.target.value ? draft.reminder_intervals : [], reminder_channels: e.target.value ? draft.reminder_channels : [] })} className={field} /></label>
      <div className={`rounded-xl border border-[#45506a] bg-[#2a3242] p-4 ${draft.due_date ? "" : "opacity-50"}`}><label className="flex items-center justify-between gap-3"><span><span className="block text-sm font-bold">Receive message</span><span data-testid="reminder-account-email" className="text-xs text-slate-400">by email to {email}</span></span><input data-testid="checkbox-reminder-email" type="checkbox" disabled={!draft.due_date} checked={draft.reminder_channels.includes("email")} onChange={(e) => setDraft({ ...draft, reminder_channels: e.target.checked ? ["email"] : [], reminder_intervals: e.target.checked && draft.reminder_intervals.length === 0 ? ["1d"] : draft.reminder_intervals })} className="h-5 w-5 accent-[#ff2a85]" /></label>{!draft.due_date && <p className="mt-2 text-xs text-slate-500">Add a due date to set reminders.</p>}{draft.reminder_channels.includes("email") && <div data-testid="reminder-interval-menu" className="mt-3 grid grid-cols-2 gap-2">{reminderChoices.map((r) => <label key={r.value} data-testid={`checkbox-interval-${r.value}`} className="flex items-center gap-2 text-sm text-slate-200"><input type="checkbox" checked={draft.reminder_intervals.includes(r.value)} onChange={() => toggleInterval(r.value)} className="h-4 w-4 accent-[#ff2a85]" />{r.label}</label>)}</div>}</div>
    </div>
    <div className="flex gap-2 border-t border-[#45506a] px-5 py-3"><button data-testid="btn-cancel-mission" onClick={onClose} className="rounded-lg border border-[#45506a] px-5 py-3 text-sm font-bold uppercase text-slate-300">Cancel</button><button data-testid="btn-save-mission" disabled={!draft.title.trim() || pending} onClick={onSave} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#ff2a85] py-3 font-heading text-sm font-bold uppercase text-[#08070d] disabled:opacity-40">{pending ? "Saving…" : "Save mission"} <Check size={16} /></button></div>
  </div></div>;
}

function CategoryEditor({ draft, setDraft, editing, pending, onSave, onCancel, onDelete }: { draft: CategoryDraft; setDraft: (d: CategoryDraft) => void; editing: boolean; pending: boolean; onSave: () => void; onCancel: () => void; onDelete: (() => void) | null }) {
  const upload = (file: File | undefined) => { if (!file || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) return toast.error("Use a PNG, JPG or WEBP image"); if (file.size > 1_000_000) return toast.error("Icon must be under 1 MB"); const reader = new FileReader(); reader.onload = () => setDraft({ ...draft, custom_icon: String(reader.result) }); reader.readAsDataURL(file); };
  return <div data-testid="category-editor" className="flex flex-1 flex-col overflow-y-auto p-4">
    <div className="flex items-center justify-between"><h2 data-testid="category-editor-title" className="font-heading text-2xl font-black uppercase">{editing ? "Edit category" : "New category"}</h2><button data-testid="btn-cancel-category" onClick={onCancel} className="p-2 text-slate-400"><X size={20} /></button></div>
    <div className="mt-4 flex items-center gap-3"><span data-testid="category-preview" className="grid h-14 w-14 shrink-0 place-items-center rounded-xl text-white" style={{ backgroundColor: draft.color }}>{draft.custom_icon ? <img src={draft.custom_icon} alt="" className="h-8 w-8 object-contain" /> : <Glyph name={draft.icon} size={28} />}</span><input data-testid="input-new-category-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Category name" className={`${field} mt-0`} /></div>
    <div className={`${label} mt-5`}>Color</div><div className="mt-2 flex flex-wrap items-center gap-2">{swatches.map((s) => <button key={s} data-testid={`category-color-${s.slice(1)}`} onClick={() => setDraft({ ...draft, color: s })} className={`h-9 w-9 rounded-full ${draft.color === s ? "ring-2 ring-white ring-offset-2 ring-offset-[#323b4d]" : ""}`} style={{ backgroundColor: s }} />)}<input data-testid="input-category-color" type="color" value={draft.color} onChange={(e) => setDraft({ ...draft, color: e.target.value })} className="h-9 w-9 cursor-pointer rounded-full border-0 bg-transparent" title="Custom color" /></div>
    <div className={`${label} mt-5`}>Icon</div><div data-testid="category-icon-picker" className="mt-2 grid grid-cols-6 gap-2">{iconChoices.map(({ value, label: name }) => <button key={value} data-testid={`category-icon-select-${value}`} title={name} onClick={() => setDraft({ ...draft, icon: value, custom_icon: null })} className={`grid h-11 place-items-center rounded-lg ${draft.icon === value && !draft.custom_icon ? "text-white" : "bg-[#262e3d] text-slate-400"}`} style={draft.icon === value && !draft.custom_icon ? { backgroundColor: draft.color } : undefined}><Glyph name={value} size={20} /></button>)}</div>
    <label className="mt-4 flex cursor-pointer items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-cyan-300"><ImagePlus size={15} /> Upload my own icon<input data-testid="input-category-custom-icon" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => upload(e.target.files?.[0])} className="hidden" /></label>
    <div className="mt-auto flex gap-2 pt-6">{onDelete && <button data-testid="btn-delete-category" onClick={onDelete} className="rounded-lg border border-rose-400/50 px-4 text-rose-300"><Trash2 size={16} /></button>}<button data-testid="btn-save-category" disabled={!draft.name.trim() || pending} onClick={onSave} className="flex-1 rounded-lg bg-[#ff2a85] py-3 font-heading text-sm font-bold uppercase text-[#08070d] disabled:opacity-40">{pending ? "Saving…" : "Save category"}</button></div>
  </div>;
}
