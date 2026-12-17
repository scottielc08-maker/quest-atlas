import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Bookmark, Camera, Check, Heart, ImagePlus, MapPin, Plus, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { apiPatch, apiPost } from "@/lib/api";
import { enablePush } from "@/lib/push";
import ColorPicker from "@/components/ColorPicker";
import BusyWarning from "@/components/BusyWarning";
import HideFromFriends from "@/components/HideFromFriends";
import { compressPhoto } from "@/components/MissionPhoto";
import type { Category, Channel, Mission, Place, Priority, Profile, ReminderInterval, ScheduleType, Friend } from "@/lib/types";

export interface MissionDraft {
  title: string; description: string; category_id: string; location: string; latitude: number | null; longitude: number | null; place_id: string;
  priority: Priority; date: string; start_time: string; end_time: string; schedule_type: ScheduleType; recurrence_freq: "weekly" | "monthly";
  recurrence_weekdays: number[]; recurrence_month_days: number[]; extra_dates: string[]; cost: string; profile_id: string;
  include_in_upcoming: boolean; reminder_channels: Channel[]; reminder_intervals: ReminderInterval[];
  is_deadline: boolean; reminders_touched: boolean;
  /** New photo as a data URL ( = unchanged); has_photo = an existing saved photo; photo_removed = clear it on save. */
  photo: string; has_photo: boolean; photo_removed: boolean;
  hidden_from: string[];
}

export const emptyDraft: MissionDraft = { title: "", description: "", category_id: "", location: "", latitude: null, longitude: null, place_id: "", priority: "medium", date: "", start_time: "", end_time: "", schedule_type: "single", recurrence_freq: "weekly", recurrence_weekdays: [], recurrence_month_days: [], extra_dates: [], cost: "", profile_id: "", include_in_upcoming: true, reminder_channels: [], reminder_intervals: [], is_deadline: false, reminders_touched: false, photo: "", has_photo: false, photo_removed: false, hidden_from: [] };

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const toIso = (date: string, time: string) => new Date(`${date}T${time || "00:00"}`).toISOString();
const localDateTime = (iso: string) => { const x = new Date(iso); return `${ymd(x)}T${hm(x)}`; };

/** Reminders are on by default: 3 days before an event, 1 week before a deadline — until the user changes them. */
export function effectiveReminders(d: MissionDraft): { channels: Channel[]; intervals: ReminderInterval[] } {
  if (d.reminders_touched) return { channels: d.reminder_channels, intervals: d.reminder_intervals };
  if (!(d.date || d.start_time || d.end_time)) return { channels: [], intervals: [] };
  return { channels: ["push", "email"], intervals: [d.is_deadline ? "1w" : "3d"] };
}

/** A mission with a date or a start/end time is an event; otherwise it's a regular mission. */
export function draftToPayload(d: MissionDraft) {
  const hasDate = Boolean(d.date || d.start_time || d.end_time);
  const isEvent = hasDate && !d.is_deadline;
  const date = d.date || ymd(new Date());
  const start = hasDate ? toIso(date, d.is_deadline ? d.start_time || "23:59" : d.start_time) : null;
  let end: string | null = null;
  if (isEvent && d.end_time) {
    const endDate = new Date(`${date}T${d.end_time}`);
    if (start && endDate.getTime() < new Date(start).getTime()) endDate.setDate(endDate.getDate() + 1);
    end = endDate.toISOString();
  }
  const cost = d.cost.trim() === "" ? null : Number(d.cost.replace(/[^0-9.]/g, ""));
  return {
    title: d.title.trim(), description: d.description, category_id: d.category_id || null, location: d.location, latitude: d.latitude, longitude: d.longitude, place_id: d.place_id || null,
    priority: d.priority, due_date: start, end_date: end, all_day: isEvent && !d.start_time, is_deadline: hasDate && d.is_deadline, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    schedule_type: isEvent ? d.schedule_type : "single", recurrence_freq: isEvent && d.schedule_type === "recurring" ? d.recurrence_freq : null,
    recurrence_weekdays: d.recurrence_weekdays, recurrence_month_days: d.recurrence_month_days,
    extra_dates: isEvent && d.schedule_type === "multiple" ? d.extra_dates.filter(Boolean).map((x) => new Date(x).toISOString()) : [],
    cost: cost !== null && Number.isFinite(cost) ? cost : null, profile_id: d.profile_id || null, include_in_upcoming: d.include_in_upcoming,
    reminder_channels: hasDate ? effectiveReminders(d).channels : [], reminder_intervals: hasDate ? effectiveReminders(d).intervals : [],
    hidden_from: d.hidden_from,
    ...(d.photo ? { photo: d.photo } : d.photo_removed ? { photo: "" } : {}),
  };
}

