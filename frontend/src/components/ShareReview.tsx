import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Clock, DollarSign, MapPin, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { apiPost } from "@/lib/api";
import type { Category, IncomingShare, ShareResult } from "@/lib/types";
import { CategoryGlyph, Glyph } from "@/components/categoryIcons";

const fmt = (iso: string, allDay: boolean) => new Date(iso).toLocaleString(undefined, allDay ? { weekday: "short", month: "short", day: "numeric" } : { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Recipient's Accept / Deny flow for a shared mission, with an optional note back to the sender. */
export default function ShareReview({ share, categories, onClose, onAccepted }: { share: IncomingShare; categories: Category[]; onClose: () => void; onAccepted: (missionId: string) => void }) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  const [step, setStep] = useState<"review" | "category">("review");
  const general = categories.find((c) => c.name.toLowerCase() === "general");
  const [categoryId, setCategoryId] = useState<string | null>(general?.id ?? null);
  const m = share.mission;
  const done = () => ["shares", "missions", "notifications", "calendar", "profiles"].forEach((key) => void queryClient.invalidateQueries({ queryKey: [key] }));
  const respond = useMutation({
    mutationFn: ({ action, category }: { action: "accept" | "deny"; category?: string | null }) => apiPost<ShareResult>(`/shares/${share.id}/${action}`, { note: note.trim(), category_id: action === "accept" ? category ?? null : null }),
    onSuccess: (r) => { done(); if (r.status === "accepted" && r.mission_id) { toast.success(`${m.title} added to your missions`); onAccepted(r.mission_id); } else toast.success("Removed from your map"); onClose(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Couldn't answer"),
  });

  return <div data-testid="share-review" className="fixed inset-0 z-[1290] flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
    <div onClick={(e) => e.stopPropagation()} className="vq-safe-bottom vq-pop flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[28px] bg-[#46526e] shadow-2xl sm:rounded-[28px]">
      <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="relative grid h-12 w-12 shrink-0 place-items-center rounded-full border-[3px] border-white text-white shadow-[0_0_18px_rgba(255,255,255,.7)]" style={{ backgroundColor: share.sender_color }}><Glyph name={share.sender_icon} size={20} /></span>
          <div className="min-w-0"><div data-testid="share-review-from" className="font-mono text-[10px] uppercase tracking-[.18em] text-[#9fb3e0]">{share.sender_name} {share.kind === "invite" ? "invites you" : "suggests"}</div>
            <h2 data-testid="share-review-title" className="truncate font-heading text-2xl font-black uppercase leading-tight">{m.title}</h2></div>
        </div>
        <button data-testid="share-review-close" onClick={onClose} className="p-2 text-slate-300"><X size={20} /></button>
      </div>

      {step === "review" ? <div className="flex-1 space-y-4 overflow-y-auto border-t border-white/10 px-5 py-4">
        {share.message && <p data-testid="share-review-message" className="rounded-2xl bg-white/10 px-4 py-3 text-[15px] italic text-slate-100">“{share.message}”</p>}
        <dl className="space-y-2 text-sm">
          {m.due_date && <div className="flex items-start gap-2"><Clock size={15} className="mt-0.5 text-slate-300" /><dd data-testid="share-review-when">{fmt(m.due_date, m.all_day)}{m.end_date && !m.all_day ? ` – ${new Date(m.end_date).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}` : ""}</dd></div>}
          {m.location && <div className="flex items-start gap-2"><MapPin size={15} className="mt-0.5 text-slate-300" /><dd data-testid="share-review-location">{m.location}</dd></div>}
          {m.cost !== null && <div className="flex items-start gap-2"><DollarSign size={15} className="mt-0.5 text-slate-300" /><dd>{m.cost === 0 ? "Free" : `$${m.cost}`}</dd></div>}
        </dl>
        {m.description && <p className="whitespace-pre-line text-[15px] leading-6 text-slate-200">{m.description}</p>}
        {share.appreciate && <p data-testid="share-review-appreciate" className="text-sm font-semibold text-[#ff9ac4]">+❤️ {share.sender_name} will appreciate this</p>}
        <label className="block"><span className="font-mono text-[10px] uppercase tracking-[.18em] text-slate-300">Notes (optional)</span>
          <textarea data-testid="share-review-note" value={note} maxLength={500} rows={2} onChange={(e) => setNote(e.target.value)} placeholder={`A note back to ${share.sender_name}`} className="mt-1.5 w-full rounded-xl border border-white/10 bg-white/10 px-3 py-2 text-[15px] text-white outline-none focus:border-white/40" /></label>
      </div>
        : <div data-testid="share-category-step" className="flex-1 overflow-y-auto border-t border-white/10 px-5 py-4">
          <div className="font-mono text-[10px] uppercase tracking-[.18em] text-slate-300">Pick a category</div>
          <div className="mt-2 grid grid-cols-2 gap-2">{categories.map((c) => <button key={c.id} type="button" data-testid={`share-category-${c.id}`} onClick={() => setCategoryId(c.id)}
            className={`flex items-center gap-2 rounded-xl p-2 text-left text-sm font-semibold transition-[background-color,transform] duration-150 active:scale-95 ${categoryId === c.id ? "bg-white text-[#2f3850]" : "bg-white/10 text-white"}`}>
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-white" style={{ backgroundColor: c.color }}><CategoryGlyph category={c} size={15} /></span><span className="truncate">{c.name}</span></button>)}</div>
          {categories.length === 0 && <p data-testid="share-category-empty" className="mt-2 text-sm text-slate-300">No categories yet — it'll go into General.</p>}
        </div>}

      <div className="flex gap-2 border-t border-white/10 p-4">
        {step === "review" ? <>
          <button data-testid="share-deny" disabled={respond.isPending} onClick={() => respond.mutate({ action: "deny" })} className="flex items-center gap-1.5 rounded-xl bg-white/10 px-4 font-heading text-sm font-bold uppercase text-rose-200"><X size={15} />Deny</button>
          <button data-testid="share-accept" disabled={respond.isPending} onClick={() => setStep("category")} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#10b981] py-3 font-heading text-sm font-bold uppercase text-[#06281c]"><Check size={16} />Accept</button>
        </> : <>
          <button data-testid="share-category-skip" disabled={respond.isPending} onClick={() => respond.mutate({ action: "accept", category: general?.id ?? null })} className="rounded-xl bg-white/10 px-4 font-heading text-sm font-bold uppercase text-slate-100">Skip</button>
          <button data-testid="share-category-confirm" disabled={respond.isPending} onClick={() => respond.mutate({ action: "accept", category: categoryId })} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#10b981] py-3 font-heading text-sm font-bold uppercase text-[#06281c]"><Check size={16} />{respond.isPending ? "Adding…" : "Add to my missions"}</button>
        </>}
      </div>
    </div>
  </div>;
}
