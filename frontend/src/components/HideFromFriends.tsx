import { ChevronDown, EyeOff } from "lucide-react";
import { useState } from "react";
import { Glyph } from "@/components/categoryIcons";
import type { Friend } from "@/lib/types";

interface Props {
  friends: Friend[];
  /** Friend user ids excluded from seeing this item. */
  value: string[];
  onChange: (hiddenFrom: string[]) => void;
  testId?: string;
}

/** "Hide from friends": a multi-select of friends who should never see this item. */
export default function HideFromFriends({ friends, value, onChange, testId = "hide-from-friends" }: Props) {
  const [open, setOpen] = useState(false);
  const hidden = friends.filter((f) => value.includes(f.friend_user_id));
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);
  return <div data-testid={testId} className="rounded-2xl bg-white/[.07]">
    <button type="button" data-testid={`${testId}-toggle`} onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
      <EyeOff size={17} className={hidden.length ? "text-[#ffb35c]" : "text-slate-300"} />
      <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-white">Hide from friends</span>
        <span data-testid={`${testId}-summary`} className="block truncate text-xs text-slate-400">{friends.length === 0 ? "No friends yet" : hidden.length === 0 ? "Visible to friends who can see your map" : `Hidden from ${hidden.map((f) => f.name).join(", ")}`}</span></span>
      <ChevronDown size={16} className={`text-slate-400 transition-transform duration-150 ${open ? "rotate-180" : ""}`} />
    </button>
    {open && <ul data-testid={`${testId}-menu`} className="vq-pop border-t border-white/10">
      {friends.length === 0 && <li className="px-4 py-3 text-xs text-slate-400">Invite friends from the Friends tab first.</li>}
      {friends.map((f) => { const on = value.includes(f.friend_user_id); return <li key={f.id}><button type="button" role="checkbox" aria-checked={on} data-testid={`${testId}-option-${f.id}`} onClick={() => toggle(f.friend_user_id)} className="flex w-full items-center gap-3 border-b border-white/5 px-4 py-2.5 text-left last:border-0 active:bg-white/5">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-white" style={{ backgroundColor: f.color }}><Glyph name={f.icon} size={15} /></span>
        <span className="flex-1 truncate text-sm font-semibold">{f.name}</span>
        <span className={`grid h-5 w-5 place-items-center rounded-md border-2 text-[11px] font-black transition-colors ${on ? "border-[#ffb35c] bg-[#ffb35c] text-[#1b1020]" : "border-white/30"}`}>{on ? "✓" : ""}</span>
      </button></li>; })}
    </ul>}
  </div>;
}
