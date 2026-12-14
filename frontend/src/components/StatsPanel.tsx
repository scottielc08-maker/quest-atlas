import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Hourglass, Pencil, Plus, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Glyph, iconChoices } from "@/components/categoryIcons";
import { apiDelete, apiPatch, apiPost } from "@/lib/api";
import type { IconName, Stat } from "@/lib/types";

const timerEnd = (s: Stat) => (s.timer_started_at ? new Date(s.timer_started_at).getTime() + s.timer_minutes * 60000 : null);

/** Beep three times and vibrate so a finished timer is noticed even with the phone in a pocket. */
export function alarm() {
  try { navigator.vibrate?.([400, 150, 400, 150, 600]); } catch { /* not supported */ }
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    [0, 0.35, 0.7].forEach((t) => { const o = ctx.createOscillator(); const g = ctx.createGain(); o.frequency.value = 880; g.gain.setValueAtTime(0.25, ctx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.3); o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.3); });
  } catch { /* audio blocked */ }
}

/** Logs a completion the moment a running stat timer runs out (also catches timers that finished while the app was closed). */
export function useStatTimers(stats: Stat[]) {
  const queryClient = useQueryClient();
  useEffect(() => {
    const timers = stats.filter((s) => s.timer_minutes > 0 && s.timer_started_at && s.paused_remaining === null).map((s) => window.setTimeout(async () => {
      try {
        const updated = await apiPost<Stat>(`/stats/${s.id}/complete`);
        alarm();
        toast.success(updated.level > s.level ? `${s.name} leveled up! Level ${updated.level} 🎉` : `${s.name} +1 — nice work`);
      } catch { /* already logged elsewhere */ }
      void queryClient.invalidateQueries({ queryKey: ["stats"] });
    }, Math.max(0, (timerEnd(s) ?? 0) - Date.now() + 1500)));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [stats, queryClient]);
}

function Ring({ stat, size = 72 }: { stat: Stat; size?: number }) {
  const r = size / 2 - 6;
  const c = 2 * Math.PI * r;
  const pct = Math.min(1, stat.progress / stat.needed);
  return <div data-testid={`stat-ring-${stat.id}`} className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
    <svg width={size} height={size} className="-rotate-90"><circle cx={size / 2} cy={size / 2} r={r} fill="#141218" stroke="#3a3842" strokeWidth={7} /><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={stat.color} strokeWidth={7} strokeLinecap="round" strokeDasharray={`${c * pct} ${c}`} className="transition-[stroke-dasharray] duration-700" />{pct > 0 && <circle cx={size / 2 + r * Math.cos(2 * Math.PI * pct)} cy={size / 2 + r * Math.sin(2 * Math.PI * pct)} r={2.6} fill="#fff" />}</svg>
    <span className="absolute" style={{ color: stat.color }}><Glyph name={stat.icon} size={size * 0.3} /></span>
  </div>;
}

function TimerBar({ stat }: { stat: Stat }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = window.setInterval(() => tick((v) => v + 1), 1000); return () => window.clearInterval(t); }, []);
  const paused = stat.paused_remaining !== null;
  const left = paused ? (stat.paused_remaining ?? 0) * 1000 : Math.max(0, (timerEnd(stat) ?? Date.now()) - Date.now());
  const pct = 1 - left / (stat.timer_minutes * 60000);
  return <div data-testid={`stat-timer-${stat.id}`} className="mt-3 rounded-xl p-3" style={{ backgroundColor: `${stat.color}33` }}>
    <div className="flex items-center justify-between text-sm font-semibold text-white">{stat.name} window{paused ? " · paused" : ""} <span className="flex items-center gap-1 font-mono text-xs"><Hourglass size={14} />{Math.floor(left / 60000)}:{String(Math.floor((left % 60000) / 1000)).padStart(2, "0")}</span></div>
    <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-black/40"><div className="h-full rounded-full bg-white/90 transition-[width] duration-1000" style={{ width: `${pct * 100}%` }} /></div>
  </div>;
}

