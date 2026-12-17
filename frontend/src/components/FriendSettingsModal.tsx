import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Bell, CalendarDays, Mail, MapPinned, Navigation, Send, Trash2, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { apiDelete, apiPatch } from "@/lib/api";
import type { AlertPref, Friend, FriendPatch, FriendSettings } from "@/lib/types";
import ColorPicker from "@/components/ColorPicker";
import IconPicker from "@/components/IconPicker";
import { Glyph } from "@/components/categoryIcons";

const privacy: Array<{ key: "allow_map" | "allow_location" | "allow_calendar" | "allow_missions"; label: string; hint: string; Icon: typeof MapPinned }> = [
  { key: "allow_map", label: "See my map", hint: "Your missions and saved places", Icon: MapPinned },
  { key: "allow_location", label: "See my live location", hint: "Where you are right now", Icon: Navigation },
  { key: "allow_calendar", label: "See my calendar", hint: "Your events and deadlines", Icon: CalendarDays },
  { key: "allow_missions", label: "Send me missions & events", hint: "They can drop plans into your list", Icon: Send },
];
const alerts: Array<{ value: AlertPref; label: string }> = [
  { value: "push", label: "Push" }, { value: "email", label: "Email" }, { value: "both", label: "Both" }, { value: "none", label: "Neither" },
];
const pick = (f: Friend): FriendSettings => ({ name: f.name, color: f.color, icon: f.icon, allow_map: f.allow_map, allow_location: f.allow_location, allow_calendar: f.allow_calendar, allow_missions: f.allow_missions, alert: f.alert });