export function missionToDraft(m: Mission): MissionDraft {
  const start = m.due_date ? new Date(m.due_date) : null;
  return {
    title: m.title, description: m.description, category_id: m.category_id ?? "", location: m.location, latitude: m.latitude, longitude: m.longitude, place_id: m.place_id ?? "",
    priority: m.priority, date: start ? ymd(start) : "", start_time: start && !m.all_day ? hm(start) : "", end_time: m.end_date ? hm(new Date(m.end_date)) : "",
    schedule_type: m.schedule_type, recurrence_freq: m.recurrence_freq ?? "weekly", recurrence_weekdays: m.recurrence_weekdays, recurrence_month_days: m.recurrence_month_days,
    extra_dates: m.extra_dates.map(localDateTime), cost: m.cost === null ? "" : String(m.cost), profile_id: m.profile_id ?? "", include_in_upcoming: m.include_in_upcoming,
    reminder_channels: m.reminder_channels, reminder_intervals: m.reminder_intervals, is_deadline: m.is_deadline, reminders_touched: true, photo: "", has_photo: m.has_photo, photo_removed: false, hidden_from: m.hidden_from ?? [],
  };
}

const reminderChoices: Array<{ value: ReminderInterval; label: string }> = [{ value: "at_deadline", label: "When it starts" }, { value: "15m", label: "15 min prior" }, { value: "1h", label: "1 hour prior" }, { value: "6h", label: "6 hours prior" }, { value: "1d", label: "1 day prior" }, { value: "3d", label: "3 days prior" }, { value: "1w", label: "1 week prior" }];
const priorities: Array<{ value: Priority; label: string; color: string }> = [{ value: "medium", label: "Standard", color: "#7fd6c2" }, { value: "high", label: "High", color: "#ffb35c" }, { value: "critical", label: "Critical", color: "#ff5c8a" }];
const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const field = "mt-1.5 h-12 w-full rounded-2xl border border-white/15 bg-white/10 px-4 text-base text-white placeholder:text-slate-400 outline-none transition-colors focus:border-[#ff7ab0] focus:bg-white/15";
const lbl = "block text-[11px] font-bold uppercase tracking-[.12em] text-slate-300";
const chip = (on: boolean) => `rounded-full px-3.5 py-2 text-sm font-semibold transition-transform active:scale-95 ${on ? "bg-white text-[#2f3850]" : "bg-white/10 text-slate-200"}`;

interface Props {
  draft: MissionDraft; setDraft: (d: MissionDraft) => void; categories: Category[]; profiles: Profile[]; places: Place[]; email: string; editing: boolean; pending: boolean;
  pushReady: boolean; editingId?: string | null; friends?: Friend[]; onClose: () => void; onSave: () => void; onOpenScanner: () => void;
}

