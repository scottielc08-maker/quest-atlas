import { Check, Clock, X } from "lucide-react";
import { Glyph } from "@/components/categoryIcons";
import type { IncomingShare, SentShare } from "@/lib/types";

const statusStyle = { pending: "bg-white/10 text-slate-200", accepted: "bg-[#10b981]/25 text-[#7fe0bd]", denied: "bg-rose-400/20 text-rose-200" };
const statusLabel = { pending: "Waiting", accepted: "Accepted", denied: "Denied" };

/** Everyone's replies to one share or group invite. */
export function SentReplies({ shares, testId = "sent-replies" }: { shares: SentShare[]; testId?: string }) {
  return <ul data-testid={testId} className="space-y-1.5">{shares.map((s) => <li key={s.id} data-testid={`sent-reply-${s.id}`} className="flex items-start gap-2.5 rounded-xl bg-white/[.06] px-3 py-2">
    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white" style={{ backgroundColor: s.recipient_color }}><Glyph name={s.recipient_icon} size={14} /></span>
    <span className="min-w-0 flex-1"><span className="flex items-center gap-2"><span className="truncate text-sm font-semibold">{s.recipient_name}</span>
      <span data-testid={`sent-reply-status-${s.id}`} className={`flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[9px] uppercase ${statusStyle[s.status]}`}>{s.status === "accepted" ? <Check size={10} /> : s.status === "denied" ? <X size={10} /> : <Clock size={10} />}{statusLabel[s.status]}</span></span>
      {s.note && <span data-testid={`sent-reply-note-${s.id}`} className="mt-0.5 block text-xs italic text-slate-300">“{s.note}”</span>}</span>
  </li>)}</ul>;
}

/** Group sent shares: one card per group invite (or single share), newest first. */
export const groupSent = (sent: SentShare[]) => {
  const groups = new globalThis.Map<string, SentShare[]>();
  sent.forEach((s) => { const k = s.group_id ?? s.id; groups.set(k, [...(groups.get(k) ?? []), s]); });
  return [...groups.entries()].map(([key, items]) => ({ key, items, title: items[0].title, kind: items[0].kind, created_at: items[0].created_at }));
};

interface Props {
  tab: "incoming" | "sent";
  setTab: (tab: "incoming" | "sent") => void;
  incoming: IncomingShare[];
  sent: SentShare[];
  onReview: (shareId: string) => void;
  onBack: () => void;
}

/** "Pending shares": shares waiting for my answer, and everything I've sent with each friend's reply. */
export default function PendingShares({ tab, setTab, incoming, sent, onReview, onBack }: Props) {
  const groups = groupSent(sent);
  const waiting = sent.filter((s) => s.status === "pending").length;
  return <>
    <div className="flex items-start justify-between gap-2 px-4 pb-3 pt-4"><div><div className="font-mono text-[10px] uppercase tracking-[.18em] text-[#ffb35c]">Friends</div><h2 data-testid="pending-shares-title" className="font-heading text-3xl font-black uppercase leading-tight">Shares</h2></div><button data-testid="pending-shares-back" onClick={onBack} className="p-2 text-slate-300"><X size={20} /></button></div>
    <div className="grid grid-cols-2 gap-1.5 px-4 pb-3">{(["incoming", "sent"] as const).map((t) => <button key={t} data-testid={`pending-tab-${t}`} onClick={() => setTab(t)}
      className={`rounded-xl py-2 text-xs font-bold uppercase transition-colors duration-150 ${tab === t ? "bg-white text-[#2f3850]" : "bg-white/10 text-slate-200"}`}>{t === "incoming" ? `For you · ${incoming.length}` : `Sent${waiting ? ` · ${waiting} waiting` : ""}`}</button>)}</div>
    <ul data-testid={`pending-list-${tab}`} className="flex-1 overflow-y-auto border-t border-white/10">
      {tab === "incoming" ? <>
        {incoming.map((s) => <li key={s.id}><button data-testid={`pending-incoming-${s.id}`} onClick={() => onReview(s.id)} className="flex w-full items-center gap-3 border-b border-white/10 px-4 py-3 text-left active:bg-white/10">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border-2 border-white text-white shadow-[0_0_10px_rgba(255,255,255,.7)]" style={{ backgroundColor: s.sender_color }}><Glyph name={s.sender_icon} size={16} /></span>
          <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{s.mission.title}</span><span className="font-mono text-[10px] uppercase text-slate-300">{s.sender_name} · {s.kind === "invite" ? "invited you" : "suggested"}</span></span>
          <span className="rounded-full bg-white px-2.5 py-1 text-[10px] font-bold uppercase text-[#2f3850]">Review</span></button></li>)}
        {incoming.length === 0 && <li data-testid="pending-incoming-empty" className="px-4 py-8 text-center text-sm text-slate-300">Nothing waiting for you.</li>}
      </> : <>
        {groups.map((g) => <li key={g.key} data-testid={`pending-sent-group-${g.key}`} className="border-b border-white/10 px-4 py-3">
          <div className="mb-2 flex items-baseline justify-between gap-2"><span className="truncate text-[15px] font-semibold">{g.title}</span><span className="shrink-0 font-mono text-[10px] uppercase text-slate-400">{g.kind === "invite" ? "Invite" : "Suggestion"} · {new Date(g.created_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span></div>
          <SentReplies shares={g.items} testId={`sent-replies-${g.key}`} /></li>)}
        {groups.length === 0 && <li data-testid="pending-sent-empty" className="px-4 py-8 text-center text-sm text-slate-300">You haven't shared anything yet.</li>}
      </>}
    </ul>
  </>;
}