/** First-time "Friend setup" and later "edit settings" for one friend. */
export default function FriendSettingsModal({ friend, onClose, onRemoved }: { friend: Friend; onClose: () => void; onRemoved?: () => void }) {
  const queryClient = useQueryClient();
  const firstTime = !friend.setup_done;
  const [d, setD] = useState<FriendSettings>(() => pick(friend));
  const set = (patch: Partial<FriendSettings>) => setD((v) => ({ ...v, ...patch }));
  const save = useMutation({
    mutationFn: (body: FriendPatch) => apiPatch<Friend>(`/friends/${friend.id}`, body),
    onSuccess: (_f, body) => { void queryClient.invalidateQueries({ queryKey: ["friends"] }); void queryClient.invalidateQueries({ queryKey: ["friend-locations"] }); if (body.name !== undefined) toast.success(firstTime ? `${d.name} is all set` : "Friend settings saved"); onClose(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Couldn't save"),
  });
  const remove = useMutation({
    mutationFn: () => apiDelete(`/friends/${friend.id}`),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ["friends"] }); toast.success(`${friend.name} removed`); onClose(); onRemoved?.(); },
  });
  // Closing the first-time setup still marks it done so it doesn't keep reopening.
  const dismiss = () => { if (firstTime) save.mutate({ setup_done: true }); else onClose(); };
  const lbl = "font-mono text-[10px] uppercase tracking-[.18em] text-slate-300";

  return <div data-testid="friend-settings-modal" className="fixed inset-0 z-[1280] flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:p-4" onClick={dismiss}>
    <div onClick={(e) => e.stopPropagation()} className="vq-safe-bottom vq-pop flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[28px] bg-[#46526e] shadow-2xl sm:rounded-[28px]">
      <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-5">
        <div className="flex min-w-0 items-center gap-3">
          <span data-testid="friend-settings-preview" className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl text-white shadow-lg" style={{ backgroundColor: d.color }}><Glyph name={d.icon} size={26} /></span>
          <div className="min-w-0"><div className="font-mono text-[10px] uppercase tracking-[.18em] text-[#9fb3e0]">{firstTime ? "New friend" : "Friend settings"}</div>
            <h2 data-testid="friend-settings-title" className="truncate font-heading text-2xl font-black uppercase leading-tight">{firstTime ? "Friend setup" : d.name}</h2></div>
        </div>
        <button data-testid="friend-settings-close" onClick={dismiss} className="p-2 text-slate-300"><X size={20} /></button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto border-t border-white/10 px-5 py-4">
        <label className="block"><span className={lbl}>Their name</span>
          <input data-testid="friend-settings-name" value={d.name} maxLength={40} onChange={(e) => set({ name: e.target.value })} className="mt-1.5 h-11 w-full rounded-xl border border-white/10 bg-white/10 px-3 text-white outline-none focus:border-white/40" /></label>

        <div><div className={`${lbl} mb-2`}>Color</div><ColorPicker testId="friend-color" value={d.color} onChange={(color) => set({ color })} swatchSize={26} /></div>
        <div><div className={`${lbl} mb-2`}>Icon</div><IconPicker testId="friend-icon" value={d.icon} color={d.color} onChange={(icon) => set({ icon })} /></div>

        <div><div className={lbl}>What {d.name || "they"} can do</div>
          <ul className="mt-2 overflow-hidden rounded-2xl bg-white/[.06]">{privacy.map(({ key, label, hint, Icon }) => <li key={key} className="border-b border-white/10 last:border-0">
            <button type="button" role="switch" aria-checked={d[key]} data-testid={`friend-toggle-${key}`} onClick={() => set({ [key]: !d[key] })} className="flex w-full items-center gap-3 px-3 py-3 text-left active:bg-white/5">
              <Icon size={17} className="shrink-0 text-slate-300" />
              <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-white">{label}</span><span className="block text-xs text-slate-400">{hint}</span></span>
              <span className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-150 ${d[key] ? "bg-[#ff2a85]" : "bg-white/20"}`}><span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-150 ${d[key] ? "translate-x-[22px]" : "translate-x-0.5"}`} /></span>
            </button></li>)}</ul>
          <p className="mt-2 text-xs text-slate-400">Live location shares while ViceQuest is open on your phone. Sending missions switches on in a later update.</p>
        </div>

        <div><div className={lbl}>When {d.name || "they"} share something with me</div>
          <div data-testid="friend-alert-options" className="mt-2 grid grid-cols-4 gap-1.5">{alerts.map(({ value, label }) => <button key={value} type="button" data-testid={`friend-alert-${value}`} onClick={() => set({ alert: value })}
            className={`flex flex-col items-center gap-1 rounded-xl py-2.5 text-xs font-bold uppercase transition-[background-color,transform] duration-150 active:scale-95 ${d.alert === value ? "bg-white text-[#2f3850]" : "bg-white/10 text-slate-200"}`}>
            {value === "push" ? <Bell size={15} /> : value === "email" ? <Mail size={15} /> : value === "both" ? <span className="flex"><Bell size={13} /><Mail size={13} /></span> : <X size={15} />}{label}</button>)}</div>
        </div>
      </div>

      <div className="flex gap-2 border-t border-white/10 p-4">
        {!firstTime && <button data-testid="friend-remove" title="Remove friend" onClick={() => { if (window.confirm(`Remove ${friend.name} as a friend? This removes you from their list too.`)) remove.mutate(); }} className="rounded-xl bg-white/10 px-3 text-rose-300"><Trash2 size={16} /></button>}
        <button data-testid="friend-settings-cancel" onClick={dismiss} className="rounded-xl bg-white/10 px-4 font-heading text-sm font-bold uppercase text-slate-100">{firstTime ? "Later" : "Cancel"}</button>
        <button data-testid="friend-settings-save" disabled={!d.name.trim() || save.isPending} onClick={() => save.mutate({ ...d, name: d.name.trim(), setup_done: true })} className="flex-1 rounded-xl bg-[#ff2a85] py-3 font-heading text-sm font-bold uppercase text-[#1b1020] transition-opacity disabled:opacity-50">{save.isPending ? "Saving…" : firstTime ? "Finish setup" : "Save settings"}</button>
      </div>
    </div>
  </div>;
}