export default function MissionForm({ draft: d, setDraft, categories, profiles, places, email, editing, pending, pushReady, editingId = null, friends = [], onClose, onSave, onOpenScanner }: Props) {
  const queryClient = useQueryClient();
  const [newPerson, setNewPerson] = useState<{ name: string; heart_color: string } | null>(null);
  const set = (patch: Partial<MissionDraft>) => setDraft({ ...d, ...patch });
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const hasDate = Boolean(d.date || d.start_time || d.end_time);
  const isEvent = hasDate && !d.is_deadline;
  const rem = effectiveReminders(d);
  const setRem = (channels: Channel[], intervals: ReminderInterval[]) => set({ reminders_touched: true, reminder_channels: channels, reminder_intervals: intervals });
  const addPerson = useMutation({ mutationFn: () => apiPost<Profile>("/profiles", newPerson), onSuccess: (p) => { void queryClient.invalidateQueries({ queryKey: ["profiles"] }); set({ profile_id: p.id }); setNewPerson(null); }, onError: () => toast.error("Couldn't add that person") });
  const recolor = (p: Profile, heart_color: string) => void apiPatch<Profile>(`/profiles/${p.id}`, { heart_color }).then(() => queryClient.invalidateQueries({ queryKey: ["profiles"] }));
  const togglePush = async () => {
    if (rem.channels.includes("push")) return setRem(rem.channels.filter((c) => c !== "push"), rem.intervals);
    try {
      if (!pushReady) { await enablePush(); void queryClient.invalidateQueries({ queryKey: ["push"] }); toast.success("Phone notifications on"); }
      setRem([...rem.channels, "push"], rem.intervals.length ? rem.intervals : [d.is_deadline ? "1w" : "3d"]);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't turn on notifications"); }
  };
  const profile = profiles.find((p) => p.id === d.profile_id);

  return <div data-testid="modal-mission-form" className="fixed inset-0 z-[1270] flex items-end justify-center bg-black/50 backdrop-blur-[2px] sm:items-center"><div className="vq-safe-bottom vq-pop flex max-h-[94dvh] w-full max-w-xl flex-col rounded-t-[28px] bg-gradient-to-b from-[#4a5675] to-[#3b4660] shadow-2xl sm:rounded-[28px]">
    <div className="flex items-center justify-between px-5 pb-2 pt-4"><div><div className="mx-auto mb-2 h-1 w-10 rounded-full bg-white/30 sm:hidden" /><h2 data-testid="mission-form-title" className="font-heading text-2xl font-black uppercase tracking-tight">{editing ? "Edit mission" : "New mission"}</h2><p data-testid="mission-form-required-note" className="text-xs text-slate-300">Just a title is enough — the rest is optional.</p></div><button data-testid="mission-form-close" onClick={onClose} className="grid h-10 w-10 place-items-center rounded-full bg-white/10 text-slate-200"><X size={18} /></button></div>
    <div className="flex-1 space-y-5 overflow-y-auto px-5 py-3">
      <label className={lbl}>Title *<input data-testid="input-mission-title" autoFocus value={d.title} onChange={(e) => set({ title: e.target.value })} placeholder="What's the mission?" className={field} /></label>
      <button data-testid="btn-open-poster-scanner-from-form" onClick={onOpenScanner} className="flex items-center gap-2 rounded-full bg-[#7fe3f0]/15 px-3.5 py-2 text-sm font-semibold text-[#9cecf5]"><ImagePlus size={15} /> Fill in from a poster</button>
      <PhotoField d={d} set={set} />
      <label className={lbl}>Details<textarea data-testid="input-mission-description" value={d.description} onChange={(e) => set({ description: e.target.value })} rows={2} className={`${field} h-auto py-3`} /></label>

      <div><span className={lbl}>Priority</span><div data-testid="priority-pills" className="mt-2 flex flex-wrap gap-2">{priorities.map((p) => <button key={p.value} data-testid={`priority-${p.value}`} onClick={() => set({ priority: p.value })} className="rounded-full px-4 py-2 text-sm font-bold transition-transform active:scale-95" style={d.priority === p.value ? { backgroundColor: p.color, color: "#1f2435" } : { backgroundColor: "#ffffff1a", color: "#e2e8f0" }}>{p.label}</button>)}</div></div>

      <div className="grid grid-cols-2 gap-3"><label className={lbl}>Category<select data-testid="select-mission-category" value={d.category_id} onChange={(e) => set({ category_id: e.target.value })} className={field}>{!categories.some((c) => c.name.toLowerCase() === "general") && <option value="">General</option>}{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label className={lbl}>Cost<input data-testid="input-mission-cost" inputMode="decimal" value={d.cost} onChange={(e) => set({ cost: e.target.value })} placeholder="$0" className={field} /></label></div>

      <div><span className={lbl}>Who's it for?</span><div data-testid="profile-picker" className="mt-2 flex flex-wrap items-center gap-2">
        <button data-testid="profile-none" onClick={() => set({ profile_id: "" })} className={chip(!d.profile_id)}>Just me</button>
        {profiles.map((p) => <button key={p.id} data-testid={`profile-chip-${p.id}`} onClick={() => set({ profile_id: p.id })} className={`${chip(d.profile_id === p.id)} flex items-center gap-1.5`}><Heart size={14} fill={p.heart_color} stroke={p.heart_color} />{p.name}</button>)}
        <button data-testid="btn-new-profile" onClick={() => setNewPerson({ name: "", heart_color: "#ff4d8d" })} className="flex items-center gap-1 rounded-full border border-dashed border-white/30 px-3 py-2 text-sm text-slate-200"><Plus size={14} /> Person</button>
      </div>
        {profile && <div className="mt-3 rounded-2xl bg-white/5 p-3"><div className="mb-2 text-xs text-slate-300">Heart color for {profile.name}</div><ColorPicker testId="input-profile-color" swatchSize={24} value={profile.heart_color} onChange={(c) => recolor(profile, c)} /></div>}
        {newPerson && <div data-testid="new-profile-form" className="mt-2 flex items-center gap-2"><input data-testid="input-profile-name" autoFocus value={newPerson.name} onChange={(e) => setNewPerson({ ...newPerson, name: e.target.value })} placeholder="Name" className={`${field} mt-0`} /><Heart size={26} className="shrink-0" fill={newPerson.heart_color} stroke={newPerson.heart_color} /><button data-testid="btn-save-profile" disabled={!newPerson.name.trim()} onClick={() => addPerson.mutate()} className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-white text-[#2f3850] disabled:opacity-40"><Check size={18} /></button></div>}
        {newPerson && <div className="mt-2"><ColorPicker testId="input-new-profile-color" swatchSize={24} value={newPerson.heart_color} onChange={(c) => setNewPerson({ ...newPerson, heart_color: c })} /></div>}
      </div>

      <div><label className={lbl}>Location<input data-testid="input-mission-location" value={d.location} onChange={(e) => set({ location: e.target.value, latitude: null, longitude: null, place_id: "" })} placeholder="Address or place name" className={field} /></label>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {places.length > 0 && <select data-testid="select-saved-place" value={d.place_id} onChange={(e) => { const p = places.find((x) => x.id === e.target.value); set(p ? { place_id: p.id, location: p.address || p.name, latitude: p.latitude, longitude: p.longitude } : { place_id: "" }); }} className="h-9 rounded-full bg-white/10 px-3 text-sm text-slate-100 outline-none"><option value="">Saved places…</option>{places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
          {d.latitude !== null && <span data-testid="mission-coordinate-attached" className="flex items-center gap-1 text-xs font-semibold text-emerald-300">{d.place_id ? <Bookmark size={12} /> : <MapPin size={12} />} Pin set</span>}
        </div></div>

      <div className="rounded-3xl bg-white/[.07] p-4">
        <div className="flex items-center justify-between gap-2"><span className={lbl}>When</span><div className="flex gap-1.5"><button data-testid="when-event" onClick={() => set({ is_deadline: false })} className={chip(!d.is_deadline)}>Event</button><button data-testid="when-deadline" onClick={() => set({ is_deadline: true, schedule_type: "single", end_time: "" })} className={chip(d.is_deadline)}>Deadline</button></div></div><p className="mt-1 text-xs text-slate-400">{d.is_deadline ? "A due-by date — stays a regular mission." : "Adding a date or time makes this an event."}</p>
        <label className="mt-2 block text-[11px] text-slate-300">Date<input data-testid="input-mission-date" type="date" value={d.date} onChange={(e) => set({ date: e.target.value })} className={`${field} text-sm`} /></label><div className="mt-2 grid grid-cols-2 gap-2"><label className="text-[11px] text-slate-300">{d.is_deadline ? "Due by (optional)" : "Start"}<input data-testid="input-mission-start" type="time" value={d.start_time} onChange={(e) => set({ start_time: e.target.value })} className={`${field} px-2 text-sm`} /></label>{!d.is_deadline && <label className="text-[11px] text-slate-300">End<input data-testid="input-mission-end" type="time" value={d.end_time} onChange={(e) => set({ end_time: e.target.value })} className={`${field} px-2 text-sm`} /></label>}</div>
        {d.date && <BusyWarning date={d.date} start={d.start_time} end={d.is_deadline ? "" : d.end_time} excludeId={editingId} />}
        {isEvent && <>
          <div className="mt-3 flex gap-2">{(["single", "recurring", "multiple"] as ScheduleType[]).map((t) => <button key={t} data-testid={`schedule-${t}`} onClick={() => set({ schedule_type: t })} className={chip(d.schedule_type === t)}>{t === "single" ? "One time" : t === "recurring" ? "Repeats" : "Several dates"}</button>)}</div>
          {d.schedule_type === "recurring" && <div className="mt-3"><div className="flex gap-2">{(["weekly", "monthly"] as const).map((f) => <button key={f} data-testid={`recurrence-${f}`} onClick={() => set({ recurrence_freq: f })} className={chip(d.recurrence_freq === f)}>{f === "weekly" ? "Weekly" : "Monthly"}</button>)}</div>
            {d.recurrence_freq === "weekly" ? <div data-testid="weekday-picker" className="mt-2 flex flex-wrap gap-1.5">{weekdays.map((w, i) => <button key={w} data-testid={`weekday-${i}`} onClick={() => set({ recurrence_weekdays: toggle(d.recurrence_weekdays, i) })} className={`h-10 w-11 rounded-xl text-sm font-bold ${d.recurrence_weekdays.includes(i) ? "bg-[#ff7ab0] text-[#2f1a26]" : "bg-white/10 text-slate-200"}`}>{w}</button>)}</div>
              : <div data-testid="monthday-picker" className="mt-2 grid grid-cols-7 gap-1.5">{Array.from({ length: 31 }, (_, i) => i + 1).map((n) => <button key={n} data-testid={`monthday-${n}`} onClick={() => set({ recurrence_month_days: toggle(d.recurrence_month_days, n) })} className={`h-9 rounded-lg text-sm font-semibold ${d.recurrence_month_days.includes(n) ? "bg-[#ff7ab0] text-[#2f1a26]" : "bg-white/10 text-slate-200"}`}>{n}</button>)}</div>}
            <p className="mt-2 text-xs text-slate-400">Starts from the date above (today if blank).</p></div>}
          {d.schedule_type === "multiple" && <div data-testid="extra-dates" className="mt-3 space-y-2"><p className="text-xs text-slate-400">The date and time above, plus these (each with its own time):</p>{d.extra_dates.map((x, i) => <div key={i} className="flex gap-2"><input data-testid={`input-extra-date-${i}`} type="datetime-local" value={x} onChange={(e) => set({ extra_dates: d.extra_dates.map((v, j) => (j === i ? e.target.value : v)) })} className={`${field} mt-0 min-w-0 text-sm`} /><button data-testid={`remove-extra-date-${i}`} onClick={() => set({ extra_dates: d.extra_dates.filter((_, j) => j !== i) })} className="grid w-12 place-items-center rounded-2xl bg-white/10"><X size={16} /></button></div>)}<button data-testid="btn-add-extra-date" onClick={() => set({ extra_dates: [...d.extra_dates, ""] })} className="flex items-center gap-1 rounded-full bg-white/10 px-3 py-2 text-sm text-slate-200"><Plus size={14} /> Add date</button></div>}
          <label className="mt-3 flex items-center gap-2 text-sm text-slate-200"><input data-testid="checkbox-include-upcoming" type="checkbox" checked={d.include_in_upcoming} onChange={(e) => set({ include_in_upcoming: e.target.checked })} className="h-4 w-4 accent-[#ff7ab0]" /> Show in Upcoming events</label>
        </>}
      </div>

      <div className={`rounded-3xl bg-white/[.07] p-4 ${hasDate ? "" : "opacity-50"}`}>
        <span className={lbl}>Receive message</span>
        {!hasDate ? <p className="mt-1 text-xs text-slate-400">Add a date, time or deadline to get reminders.</p> : <>
          <div className="mt-2 flex flex-wrap gap-2"><button data-testid="checkbox-reminder-push" onClick={() => void togglePush()} className={chip(rem.channels.includes("push"))}>📱 Phone pop-up</button><button data-testid="checkbox-reminder-email" onClick={() => setRem(toggle(rem.channels, "email" as Channel), rem.intervals.length ? rem.intervals : [d.is_deadline ? "1w" : "3d"])} className={chip(rem.channels.includes("email"))}>✉️ Email</button></div>
          {rem.channels.includes("email") && <p data-testid="reminder-account-email" className="mt-1.5 text-xs text-slate-400">Emails go to {email}</p>}
          {rem.channels.length > 0 && <div data-testid="reminder-interval-menu" className="mt-3 flex flex-wrap gap-2">{reminderChoices.map((r) => <button key={r.value} data-testid={`checkbox-interval-${r.value}`} onClick={() => setRem(rem.channels, toggle(rem.intervals, r.value))} className={chip(rem.intervals.includes(r.value))}>{r.label}</button>)}</div>}
        </>}
      </div>
      <HideFromFriends friends={friends} value={d.hidden_from} onChange={(hidden_from) => set({ hidden_from })} testId="mission-hide-from-friends" />
    </div>
    <div className="flex gap-2 px-5 py-3"><button data-testid="btn-cancel-mission" onClick={onClose} className="rounded-2xl bg-white/10 px-5 py-3.5 text-sm font-bold uppercase text-slate-200">Cancel</button><button data-testid="btn-save-mission" disabled={!d.title.trim() || pending} onClick={onSave} className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-[#ff2a85] py-3.5 font-heading text-sm font-bold uppercase text-[#1b1020] shadow-[0_6px_20px_rgba(255,42,133,.35)] disabled:opacity-40">{pending ? "Saving…" : "Save mission"} <Check size={16} /></button></div>
  </div></div>;
}

function PhotoField({ d, set }: { d: MissionDraft; set: (patch: Partial<MissionDraft>) => void }) {
  const [busy, setBusy] = useState(false);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try { set({ photo: await compressPhoto(file), photo_removed: false }); } catch { toast.error("Couldn't read that photo"); } finally { setBusy(false); }
  };
  const showing = d.photo || (d.has_photo && !d.photo_removed);
  return <div data-testid="mission-photo-field"><span className={lbl}>Photo</span>
    {showing ? <div className="relative mt-2 w-fit">
      {d.photo ? <img data-testid="mission-photo-preview" src={d.photo} alt="Mission photo" className="h-28 rounded-2xl object-cover" /> : <span data-testid="mission-photo-saved-note" className="block rounded-2xl bg-white/10 px-4 py-3 text-sm text-slate-200">Photo attached</span>}
      <button data-testid="mission-photo-remove" onClick={() => set({ photo: "", photo_removed: true })} className="absolute -right-2 -top-2 grid h-7 w-7 place-items-center rounded-full bg-[#2f3850] text-white shadow"><X size={14} /></button>
    </div> : <label data-testid="mission-photo-add" className="mt-2 flex w-fit cursor-pointer items-center gap-2 rounded-full bg-white/10 px-3.5 py-2 text-sm font-semibold text-slate-100 transition-transform active:scale-95"><Camera size={15} /> {busy ? "Adding…" : "Add a photo"}
      <input data-testid="mission-photo-input" type="file" accept="image/*" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} /></label>}
  </div>;
}
