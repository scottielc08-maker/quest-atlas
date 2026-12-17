import { useState } from "react";
import { Glyph, iconChoices, lettersOf } from "@/components/categoryIcons";
import type { IconName } from "@/lib/types";

interface Props {
  value: IconName | undefined;
  onChange: (icon: IconName) => void;
  /** Background of the selected cell. */
  color: string;
  testId: string;
  /** Mark nothing selected (e.g. while an uploaded image is the category icon). */
  noneSelected?: boolean;
  cell?: string;
  size?: number;
}

/** Built-in glyph grid plus a "letters" option (1–3 characters, stored as "txt:AB"). */
export default function IconPicker({ value, onChange, color, testId, noneSelected = false, cell = "h-10", size = 18 }: Props) {
  const current = lettersOf(value);
  const [letters, setLetters] = useState(current ?? "");
  const lettersOn = !noneSelected && Boolean(current);
  const pickLetters = (raw: string) => {
    const clean = raw.replace(/[^\p{L}\p{N}&!?#+.]/gu, "").slice(0, 3).toUpperCase();
    setLetters(clean);
    if (clean) onChange(`txt:${clean}`);
  };
  return <div data-testid={testId}>
    <div className="grid grid-cols-6 gap-1.5">
      {iconChoices.map(({ value: v, label }) => { const on = !noneSelected && value === v; return <button key={v} type="button" data-testid={`${testId}-${v}`} title={label} onClick={() => onChange(v)}
        className={`grid ${cell} place-items-center rounded-lg transition-transform active:scale-90`} style={on ? { backgroundColor: color, color: "#fff" } : { backgroundColor: "#ffffff14", color: "#cbd5e1" }}><Glyph name={v} size={size} /></button>; })}
    </div>
    <label className="mt-2 flex items-center gap-2">
      <span className={`grid ${cell} w-12 shrink-0 place-items-center rounded-lg`} style={lettersOn ? { backgroundColor: color, color: "#fff" } : { backgroundColor: "#ffffff14", color: "#cbd5e1" }}>{letters ? <Glyph name={`txt:${letters}`} size={size} /> : <span className="font-heading text-sm font-black">Aa</span>}</span>
      <input data-testid={`${testId}-letters`} value={letters} onChange={(e) => pickLetters(e.target.value)} onFocus={() => { if (letters) onChange(`txt:${letters}`); }} placeholder="Or type 1–3 letters" maxLength={3}
        className="h-10 min-w-0 flex-1 rounded-lg border border-white/10 bg-white/10 px-3 font-heading text-sm font-bold uppercase text-white outline-none placeholder:font-sans placeholder:font-normal placeholder:normal-case placeholder:text-slate-400 focus:border-white/40" />
    </label>
  </div>;
}
