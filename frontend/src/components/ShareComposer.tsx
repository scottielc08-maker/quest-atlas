import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Heart, MapPin, Send, Sparkles, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { apiPost } from "@/lib/api";
import type { Friend, Mission, Share, ShareCreate, ShareKind } from "@/lib/types";
import { Glyph } from "@/components/categoryIcons";

interface Props {
  friends: Friend[];
  myName: string;
  /** Share this existing mission… */
  mission?: Mission;
  /** …or compose a new one (friend's map "+"), optionally at a tapped point. */
  point?: { latitude: number; longitude: number } | null;
  /** Lock the recipient (when opened from a friend's page). */
  friendId?: string;
  onClose: () => void;
}

const field = "mt-1.5 h-11 w-full rounded-xl border border-white/10 bg-white/10 px-3 text-[15px] text-white outline-none focus:border-white/40";
const lbl = "font-mono text-[10px] uppercase tracking-[.18em] text-slate-300";
const toIso = (date: string, time: string) => (date ? new Date(`${date}T${time || "00:00"}`).toISOString() : null);

/** Share menu: send a mission/event to a friend as a Suggestion or an Invite. */
export default function ShareComposer({ friends, myName, mission, point = null, friendId, onClose }: Props) {
  const [toIds, setToIds] = useState<string[]>(friendId ? [friendId] : friends.length === 1 ? [friends[0].id] : []);
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<ShareKind>(mission?.is_event ? "invite" : "suggest");
  const [appreciate, setAppreciate] = useState(false);
  const [message, setMessage] = useState("");
  const [draft, setDraft] = useState({ title: "", description: "", location: "", date: "", start: "", end: "", cost: "" });
  const recipients = friends.filter((f) => toIds.includes(f.id));
  const recipient = recipients[0];
  const names = recipients.map((f) => f.name).join(", ");

  const send = useMutation({
    mutationFn: async () => {
      const body: ShareCreate = { kind, appreciate, message: message.trim() };
      if (mission) body.mission_id = mission.id;
      else body.mission = {
        title: draft.title.trim(), description: draft.description.trim(), location: draft.location.trim() || (point ? "Dropped pin" : ""),
        latitude: point?.latitude ?? null, longitude: point?.longitude ?? null,
        due_date: toIso(draft.date, draft.start), end_date: draft.end && draft.date ? toIso(draft.date, draft.end) : null, all_day: Boolean(draft.date && !draft.start),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, cost: draft.cost === "" ? null : Number(draft.cost),
      };
      if (toIds.length > 1) body.group_id = crypto.randomUUID();
      // One share per friend; collect who couldn't receive it instead of failing the whole group.
      const results = await Promise.allSettled(toIds.map((id) => apiPost<Share>(`/friends/${id}/shares`, body)));
      const failed = results.flatMap((r, i) => (r.status === "rejected" ? [`${friends.find((f) => f.id === toIds[i])?.name ?? "A friend"}: ${r.reason instanceof Error ? r.reason.message : "couldn't send"}`] : []));
      if (failed.length === results.length) throw new Error(failed.join(" · "));
      return failed;
    },
    onSuccess: (failed) => { const sentTo = recipients.length - failed.length; toast.success(`${kind === "invite" ? "Invite" : "Suggestion"} sent to ${sentTo === 1 && !failed.length ? recipient?.name : `${sentTo} friends`}`); failed.forEach((f) => toast.error(f)); void queryClient.invalidateQueries({ queryKey: ["shares-sent"] }); onClose(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Couldn't send"),
  });
  const ready = toIds.length > 0 && (mission ? true : draft.title.trim().length > 0);
  const set = (patch: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...patch }));

  return <div data-testid="share-composer" className="fixed inset-0 z-[1290] flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
    <div onClick={(e) => e.stopPropagation()} className="vq-safe-bottom vq-pop flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[28px] bg-[#46526e] shadow-2xl sm:rounded-[28px]">
      <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-5">
        <div className="min-w-0"><div className="font-mono text-[10px] uppercase tracking-[.18em] text-[#9fb3e0]">{mission ? (toIds.length > 1 ? `Share with ${names}` : "Share") : recipient ? `Send to ${recipient.name}'s map` : "Send to a friend"}</div>
          <h2 data-testid="share-composer-title" className="truncate font-heading text-2xl font-black uppercase leading-tight">{mission?.title ?? "New mission"}</h2></div>
        <button data-testid="share-composer-close" onClick={onClose} className="p-2 text-slate-300"><X size={20} /></button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto border-t border-white/10 px-5 py-4">
        {!friendId && <div><div className={lbl}>Send to {toIds.length > 1 ? `· group invite (${toIds.length})` : "· pick one or more"}</div>
          <div data-testid="share-friend-picker" className="mt-2 flex flex-wrap gap-2">{friends.map((f) => <button key={f.id} type="button" role="checkbox" aria-checked={toIds.includes(f.id)} data-testid={`share-friend-${f.id}`} onClick={() => setToIds((ids) => (ids.includes(f.id) ? ids.filter((x) => x !== f.id) : [...ids, f.id]))}
            className={`flex items-center gap-2 rounded-full py-1 pl-1 pr-3 text-sm font-semibold transition-[background-color,transform] duration-150 active:scale-95 ${toIds.includes(f.id) ? "bg-white text-[#2f3850]" : "bg-white/10 text-white"}`}>
            <span className="grid h-7 w-7 place-items-center rounded-full text-white" style={{ backgroundColor: f.color }}><Glyph name={f.icon} size={13} /></span>{f.name}</button>)}
            {friends.length === 0 && <p className="text-sm text-slate-400">Invite friends from the Friends tab first.</p>}</div></div>}

        <div><div className={lbl}>Send as</div>
          <div className="mt-2 grid grid-cols-2 gap-2">{(["suggest", "invite"] as ShareKind[]).map((k) => <button key={k} type="button" data-testid={`share-kind-${k}`} onClick={() => setKind(k)}
            className={`flex flex-col items-start gap-0.5 rounded-2xl p-3 text-left transition-[background-color,transform] duration-150 active:scale-95 ${kind === k ? "bg-white text-[#2f3850]" : "bg-white/10 text-white"}`}>
            <span className="flex items-center gap-1.5 font-heading text-sm font-black uppercase">{k === "suggest" ? <Sparkles size={15} /> : <Send size={15} />}{k === "suggest" ? "Suggest" : "Invite"}</span>
            <span className={`text-xs ${kind === k ? "text-[#4b5672]" : "text-slate-300"}`}>{k === "suggest" ? "Something they might like to do" : "Ask them to join you"}</span></button>)}</div></div>

        {!mission && <div className="space-y-3">
          <label className="block"><span className={lbl}>Title</span><input data-testid="share-input-title" value={draft.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} placeholder="What's the plan?" className={field} /></label>
          {point ? <div data-testid="share-dropped-pin" className="flex items-center gap-2 rounded-xl bg-white/10 px-3 py-2.5 text-sm text-slate-100"><MapPin size={15} className="text-[#ffb35c]" />Pinned where you tapped on their map</div>
            : <label className="block"><span className={lbl}>Location</span><input data-testid="share-input-location" value={draft.location} maxLength={160} onChange={(e) => set({ location: e.target.value })} placeholder="Address or place name" className={field} /></label>}
          <div className="grid grid-cols-3 gap-2">
            <label className="col-span-3 block sm:col-span-1"><span className={lbl}>Date</span><input data-testid="share-input-date" type="date" value={draft.date} onChange={(e) => set({ date: e.target.value })} className={`${field} px-2 text-sm`} /></label>
            <label className="block"><span className={lbl}>Start</span><input data-testid="share-input-start" type="time" value={draft.start} onChange={(e) => set({ start: e.target.value })} className={`${field} px-2 text-sm`} /></label>
            <label className="block"><span className={lbl}>End</span><input data-testid="share-input-end" type="time" value={draft.end} onChange={(e) => set({ end: e.target.value })} className={`${field} px-2 text-sm`} /></label>
            <label className="block"><span className={lbl}>Cost $</span><input data-testid="share-input-cost" type="number" min={0} value={draft.cost} onChange={(e) => set({ cost: e.target.value })} placeholder="0" className={`${field} px-2 text-sm`} /></label>
          </div>
          <label className="block"><span className={lbl}>Details</span><textarea data-testid="share-input-description" value={draft.description} maxLength={2000} rows={2} onChange={(e) => set({ description: e.target.value })} className={`${field} h-auto py-2`} /></label>
        </div>}

        <label className="block"><span className={lbl}>Message (optional)</span><input data-testid="share-input-message" value={message} maxLength={300} onChange={(e) => setMessage(e.target.value)} placeholder={kind === "invite" ? "Want to come with me?" : "Thought of you!"} className={field} /></label>

        <button type="button" role="switch" aria-checked={appreciate} data-testid="share-toggle-appreciate" onClick={() => setAppreciate((v) => !v)} className="flex w-full items-center gap-3 rounded-2xl bg-white/[.07] px-4 py-3 text-left">
          <Heart size={18} className="shrink-0 text-[#ff7ab0]" fill={appreciate ? "#ff7ab0" : "none"} />
          <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-white">+❤️ {myName} will appreciate this</span><span className="block text-xs text-slate-400">Added to their copy when they accept</span></span>
          <span className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-150 ${appreciate ? "bg-[#ff2a85]" : "bg-white/20"}`}><span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-150 ${appreciate ? "translate-x-[22px]" : "translate-x-0.5"}`} /></span>
        </button>
      </div>

      <div className="flex gap-2 border-t border-white/10 p-4">
        <button data-testid="share-cancel" onClick={onClose} className="rounded-xl bg-white/10 px-4 font-heading text-sm font-bold uppercase text-slate-100">Cancel</button>
        <button data-testid="share-send" disabled={!ready || send.isPending} onClick={() => send.mutate()} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#ff2a85] py-3 font-heading text-sm font-bold uppercase text-[#1b1020] transition-opacity disabled:opacity-50"><Send size={15} />{send.isPending ? "Sending…" : kind === "invite" ? "Send invite" : "Send suggestion"}</button>
      </div>
    </div>
  </div>;
}
