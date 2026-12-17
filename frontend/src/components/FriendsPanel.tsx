import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Bell, CalendarDays, Check, ChevronRight, Copy, Mail, MapPinned, Navigation, Send, Share2, Trash2, UserPlus, Users, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { apiDelete, apiPost } from "@/lib/api";
import type { Friend, FriendInvite, FriendLocation } from "@/lib/types";
import { Glyph } from "@/components/categoryIcons";

const shares = [
  { key: "allow_map", label: "Map", Icon: MapPinned },
  { key: "allow_location", label: "Live location", Icon: Navigation },
  { key: "allow_calendar", label: "Calendar", Icon: CalendarDays },
  { key: "allow_missions", label: "Send missions", Icon: Send },
] as const;
const alertLabel = { push: "Push alerts", email: "Email alerts", both: "Push + email alerts", none: "No alerts" };

interface Props {
  friends: Friend[];
  friendId: string | null;
  myName: string;
  onOpen: (friendId: string | null) => void;
  onEdit: (friend: Friend) => void;
  onClose: () => void;
  /** Friends currently sharing their live location with me. */
  locations: FriendLocation[];
  onLocate: (location: FriendLocation) => void;
}

/** Drawer content: the friends list with an invite link, or one friend's profile. */
export default function FriendsPanel({ friends, friendId, myName, onOpen, onEdit, onClose, locations, onLocate }: Props) {
  const queryClient = useQueryClient();
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const invite = useMutation({
    mutationFn: () => apiPost<FriendInvite>("/friends/invites", { display_name: myName }),
    onSuccess: (i) => setLink(`${window.location.origin}/invite/${i.token}`),
    onError: () => toast.error("Couldn't make an invite link"),
  });
  const remove = useMutation({
    mutationFn: (id: string) => apiDelete(`/friends/${id}`),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ["friends"] }); onOpen(null); toast.success("Friend removed"); },
  });
  const share = async () => {
    if (!link) return;
    if (navigator.share) { try { await navigator.share({ title: "Join me on ViceQuest", text: `${myName} invited you to be friends on ViceQuest`, url: link }); return; } catch { /* cancelled — fall back to copy */ } }
    await navigator.clipboard.writeText(link); setCopied(true); window.setTimeout(() => setCopied(false), 1800);
  };
  const copy = async () => { if (!link) return; await navigator.clipboard.writeText(link); setCopied(true); window.setTimeout(() => setCopied(false), 1800); };
  const friend = friendId ? friends.find((f) => f.id === friendId) : undefined;
  const liveOf = (id: string) => locations.find((l) => l.friend_id === id);
  const ago = (iso: string) => { const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };

  if (friend) return <>
    <div className="flex items-center justify-between px-2 pt-3"><button data-testid="friend-profile-back" onClick={() => onOpen(null)} className="flex items-center gap-1 p-2 text-sm font-semibold text-slate-200"><ArrowLeft size={16} /> Friends</button><button data-testid="friend-profile-close" onClick={onClose} className="p-2 text-slate-300"><X size={20} /></button></div>
    <div className="flex-1 overflow-y-auto">
      <div className="flex flex-col items-start gap-3 px-4 pb-4 pt-2">
        <span data-testid="friend-profile-icon" className="grid h-20 w-20 place-items-center rounded-3xl text-white shadow-lg" style={{ backgroundColor: friend.color }}><Glyph name={friend.icon} size={38} /></span>
        <div><div className="font-mono text-[10px] uppercase tracking-[.18em] text-[#9fb3e0]">Friend since {new Date(friend.created_at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</div>
          <h2 data-testid="friend-profile-name" className="font-heading text-3xl font-black uppercase leading-tight">{friend.name}</h2></div>
      </div>
      {(() => { const live = liveOf(friend.id); return live ? <button data-testid="friend-live-location" onClick={() => onLocate(live)} className="flex w-full items-center gap-3 border-t border-white/10 px-4 py-3 text-left active:bg-white/10">
        <span className="relative grid h-8 w-8 place-items-center"><span className="absolute inset-0 animate-ping rounded-full opacity-40" style={{ backgroundColor: friend.color }} /><Navigation size={16} className="relative text-white" /></span>
        <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">Sharing live location</span><span className="font-mono text-[10px] uppercase text-slate-300">Updated {ago(live.updated_at)}</span></span>
        <span className="rounded-full bg-white px-3 py-1 text-[11px] font-bold uppercase text-[#2f3850]">Show on map</span></button>
        : <div data-testid="friend-live-location-off" className="flex items-center gap-3 border-t border-white/10 px-4 py-3 text-sm text-slate-400"><Navigation size={16} /> Not sharing their location with you</div>; })()}
      <div className="border-t border-white/10 px-4 py-3 font-mono text-[10px] uppercase tracking-[.18em] text-slate-300">What {friend.name} can see & do</div>
      <ul data-testid="friend-profile-shares" className="border-t border-white/10">{shares.map(({ key, label, Icon }) => <li key={key} data-testid={`friend-share-${key}`} className="flex items-center gap-3 border-b border-white/10 px-4 py-3">
        <Icon size={16} className="text-slate-300" /><span className="flex-1 text-sm font-semibold">{label}</span>
        <span className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] uppercase ${friend[key] ? "bg-[#10b981]/25 text-[#7fe0bd]" : "bg-white/10 text-slate-400"}`}>{friend[key] ? "Allowed" : "Off"}</span></li>)}
        <li data-testid="friend-share-alert" className="flex items-center gap-3 border-b border-white/10 px-4 py-3">{friend.alert === "email" ? <Mail size={16} className="text-slate-300" /> : <Bell size={16} className="text-slate-300" />}<span className="flex-1 text-sm font-semibold">Their shares reach me by</span><span className="font-mono text-[10px] uppercase text-slate-200">{alertLabel[friend.alert]}</span></li>
      </ul>
    </div>
    <div className="flex gap-2 border-t border-white/10 p-3">
      <button data-testid="friend-edit-settings" onClick={() => onEdit(friend)} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#ff2a85] py-3 font-heading text-sm font-bold uppercase text-[#1b1020]">Edit settings</button>
      <button data-testid="friend-remove" title="Remove friend" onClick={() => { if (window.confirm(`Remove ${friend.name} as a friend? This removes you from their list too.`)) remove.mutate(friend.id); }} className="rounded-xl bg-white/10 px-3 text-slate-200"><Trash2 size={16} /></button>
    </div>
  </>;

  return <>
    <div className="flex items-start justify-between gap-2 px-4 pb-3 pt-4"><div><div className="font-mono text-[10px] uppercase tracking-[.18em] text-[#9fb3e0]">Your crew</div><h2 data-testid="friends-title" className="font-heading text-3xl font-black uppercase leading-tight">Friends</h2></div><button data-testid="friends-close" onClick={onClose} className="p-2 text-slate-300"><X size={20} /></button></div>
    <div className="px-4 pb-3">
      {link ? <div data-testid="friend-invite-box" className="vq-pop rounded-2xl bg-white/10 p-3">
        <div className="font-mono text-[10px] uppercase tracking-[.18em] text-slate-300">Invite link · works for 7 days</div>
        <div data-testid="friend-invite-link" className="mt-1.5 truncate rounded-lg bg-black/20 px-2.5 py-2 font-mono text-xs text-slate-100">{link}</div>
        <div className="mt-2 flex gap-2"><button data-testid="friend-invite-share" onClick={() => void share()} className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#ff2a85] py-2.5 text-xs font-bold uppercase text-[#1b1020]"><Share2 size={14} /> Share</button>
          <button data-testid="friend-invite-copy" onClick={() => void copy()} className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white/15 py-2.5 text-xs font-bold uppercase text-white">{copied ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy</>}</button></div>
      </div> : <button data-testid="friend-invite-create" disabled={invite.isPending} onClick={() => invite.mutate()} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#ff2a85] py-3 font-heading text-sm font-bold uppercase text-[#1b1020] disabled:opacity-60"><UserPlus size={16} /> {invite.isPending ? "Making link…" : "Invite a friend"}</button>}
    </div>
    <ul data-testid="friends-list" className="flex-1 overflow-y-auto border-t border-white/10">
      {friends.map((f) => <li key={f.id}><button data-testid={`friend-row-${f.id}`} onClick={() => onOpen(f.id)} className="flex w-full items-center gap-3 border-b border-white/10 px-4 py-3 text-left transition-colors active:bg-white/10">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-white" style={{ backgroundColor: f.color }}><Glyph name={f.icon} size={19} /></span>
        <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{f.name}</span><span className="flex items-center gap-1.5 font-mono text-[10px] uppercase text-slate-300">{liveOf(f.id) && <span data-testid={`friend-row-live-${f.id}`} className="flex items-center gap-1 text-[#7fe0bd]"><span className="h-1.5 w-1.5 rounded-full bg-[#7fe0bd]" />Live ·</span>}{f.setup_done ? `${shares.filter((s) => f[s.key]).length} of 4 shared` : "Needs setup"}</span></span>
        <ChevronRight size={16} className="text-slate-400" /></button></li>)}
      {friends.length === 0 && <li data-testid="friends-empty" className="flex flex-col items-center gap-2 px-6 py-10 text-center text-sm text-slate-300"><Users size={28} className="text-[#9fb3e0]" />No friends yet. Make an invite link and send it to someone.</li>}
    </ul>
  </>;
}
