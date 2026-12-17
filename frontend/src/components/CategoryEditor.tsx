import { ImagePlus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Glyph } from "@/components/categoryIcons";
import ColorPicker from "@/components/ColorPicker";
import IconPicker from "@/components/IconPicker";
import HideFromFriends from "@/components/HideFromFriends";
import type { IconName, Friend } from "@/lib/types";

export interface CategoryDraft { name: string; color: string; icon: IconName; custom_icon: string | null; hidden_from: string[] }
export const emptyCategory: CategoryDraft = { name: "", color: "#ff2a85", icon: "star", custom_icon: null, hidden_from: [] };
const field = "mt-1.5 h-12 w-full rounded-2xl border border-white/15 bg-white/10 px-3 text-base text-white outline-none focus:border-[#ff7ab0]";
const label = "block font-mono text-[10px] uppercase tracking-[.14em] text-slate-300";

export default function CategoryEditor({ draft, setDraft, editing, pending, onSave, onCancel, onDelete, friends = [] }: { friends?: Friend[]; draft: CategoryDraft; setDraft: (d: CategoryDraft) => void; editing: boolean; pending: boolean; onSave: () => void; onCancel: () => void; onDelete: (() => void) | null }) {
  const upload = (file: File | undefined) => { if (!file || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) return toast.error("Use a PNG, JPG or WEBP image"); if (file.size > 1_000_000) return toast.error("Icon must be under 1 MB"); const reader = new FileReader(); reader.onload = () => setDraft({ ...draft, custom_icon: String(reader.result) }); reader.readAsDataURL(file); };
  return <div data-testid="category-editor" className="flex flex-1 flex-col overflow-y-auto p-4">
    <div className="flex items-center justify-between"><h2 data-testid="category-editor-title" className="font-heading text-2xl font-black uppercase">{editing ? "Edit category" : "New category"}</h2><button data-testid="btn-cancel-category" onClick={onCancel} className="p-2 text-slate-400"><X size={20} /></button></div>
    <div className="mt-4 flex items-center gap-3"><span data-testid="category-preview" className="grid h-14 w-14 shrink-0 place-items-center rounded-xl text-white" style={{ backgroundColor: draft.color }}>{draft.custom_icon ? <img src={draft.custom_icon} alt="" className="h-8 w-8 object-contain" /> : <Glyph name={draft.icon} size={28} />}</span><input data-testid="input-new-category-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Category name" className={`${field} mt-0`} /></div>
    <div className={`${label} mt-5`}>Color</div><div className="mt-2"><ColorPicker testId="category-color" value={draft.color} onChange={(color) => setDraft({ ...draft, color })} /></div>
    <div className={`${label} mt-5`}>Icon</div><div className="mt-2"><IconPicker testId="category-icon-select" value={draft.icon} color={draft.color} noneSelected={Boolean(draft.custom_icon)} onChange={(icon) => setDraft({ ...draft, icon, custom_icon: null })} cell="h-11" size={20} /></div>
    <label className="mt-4 flex cursor-pointer items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-cyan-300"><ImagePlus size={15} /> Upload my own icon<input data-testid="input-category-custom-icon" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => upload(e.target.files?.[0])} className="hidden" /></label>
    <div className="mt-5"><HideFromFriends friends={friends} value={draft.hidden_from} onChange={(hidden_from) => setDraft({ ...draft, hidden_from })} testId="category-hide-from-friends" /><p className="mt-1.5 px-1 text-[11px] text-slate-400">Hiding a category also hides every mission in it.</p></div>
    <div className="mt-auto flex gap-2 pt-6">{onDelete && <button data-testid="btn-delete-category" onClick={onDelete} className="rounded-lg border border-rose-400/50 px-4 text-rose-300"><Trash2 size={16} /></button>}<button data-testid="btn-save-category" disabled={!draft.name.trim() || pending} onClick={onSave} className="flex-1 rounded-lg bg-[#ff2a85] py-3 font-heading text-sm font-bold uppercase text-[#08070d] disabled:opacity-40">{pending ? "Saving…" : "Save category"}</button></div>
  </div>;
}
