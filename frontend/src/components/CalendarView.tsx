import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Flag, Plus, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { apiGet } from "@/lib/api";
import type { CalendarEntry, Category } from "@/lib/types";
import { CategoryGlyph } from "@/components/categoryIcons";

const MONTHS_AHEAD = 24;
const pad = (n: number) => String(n).padStart(2, "0");
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const monthStart = (offset: number) => { const now = new Date(); return new Date(now.getFullYear(), now.getMonth() + offset, 1); };

function useMonthEntries(offset: number, source: string) {
  const first = monthStart(offset);
  const gridStart = new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay());
  const gridEnd = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + 42);
  return useQuery({
    queryKey: ["calendar", source, dayKey(first)],
    queryFn: () => apiGet<CalendarEntry[]>(`${source}?start=${encodeURIComponent(gridStart.toISOString())}&end=${encodeURIComponent(gridEnd.toISOString())}`),
    staleTime: 30_000,
  });
}

interface Props {
  categories: Category[];
  onClose: () => void;
  onOpenMission: (missionId: string) => void;
  /** Start a new event pre-set to this YYYY-MM-DD day (calendar stays open behind the form). */
  onNewOnDay?: (day: string) => void;
  /** Endpoint for entries (default: my own calendar). */
  source?: string;
  /** Small label above the month, e.g. "Bea's calendar". */
  label?: string;
}

