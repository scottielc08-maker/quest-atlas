import { useMutation } from "@tanstack/react-query";
import { CalendarDays, Check, ChevronRight, Inbox, Copy, MapPinned, Navigation, Send, Share2, UserPlus, Users, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { apiPost } from "@/lib/api";
import type { Friend, FriendInvite, FriendLocation, IncomingShare, SentShare } from "@/lib/types";
import PendingShares from "@/components/PendingShares";
import { Glyph } from "@/components/categoryIcons";

const shares = [
  { key: "allow_map", label: "Map", Icon: MapPinned },
  { key: "allow_location", label: "Live location", Icon: Navigation },
  { key: "allow_calendar", label: "Calendar", Icon: CalendarDays },
  { key: "allow_missions", label: "Send missions", Icon: Send },
] as const;

interface Props {
  friends: Friend[];
  myName: string;
  /** Open a friend's page (their map / schedule view). */
  onOpen: (friendId: string) => void;
  onClose: () => void;
  /** Friends currently sharing their live location with me. */
  locations: FriendLocation[];
  /** Pending missions friends shared with me. */
  shares: IncomingShare[];
  onReview: (shareId: string) => void;
  sent: SentShare[];
  /** Pending-shares view (null = friends list). */
  sharesView: "incoming" | "sent" | null;
  setSharesView: (view: "incoming" | "sent" | null) => void;
}

/** Drawer content: the friends list with an invite link, or one friend's profile. */
export default function FriendsPanel({ friends, myName, onOpen, onClose, locations, shares: incoming, onReview, sent, sharesView, setSharesView }: Props) {
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const invite = useMutation({
    mutationFn: () => apiPost<FriendInvite>("/friends/invites", { display_name: myName }),
    onSuccess: (i) => setLink(`${window.location.origin}/invite/${i.token}`),
    onError: () => toast.error("Couldn't make an invite link"),
  });
  const share = async () => {
    if (!link) return;
    if (navigator.share) { try { await navigator.share({ title: "Join me on ViceQuest", text: `${myName} invited you to be friends on ViceQuest`, url: link }); return; } catch { /* cancelled — fall back to copy */ } }
    await navigator.clipboard.writeText(link); setCopied(true); window.setTimeout(() => setCopied(false), 1800);
  };
  const copy = async () => { if (!link) return; await navigator.clipboard.writeText(link); setCopied(true); window.setTimeout(() => setCopied(false), 1800); };
  const liveOf = (id: string) => locations.find((l) => l.friend_id === id);

  if (sharesView) return <PendingShares tab={sharesView} setTab={setSharesView} incoming={incoming} sent={sent} onReview={onReview} onBack={() => setSharesView(null)} />;

  return <>
    <div className="flex items-start justify-between gap-2 px-4 pb-3 pt-4"><div><div className="font-mono text-[10px] uppercase tracking-[.18em] text-[#9fb3e0]">Your crew</div><h2 data-testid="friends-title" className="font-heading text-3xl font-black uppercase leading-tight">Friends</h2></div>
      <div className="flex items-center gap-1"><button data-testid="btn-pending-shares" title="Pending shares" onClick={() => setSharesView("incoming")} className="relative grid h-10 w-10 place-items-center rounded-full bg-white/10 text-white transition-transform duration-150 active:scale-90"><Inbox size={18} />{incoming.length > 0 && <span data-testid="pending-shares-count" className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-[#ff2a85] px-1 text-[10px] font-black text-[#1b1020]">{incoming.length}</span>}</button>
        <button data-testid="friends-close" onClick={onClose} className="p-2 text-slate-300"><X size={20} /></button></div></div>
    <div className="px-4 pb-3">
      {link ? <div data-testid="friend-invite-box" className="vq-pop rounded-2xl bg-white/10 p-3">
        <div className="font-mono text-[10px] uppercase tracking-[.18em] text-slate-300">Invite link · works for 7 days</div>
        <div data-testid="friend-invite-link" className="mt-1.5 truncate rounded-lg bg-black/20 px-2.5 py-2 font-mono text-xs text-slate-100">{link}</div>
        <div className="mt-2 flex gap-2"><button data-testid="friend-invite-share" onClick={() => void share()} className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#ff2a85] py-2.5 text-xs font-bold uppercase text-[#1b1020]"><Share2 size={14} /> Share</button>
          <button data-testid="friend-invite-copy" onClick={() => void copy()} className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white/15 py-2.5 text-xs font-bold uppercase text-white">{copied ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy</>}</button></div>
      </div> : <button data-testid="friend-invite-create" disabled={invite.isPending} onClick={() => invite.mutate()} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#ff2a85] py-3 font-heading text-sm font-bold uppercase text-[#1b1020] disabled:opacity-60"><UserPlus size={16} /> {invite.isPending ? "Making link…" : "Invite a friend"}</button>}
    </div>
    {incoming.length > 0 && <div data-testid="shared-with-you" className="border-t border-white/10">
      <div className="px-4 pb-1 pt-3 font-mono text-[10px] uppercase tracking-[.18em] text-[#ffb35c]">Shared with you · {incoming.length}</div>
      <ul>{incoming.map((s) => <li key={s.id}><button data-testid={`shared-row-${s.id}`} onClick={() => onReview(s.id)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left active:bg-white/10">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border-2 border-white text-white shadow-[0_0_10px_rgba(255,255,255,.7)]" style={{ backgroundColor: s.sender_color }}><Glyph name={s.sender_icon} size={15} /></span>
        <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{s.mission.title}</span><span className="font-mono text-[10px] uppercase text-slate-300">{s.sender_name} · {s.kind === "invite" ? "invite" : "suggestion"}</span></span>
        <span className="rounded-full bg-white px-2.5 py-1 text-[10px] font-bold uppercase text-[#2f3850]">Review</span></button></li>)}</ul>
    </div>}
    <ul data-testid="friends-list" className="flex-1 overflow-y-auto border-t border-white/10">
      {friends.map((f) => <li key={f.id}><button data-testid={`friend-row-${f.id}`} onClick={() => onOpen(f.id)} className="flex w-full items-center gap-3 border-b border-white/10 px-4 py-3 text-left transition-colors active:bg-white/10">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-white" style={{ backgroundColor: f.color }}><Glyph name={f.icon} size={19} /></span>
        <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{f.name}</span><span className="flex items-center gap-1.5 font-mono text-[10px] uppercase text-slate-300">{liveOf(f.id) && <span data-testid={`friend-row-live-${f.id}`} className="flex items-center gap-1 text-[#7fe0bd]"><span className="h-1.5 w-1.5 rounded-full bg-[#7fe0bd]" />Live ·</span>}{f.setup_done ? `${shares.filter((s) => f[s.key]).length} of 4 shared` : "Needs setup"}</span></span>
        <ChevronRight size={16} className="text-slate-400" /></button></li>)}
      {friends.length === 0 && <li data-testid="friends-empty" className="flex flex-col items-center gap-2 px-6 py-10 text-center text-sm text-slate-300"><Users size={28} className="text-[#9fb3e0]" />No friends yet. Make an invite link and send it to someone.</li>}
    </ul>
  </>;
}