interface Draft { name: string; icon: IconName; color: string; timer_minutes: number }
const blank: Draft = { name: "", icon: "zap", color: "#7fd6c2", timer_minutes: 20 };
const colors = ["#e9a6c4", "#7fd6c2", "#b79cff", "#ffb35c", "#7cc4ff", "#f87171", "#facc15"];

export default function StatsPanel({ stats, onClose }: { stats: Stat[]; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string | null; draft: Draft } | null>(null);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["stats"] });
  const act = useMutation({ mutationFn: ({ id, action }: { id: string; action: "start" | "pause" | "cancel" | "complete" }) => apiPost<Stat>(`/stats/${id}/${action}`), onSuccess: (s, v) => { refresh(); if (v.action === "complete") toast.success(`${s.name} +1 — level ${s.level}`); }, onError: () => toast.error("Couldn't update that stat") });
  const save = useMutation({ mutationFn: () => (editing?.id ? apiPatch<Stat>(`/stats/${editing.id}`, editing.draft) : apiPost<Stat>("/stats", editing?.draft)), onSuccess: () => { setEditing(null); refresh(); toast.success("Stat saved"); }, onError: () => toast.error("Couldn't save stat") });

  if (editing) {
    const d = editing.draft;
    const set = (patch: Partial<Draft>) => setEditing({ ...editing, draft: { ...d, ...patch } });
    return <div data-testid="stat-editor" className="flex flex-1 flex-col overflow-y-auto p-4">
      <div className="flex items-center justify-between"><h2 className="font-heading text-2xl font-black uppercase">{editing.id ? "Edit stat" : "New stat"}</h2><button data-testid="stat-editor-close" onClick={() => setEditing(null)} className="p-2 text-slate-300"><X size={20} /></button></div>
      <input data-testid="input-stat-name" value={d.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Cardio" className="mt-4 h-12 rounded-xl border border-white/15 bg-white/10 px-3 text-base text-white outline-none focus:border-white/50" />
      <div className="mt-4 text-xs font-bold uppercase tracking-wider text-slate-300">Color</div>
      <div className="mt-2 flex flex-wrap gap-2">{colors.map((c) => <button key={c} data-testid={`stat-color-${c.slice(1)}`} onClick={() => set({ color: c })} className={`h-9 w-9 rounded-full ${d.color === c ? "ring-2 ring-white ring-offset-2 ring-offset-[#3b4660]" : ""}`} style={{ backgroundColor: c }} />)}</div>
      <div className="mt-4 text-xs font-bold uppercase tracking-wider text-slate-300">Icon</div>
      <div className="mt-2 grid grid-cols-6 gap-2">{iconChoices.map(({ value }) => <button key={value} data-testid={`stat-icon-${value}`} onClick={() => set({ icon: value })} className="grid h-10 place-items-center rounded-lg" style={d.icon === value ? { backgroundColor: d.color, color: "#141218" } : { backgroundColor: "#ffffff14", color: "#cbd5e1" }}><Glyph name={value} size={18} /></button>)}</div>
      <label className="mt-4 text-xs font-bold uppercase tracking-wider text-slate-300">Timer (minutes, 0 = no timer)<input data-testid="input-stat-timer" type="number" min={0} max={600} inputMode="numeric" value={d.timer_minutes} onChange={(e) => set({ timer_minutes: Math.max(0, Math.min(600, Number(e.target.value) || 0)) })} className="mt-2 h-12 w-full rounded-xl border border-white/15 bg-white/10 px-3 text-base text-white outline-none" /></label>
      <p className="mt-2 text-xs text-slate-400">With a timer, an activity only counts once the timer runs out.</p>
      <div className="mt-auto flex gap-2 pt-6">{editing.id && <button data-testid="btn-delete-stat" onClick={() => { if (window.confirm("Delete this stat and its progress?")) void apiDelete<void>(`/stats/${editing.id}`).then(() => { setEditing(null); refresh(); }); }} className="rounded-xl border border-rose-300/50 px-4 text-rose-200"><Trash2 size={16} /></button>}<button data-testid="btn-save-stat" disabled={!d.name.trim() || save.isPending} onClick={() => save.mutate()} className="flex-1 rounded-xl bg-[#ff2a85] py-3 font-heading font-bold uppercase text-[#141218] disabled:opacity-40">Save stat</button></div>
    </div>;
  }

  return <>
    <div className="flex items-start justify-between px-4 pb-3 pt-4"><div><div className="font-mono text-[10px] uppercase tracking-[.18em] text-[#b79cff]">Skills</div><h2 data-testid="stats-title" className="font-heading text-3xl font-black uppercase">Stats</h2></div><button data-testid="stats-close" onClick={onClose} className="p-2 text-slate-300"><X size={20} /></button></div>
    <div data-testid="stats-list" className="flex-1 space-y-3 overflow-y-auto px-3 pb-3">
      {stats.map((s) => { const paused = s.paused_remaining !== null && s.timer_minutes > 0;
        const running = (Boolean(s.timer_started_at) && s.timer_minutes > 0) || paused; const open = openId === s.id || running; return <div key={s.id} data-testid={`stat-card-${s.id}`} className={`rounded-2xl bg-[#1b1920] p-4 ${open ? "ring-2 ring-white/70" : ""}`}>
        <button onClick={() => setOpenId(open && !running ? null : s.id)} className="flex w-full items-center justify-between gap-3 text-left"><span><span data-testid={`stat-name-${s.id}`} className="block font-heading text-xl font-bold" style={{ color: s.color }}>{s.name}</span><span data-testid={`stat-level-${s.id}`} className="text-lg font-semibold text-white">Level {s.level}</span><span className="block font-mono text-[10px] uppercase text-slate-400">{s.progress}/{s.needed} to level {s.level + 1}</span></span><Ring stat={s} /></button>
        {running && <TimerBar stat={s} />}
        {open && <div className="mt-3 flex gap-2">
          {running ? <><button data-testid={paused ? `stat-resume-${s.id}` : `stat-pause-${s.id}`} onClick={() => act.mutate({ id: s.id, action: paused ? "start" : "pause" })} className="flex-1 rounded-xl py-2.5 text-sm font-bold uppercase text-[#141218]" style={{ backgroundColor: s.color }}>{paused ? "Resume" : "Pause"}</button><button data-testid={`stat-cancel-${s.id}`} onClick={() => act.mutate({ id: s.id, action: "cancel" })} className="rounded-xl border border-white/20 px-3 py-2.5 text-sm font-bold uppercase text-slate-200">Cancel</button></>
            : s.timer_minutes > 0 ? <><button data-testid={`stat-start-${s.id}`} onClick={() => act.mutate({ id: s.id, action: "start" })} className="flex-1 rounded-xl py-2.5 text-sm font-bold uppercase text-[#141218]" style={{ backgroundColor: s.color }}>Start {s.timer_minutes} min</button><button data-testid={`stat-complete-${s.id}`} onClick={() => act.mutate({ id: s.id, action: "complete" })} className="rounded-xl border border-white/20 px-3 py-2.5 text-xs font-bold uppercase text-slate-200">Log w/o timer</button></>
            : <button data-testid={`stat-complete-${s.id}`} onClick={() => act.mutate({ id: s.id, action: "complete" })} className="flex-1 rounded-xl py-2.5 text-sm font-bold uppercase text-[#141218]" style={{ backgroundColor: s.color }}>Log completion</button>}
          <button data-testid={`stat-edit-${s.id}`} onClick={() => setEditing({ id: s.id, draft: { name: s.name, icon: s.icon, color: s.color, timer_minutes: s.timer_minutes } })} className="rounded-xl border border-white/20 px-3 text-slate-200"><Pencil size={16} /></button>
        </div>}
      </div>; })}
    </div>
    <div className="border-t border-white/10 p-3"><button data-testid="btn-add-stat" onClick={() => setEditing({ id: null, draft: blank })} className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-white/25 py-3 text-sm font-bold uppercase text-slate-200"><Plus size={16} /> Add stat</button></div>
  </>;
}
