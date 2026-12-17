import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Bookmark, CalendarDays, Clock, DollarSign, Lock, MapPin, Plus, Settings2, Users, X } from "lucide-react";
import { useMemo, useState } from "react";
import { apiGet, apiPost } from "@/lib/api";
import type { CalendarEntry, Category, Friend, FriendLocation, Mission as MissionT, FriendView as FriendViewData, Mission } from "@/lib/types";
import MissionMap from "@/components/MissionMap";
import ShareComposer from "@/components/ShareComposer";
import CalendarView from "@/components/CalendarView";
import { MissionPhotoImage } from "@/components/MissionPhoto";
import { CategoryGlyph, Glyph } from "@/components/categoryIcons";

type Panel = { kind: "closed" } | { kind: "list"; categoryId: string | null } | { kind: "upcoming" } | { kind: "mission"; missionId: string; back: Panel };
const DAY = 86400000;
const NO_RINGS = new Map<string, string>();
const fmtDate = (iso: string, allDay: boolean) => new Date(iso).toLocaleString(undefined, allDay ? { weekday: "short", month: "short", day: "numeric" } : { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const when = (m: Mission) => m.next_occurrence ?? m.due_date;
const priorityText: Record<string, { label: string; color: string } | undefined> = { high: { label: "High priority", color: "#ffb35c" }, critical: { label: "Critical", color: "#ff5c5c" } };

interface Props {
  friends: Friend[];
  myName: string;
  friendId: string;
  live: FriendLocation | undefined;
  onClose: () => void;
  onEditSettings: () => void;
}

/** A friend's page as they've allowed me to see it: their map, categories, upcoming events and calendar. */
export default function FriendView({ friends, myName, friendId, live, onClose, onEditSettings }: Props) {
  const { data, isLoading, isError } = useQuery({ queryKey: ["friend-view", friendId], queryFn: () => apiGet<FriendViewData>(`/friends/${friendId}/view`), refetchInterval: 60000 });
  const [panel, setPanel] = useState<Panel>({ kind: "closed" });
  const [placeId, setPlaceId] = useState<string | null>(null);
  const [showCalendar, setShowCalendar] = useState(false);
  const queryClient = useQueryClient();
  const join = useMutation({
    mutationFn: (missionId: string) => apiPost<MissionT>(`/friends/${friendId}/missions/${missionId}/copy`, {}),
    onSuccess: (m) => { ["missions", "calendar"].forEach((key) => void queryClient.invalidateQueries({ queryKey: [key] })); toast.success(`${m.title} added to your missions`); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Couldn't add it"),
  });
  const [compose, setCompose] = useState<{ point: { latitude: number; longitude: number } | null } | null>(null);
  const [focus, setFocus] = useState<{ point: [number, number]; key: number } | null>(null);
  const range = useMemo(() => { const s = new Date(Date.now() - 3600000); return { s: s.toISOString(), e: new Date(s.getTime() + 30 * DAY).toISOString() }; }, []);
  const upcoming = useQuery({ queryKey: ["friend-upcoming", friendId], queryFn: () => apiGet<CalendarEntry[]>(`/friends/${friendId}/calendar?start=${encodeURIComponent(range.s)}&end=${encodeURIComponent(range.e)}`), enabled: Boolean(data?.can_calendar) }).data ?? [];

  const friend = data?.friend;
  const categories = data?.categories ?? [];
  const missions = data?.missions ?? [];
  const places = data?.places ?? [];
  const categoryById = useMemo(() => new globalThis.Map<string, Category>(categories.map((c) => [c.id, c])), [categories]);
  const liveDots = useMemo(() => (live ? [live] : []), [live]);
  const selectedMission = panel.kind === "mission" ? missions.find((m) => m.id === panel.missionId) : undefined;
  const place = placeId ? places.find((p) => p.id === placeId) : undefined;
  const openMission = (id: string, back: Panel) => { if (missions.some((m) => m.id === id)) { setPlaceId(null); setPanel({ kind: "mission", missionId: id, back }); } };
  const toggle = (next: Panel) => setPanel((p) => (JSON.stringify(p) === JSON.stringify(next) ? { kind: "closed" } : next));
  const railBtn = (on: boolean) => `grid h-12 w-12 shrink-0 place-items-center rounded-xl text-white shadow-md transition-transform duration-150 active:scale-90 ${on ? "ring-2 ring-white ring-offset-2 ring-offset-[#3a4458]" : ""}`;
  const name = friend?.name ?? "Friend";
  const nothingShared = data && !data.can_map && !data.can_calendar;

  const Row = ({ m, at, back }: { m: Mission; at?: string; back: Panel }) => { const c = categoryById.get(m.category_id ?? ""); const t = at ?? when(m); return <li><button data-testid={`friend-mission-row-${m.id}`} onClick={() => openMission(m.id, back)} className="flex w-full items-center gap-3 border-b border-white/10 px-4 py-3 text-left active:bg-white/10">
    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-white" style={{ backgroundColor: c?.color ?? "#ff2a85" }}><CategoryGlyph category={c} size={16} /></span>
    <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{m.title}</span><span className="font-mono text-[10px] uppercase text-slate-300">{t ? fmtDate(t, m.all_day) : m.location || "No date"}</span></span></button></li>; };

  return <div data-testid="friend-view" className="fixed inset-0 z-[1200] overflow-hidden bg-[#c4c9c4] text-zinc-100">
    {data?.can_map ? <div className="absolute inset-0 left-16"><MissionMap missions={missions} places={places} placeRings={NO_RINGS} categories={categories} selectedId={selectedMission?.id ?? null} userPosition={null} focus={focus}
      onSelect={(id) => openMission(id, { kind: "closed" })} onSelectPlace={(id) => { setPlaceId(id); setPanel({ kind: "closed" }); }} onMapClick={(latitude, longitude) => { setPlaceId(null); if (data?.can_send) setCompose({ point: { latitude, longitude } }); }} friendLocations={liveDots} /></div>
      : <div className="absolute inset-0 left-16 grid place-items-center bg-gradient-to-b from-[#4b5672] to-[#353f57] p-8">
        {isLoading ? <span className="font-heading text-lg font-bold uppercase text-slate-200">Loading {name}'s page…</span>
          : <div data-testid="friend-view-map-locked" className="max-w-xs text-center"><Lock size={30} className="mx-auto text-[#9fb3e0]" /><h3 className="mt-3 font-heading text-2xl font-black uppercase">{isError ? "Couldn't load" : nothingShared ? `${name} isn't sharing yet` : "Map not shared"}</h3>
            <p className="mt-2 text-sm text-slate-300">{isError ? "Try again in a moment." : nothingShared ? `When ${name} lets you see their map or calendar, it'll show up here.` : `${name} shares their calendar with you, but not their map.`}</p>
            {data?.can_calendar && <button data-testid="friend-view-open-calendar-cta" onClick={() => setShowCalendar(true)} className="mt-4 rounded-full bg-white px-5 py-2 text-xs font-bold uppercase text-[#2f3850]">Open their calendar</button>}</div>}
      </div>}

    <nav data-testid="friend-view-rail" className="vq-safe-top vq-safe-bottom absolute inset-y-0 left-0 z-[20] flex w-16 flex-col items-center gap-2 overflow-y-auto border-r border-white/10 bg-[#3a4458] pb-3">
      <button data-testid="friend-view-back" title="Back to my map" onClick={onClose} className="mb-1 flex h-12 w-full shrink-0 items-center justify-center gap-0.5 border-b-[5px] border-[#9fb3e0] bg-[#68749a] text-white"><ArrowLeft size={16} /><Users size={20} fill="currentColor" strokeWidth={1.4} /></button>
      {friend && <span data-testid="friend-view-avatar" title={name} className="grid h-12 w-12 shrink-0 place-items-center rounded-full border-[3px] border-white text-white shadow-md" style={{ backgroundColor: friend.color }}><Glyph name={friend.icon} size={20} /></span>}
      {data?.can_map && <button data-testid="friend-rail-all" title="All missions" onClick={() => toggle({ kind: "list", categoryId: null })} className={`${railBtn(panel.kind === "list" && panel.categoryId === null)} bg-[#4d5872]`}><Glyph name="compass" size={20} /></button>}
      {data?.can_calendar && <button data-testid="friend-rail-upcoming" title="Upcoming events" onClick={() => toggle({ kind: "upcoming" })} className={`${railBtn(panel.kind === "upcoming")} bg-[#b06bff]`}><Glyph name="disco" size={24} /></button>}
      {data?.can_calendar && <button data-testid="friend-rail-calendar" title="Calendar" onClick={() => setShowCalendar(true)} className={`${railBtn(false)} bg-[#1b1920]`}><CalendarDays size={21} /></button>}
      {categories.length > 0 && data?.can_map && <div className="my-1 h-px w-8 shrink-0 bg-white/15" />}
      {data?.can_map && categories.map((c) => <button key={c.id} data-testid={`friend-rail-category-${c.id}`} title={c.name} onClick={() => toggle({ kind: "list", categoryId: c.id })} className={railBtn(panel.kind === "list" && panel.categoryId === c.id)} style={{ backgroundColor: c.color }}><CategoryGlyph category={c} size={22} /></button>)}
      <button data-testid="friend-view-settings" title={`Your settings for ${name}`} onClick={onEditSettings} className="mt-auto flex w-12 shrink-0 flex-col items-center gap-0.5 rounded-xl bg-white/10 py-2 text-[9px] font-bold uppercase text-slate-100 transition-transform active:scale-90"><Settings2 size={18} />Settings</button>
    </nav>

    <div className="vq-safe-top pointer-events-none absolute left-[4.75rem] right-3 top-0 z-[15] flex justify-end pt-3">
      <div data-testid="friend-view-header" className="pointer-events-auto flex min-w-0 items-center gap-2 rounded-full bg-[#3a4458]/95 py-1.5 pl-3 pr-1.5 shadow-lg backdrop-blur">
        <span className="min-w-0 truncate font-heading text-sm font-black uppercase">{name}'s {data?.can_map ? "map" : "page"}</span>
        {live && <button data-testid="friend-view-locate" onClick={() => setFocus({ point: [live.latitude, live.longitude], key: Date.now() })} className="flex items-center gap-1 rounded-full bg-[#10b981] px-2.5 py-1 text-[10px] font-bold uppercase text-[#06281c]"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#06281c]" />Live</button>}
        <button data-testid="friend-view-close" onClick={onClose} className="grid h-7 w-7 place-items-center rounded-full bg-white/10"><X size={14} /></button>
      </div>
    </div>

    {panel.kind !== "closed" && <aside data-testid="friend-view-drawer" className="vq-safe-top vq-safe-bottom vq-slide absolute inset-y-0 left-16 z-[10] flex w-[min(340px,calc(100vw-4rem))] flex-col bg-[#46526e]/[.97] shadow-[16px_0_40px_rgba(0,0,0,.3)] backdrop-blur-xl">
      {panel.kind === "list" && (() => { const c = panel.categoryId ? categoryById.get(panel.categoryId) : undefined; const rows = missions.filter((m) => panel.categoryId === null || m.category_id === panel.categoryId); return <>
        <div className="flex items-start justify-between gap-2 px-4 pb-3 pt-4"><div className="min-w-0"><div className="font-mono text-[10px] uppercase tracking-[.18em]" style={{ color: c?.color ?? "#9fb3e0" }}>{name}'s {c ? "category" : "missions"}</div><h2 data-testid="friend-drawer-title" className="truncate font-heading text-3xl font-black uppercase leading-tight">{c?.name ?? "All missions"}</h2></div><button data-testid="friend-drawer-close" onClick={() => setPanel({ kind: "closed" })} className="p-2 text-slate-300"><X size={20} /></button></div>
        <ul data-testid="friend-mission-list" className="flex-1 overflow-y-auto border-t border-white/10">{rows.map((m) => <Row key={m.id} m={m} back={panel} />)}{rows.length === 0 && <li className="px-4 py-8 text-center text-sm text-slate-300">Nothing to see here.</li>}</ul>
      </>; })()}

      {panel.kind === "upcoming" && <>
        <div className="flex items-start justify-between gap-2 px-4 pb-3 pt-4"><div><div className="font-mono text-[10px] uppercase tracking-[.18em] text-[#b06bff]">{name} · next 30 days</div><h2 data-testid="friend-upcoming-title" className="font-heading text-3xl font-black uppercase leading-tight">Upcoming</h2></div><button data-testid="friend-upcoming-close" onClick={() => setPanel({ kind: "closed" })} className="p-2 text-slate-300"><X size={20} /></button></div>
        <ul data-testid="friend-upcoming-list" className="flex-1 overflow-y-auto border-t border-white/10">{upcoming.map((e, i) => { const m = missions.find((x) => x.id === e.mission_id); return m ? <Row key={`${e.mission_id}-${i}`} m={m} at={e.at} back={panel} /> : null; })}{upcoming.length === 0 && <li data-testid="friend-upcoming-empty" className="px-4 py-8 text-center text-sm text-slate-300">Nothing in the next 30 days.</li>}</ul>
      </>}

      {panel.kind === "mission" && selectedMission && (() => { const m = selectedMission; const c = categoryById.get(m.category_id ?? ""); const t = when(m); const pr = priorityText[m.priority]; return <>
        <div className="flex items-center justify-between px-2 pt-3"><button data-testid="friend-mission-back" onClick={() => setPanel(panel.back)} className="flex items-center gap-1 p-2 text-sm font-semibold text-slate-200"><ArrowLeft size={16} /> {panel.back.kind === "upcoming" ? "Upcoming" : panel.back.kind === "list" ? "Back" : "Map"}</button><button onClick={() => setPanel({ kind: "closed" })} className="p-2 text-slate-300"><X size={20} /></button></div>
        <div data-testid="friend-mission-detail" className="flex-1 overflow-y-auto px-4 pb-6">
          <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[.18em]" style={{ color: c?.color ?? "#ff2a85" }}><CategoryGlyph category={c} size={12} />{c?.name ?? "Mission"}{m.is_event ? " · Event" : m.is_deadline ? " · Deadline" : ""}</div>
          <h2 data-testid="friend-mission-title" className="mt-1 font-heading text-3xl font-black uppercase leading-tight">{m.title}</h2>
          {pr && <div className="mt-1 text-sm font-bold" style={{ color: pr.color }}>{pr.label}</div>}
          <dl className="mt-3 space-y-2 text-sm">
            {t && <div className="flex items-start gap-2"><Clock size={15} className="mt-0.5 text-slate-300" /><dd data-testid="friend-mission-when">{m.is_deadline ? "Due " : ""}{fmtDate(t, m.all_day)}{m.end_date && !m.all_day ? ` – ${fmtTime(m.end_date)}` : ""}{m.schedule_type === "recurring" ? ` · repeats ${m.recurrence_freq}` : m.schedule_type === "multiple" ? ` · +${m.extra_dates.length} more dates` : ""}</dd></div>}
            {m.location && <div className="flex items-start gap-2"><MapPin size={15} className="mt-0.5 text-slate-300" /><dd data-testid="friend-mission-location">{m.location}</dd></div>}
            {m.cost !== null && <div className="flex items-start gap-2"><DollarSign size={15} className="mt-0.5 text-slate-300" /><dd data-testid="friend-mission-cost">{m.cost === 0 ? "Free" : `$${m.cost}`}</dd></div>}
          </dl>
          {m.has_photo && <MissionPhotoImage missionId={m.id} version={m.updated_at} path={`/friends/${friendId}/missions/${m.id}/photo`} />}
          {m.description && <p data-testid="friend-mission-description" className="mt-4 whitespace-pre-line text-[15px] leading-6 text-slate-200">{m.description}</p>}
          <button data-testid="friend-mission-join" disabled={join.isPending} onClick={() => join.mutate(m.id)} className="mt-5 mr-2 inline-flex items-center gap-1.5 rounded-full bg-[#ff2a85] px-4 py-2 text-xs font-bold uppercase text-[#1b1020] disabled:opacity-50"><Plus size={14} />{join.isPending ? "Adding…" : m.is_event ? "Join — add to my missions" : "Add to my missions"}</button>
          {m.latitude !== null && m.longitude !== null && <button data-testid="friend-mission-show-on-map" onClick={() => setFocus({ point: [m.latitude as number, m.longitude as number], key: Date.now() })} className="mt-5 rounded-full bg-white px-4 py-2 text-xs font-bold uppercase text-[#2f3850]">Show on map</button>}
        </div>
      </>; })()}
    </aside>}

    {place && <div data-testid="friend-place-card" className="vq-pop absolute bottom-0 left-[calc(4rem+0.75rem)] right-3 z-[12] mb-4 max-w-md rounded-2xl border-t-4 border-white bg-[#3a4458]/95 p-4 shadow-2xl backdrop-blur">
      <div className="flex items-start gap-3"><span className="vq-place shrink-0" style={{ width: 36, height: 36, background: place.color }}><Bookmark size={16} fill="currentColor" /></span><div className="min-w-0 flex-1"><div className="font-mono text-[10px] uppercase tracking-[.18em] text-slate-300">{name}'s saved place</div><h3 data-testid="friend-place-card-title" className="font-heading text-lg font-black uppercase">{place.name}</h3>{place.address && <p className="truncate text-sm text-slate-300">{place.address}</p>}</div><button data-testid="friend-place-card-close" onClick={() => setPlaceId(null)} className="p-1 text-slate-300"><X size={18} /></button></div>
      {missions.filter((m) => m.place_id === place.id).slice(0, 3).map((m) => <button key={m.id} onClick={() => openMission(m.id, { kind: "closed" })} className="mt-2 block w-full truncate rounded-lg bg-white/10 px-3 py-2 text-left text-sm font-semibold">{m.title}</button>)}
    </div>}

    {data?.can_send && <button data-testid="friend-view-send" title={`Send a mission to ${name}`} onClick={() => setCompose({ point: null })} className="vq-safe-bottom absolute bottom-5 right-4 z-[14] grid h-14 w-14 place-items-center rounded-full bg-[#ff2a85] text-[#1b1020] shadow-[0_8px_24px_rgba(255,42,133,.45)] transition-transform duration-150 active:scale-90"><Plus size={26} strokeWidth={2.6} /></button>}
    {compose && <ShareComposer friends={friends} myName={myName} friendId={friendId} point={compose.point} onClose={() => setCompose(null)} />}
    {showCalendar && data?.can_calendar && <CalendarView categories={categories} source={`/friends/${friendId}/calendar`} label={`${name}'s calendar`} onClose={() => setShowCalendar(false)} onOpenMission={(id) => { setShowCalendar(false); openMission(id, { kind: "closed" }); }} />}
  </div>;
}