/** Month-by-month calendar of every event and deadline, up to two years ahead. */
export default function CalendarView({ categories, onClose, onOpenMission, onNewOnDay, source = "/calendar", label = "Events & deadlines" }: Props) {
  const queryClient = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [selectedDay, setSelectedDay] = useState(() => dayKey(new Date()));
  const { data: entries = [], isLoading } = useMonthEntries(offset, source);
  const categoryById = useMemo(() => new globalThis.Map(categories.map((c) => [c.id, c])), [categories]);
  const strip = useRef<HTMLDivElement>(null);

  // Warm the next month so paging forward feels instant.
  useEffect(() => {
    const first = monthStart(offset + 1);
    const gridStart = new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay());
    const gridEnd = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + 42);
    void queryClient.prefetchQuery({ queryKey: ["calendar", source, dayKey(first)], queryFn: () => apiGet<CalendarEntry[]>(`${source}?start=${encodeURIComponent(gridStart.toISOString())}&end=${encodeURIComponent(gridEnd.toISOString())}`), staleTime: 30_000 });
    strip.current?.querySelector<HTMLElement>(`[data-month="${offset}"]`)?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  }, [offset, queryClient, source]);

  const first = monthStart(offset);
  const days = Array.from({ length: 42 }, (_, i) => new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay() + i));
  const byDay = useMemo(() => {
    const map = new globalThis.Map<string, CalendarEntry[]>();
    entries.forEach((e) => { const k = dayKey(new Date(e.at)); map.set(k, [...(map.get(k) ?? []), e]); });
    return map;
  }, [entries]);
  const today = dayKey(new Date());
  const dayEntries = byDay.get(selectedDay) ?? [];
  const monthCount = entries.filter((e) => new Date(e.at).getMonth() === first.getMonth()).length;
  const colorOf = (e: CalendarEntry) => categoryById.get(e.category_id ?? "")?.color ?? "#ff2a85";
  const time = (e: CalendarEntry) => (e.all_day ? "All day" : new Date(e.at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) + (e.end ? ` – ${new Date(e.end).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}` : ""));

  return <div data-testid="calendar-view" className="vq-safe-top vq-safe-bottom vq-slide fixed inset-0 z-[1260] flex flex-col overflow-y-auto overscroll-contain bg-[#46526e]/[.97] shadow-[16px_0_40px_rgba(0,0,0,.3)] backdrop-blur-xl">
    <div className="flex items-start justify-between gap-2 px-4 pb-3 pt-4">
      <div><div className="font-mono text-[10px] uppercase tracking-[.18em] text-[#ffb35c]">{label}</div>
        <h2 data-testid="calendar-month-title" className="font-heading text-3xl font-black uppercase leading-tight">{first.toLocaleDateString(undefined, { month: "long" })} <span className="text-slate-300">{first.getFullYear()}</span></h2>
        <p data-testid="calendar-month-count" className="text-xs text-slate-300">{isLoading ? "Loading…" : monthCount === 0 ? "Nothing booked this month" : `${monthCount} booked this month`}</p></div>
      <div className="flex items-center gap-1">
        <button data-testid="calendar-today" onClick={() => { setOffset(0); setSelectedDay(today); }} className="rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold uppercase text-slate-100 transition-transform active:scale-95">Today</button>
        <button data-testid="calendar-close" onClick={onClose} className="p-2 text-slate-300"><X size={20} /></button>
      </div>
    </div>

    <div ref={strip} data-testid="calendar-month-strip" className="flex gap-1.5 overflow-x-auto border-b border-white/10 px-4 pb-3 [scrollbar-width:none]">
      {Array.from({ length: MONTHS_AHEAD }, (_, i) => { const m = monthStart(i); return <button key={i} data-month={i} data-testid={`calendar-jump-${i}`} onClick={() => setOffset(i)}
        className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold uppercase transition-colors ${offset === i ? "bg-white text-[#2f3850]" : "bg-white/10 text-slate-200"}`}>{m.toLocaleDateString(undefined, { month: "short" })}{m.getMonth() === 0 || i === 0 ? ` ’${String(m.getFullYear()).slice(2)}` : ""}</button>; })}
    </div>

    <div className="flex items-center justify-between px-2 pt-1">
      <button data-testid="calendar-prev" disabled={offset <= -12} onClick={() => setOffset((o) => o - 1)} className="grid h-10 w-10 place-items-center rounded-full text-white transition-transform active:scale-90 disabled:opacity-30"><ChevronLeft size={22} /></button>
      <div className="grid flex-1 grid-cols-7 text-center font-mono text-[10px] uppercase tracking-wider text-slate-400">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <span key={d}>{d}</span>)}</div>
      <button data-testid="calendar-next" disabled={offset >= MONTHS_AHEAD - 1} onClick={() => setOffset((o) => o + 1)} className="grid h-10 w-10 place-items-center rounded-full text-white transition-transform active:scale-90 disabled:opacity-30"><ChevronRight size={22} /></button>
    </div>

    <div data-testid="calendar-grid" className="grid grid-cols-7 gap-1 px-3 pt-1">
      {days.map((d) => { const k = dayKey(d); const list = byDay.get(k) ?? []; const inMonth = d.getMonth() === first.getMonth(); const sel = k === selectedDay;
        return <button key={k} data-testid={`calendar-day-${k}`} onClick={() => { if (sel && list.length === 0 && onNewOnDay) onNewOnDay(k); else setSelectedDay(k); }}
          className={`relative flex h-[clamp(3.1rem,8.5dvh,5.5rem)] flex-col items-stretch overflow-hidden rounded-lg p-1 text-left transition-[background-color,transform] duration-150 active:scale-95 ${sel ? "bg-white/20 ring-2 ring-white" : inMonth ? "bg-white/[.06] active:bg-white/10" : "bg-transparent"}`}>
          <span className={`grid h-6 w-6 place-items-center self-start rounded-full text-xs font-bold ${k === today ? "bg-[#ff2a85] text-[#1b1020]" : inMonth ? "text-white" : "text-slate-500"}`}>{d.getDate()}</span>
          <span className="mt-0.5 flex flex-col gap-0.5">{list.slice(0, 3).map((e, i) => <span key={i} data-testid={`calendar-chip-${e.mission_id}-${k}`} className={`truncate rounded px-1 text-[9px] font-semibold leading-[14px] text-[#141218] ${inMonth ? "" : "opacity-50"} ${e.is_deadline ? "border border-dashed border-white/80 !text-white" : ""}`} style={e.is_deadline ? { backgroundColor: `${colorOf(e)}55` } : { backgroundColor: colorOf(e) }}>{e.title}</span>)}
            {list.length > 3 && <span className="px-1 text-[9px] font-bold text-slate-200">+{list.length - 3}</span>}</span>
        </button>; })}
    </div>

    <div data-testid="calendar-day-panel" className="mt-3 flex shrink-0 flex-col border-t border-white/10 pb-6">
      <div className="flex items-center justify-between gap-2 border-b border-white/10 py-2 pl-4 pr-3"><span className="font-mono text-[11px] uppercase tracking-[.18em] text-slate-200" data-testid="calendar-day-title">{new Date(`${selectedDay}T12:00`).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</span>{onNewOnDay && <button data-testid="calendar-add-on-day" onClick={() => onNewOnDay(selectedDay)} className="flex items-center gap-1 rounded-full bg-[#ff2a85] px-3 py-1.5 text-xs font-bold uppercase text-[#1b1020] transition-transform active:scale-95"><Plus size={14} /> Add</button>}</div>
      <ul>
        {dayEntries.length === 0 && <li><button data-testid="calendar-day-empty" disabled={!onNewOnDay} onClick={() => onNewOnDay?.(selectedDay)} className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-slate-200 active:bg-white/10"><span className="grid h-8 w-8 place-items-center rounded-lg border-2 border-dashed border-white/30"><Plus size={15} /></span>{onNewOnDay ? "Free day — tap to plan something" : "Nothing booked"}</button></li>}
        {dayEntries.map((e, i) => { const c = categoryById.get(e.category_id ?? ""); return <li key={i}><button data-testid={`calendar-entry-${e.mission_id}`} onClick={() => onOpenMission(e.mission_id)} className="flex w-full items-center gap-3 border-b border-white/10 px-4 py-3 text-left active:bg-white/10">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-white" style={{ backgroundColor: colorOf(e) }}><CategoryGlyph category={c} size={15} /></span>
          <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold text-white">{e.title}</span><span className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wide text-white">{e.is_deadline && <><Flag size={10} className="text-[#ffb35c]" /><span className="text-[#ffb35c]">Due</span></>}{time(e)}</span></span>
          <ChevronRight size={16} className="text-slate-400" /></button></li>; })}
      </ul>
    </div>
  </div>;
}
