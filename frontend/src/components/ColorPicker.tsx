import { Check, Palette } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/** 24 ready-made colours: brights, pastels, deeps and neutrals. */
export const PALETTE = [
  "#ff2a85", "#f43f5e", "#ff4d4d", "#ff7a00", "#ffb020", "#facc15",
  "#a3e635", "#10b981", "#14b8a6", "#00c2d1", "#3b82f6", "#6366f1",
  "#a855f7", "#d946ef", "#e9a6c4", "#ffc9a8", "#fde68a", "#bbf7d0",
  "#7fd6c2", "#7cc4ff", "#b79cff", "#8b5e3c", "#64748b", "#1b1920",
];

const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));

function hsvToHex(h: number, s: number, v: number): string {
  const f = (n: number) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return `#${[f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join("")}`;
}

function hexToHsv(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return [0, 1, 1];
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x) => x / 255);
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, max ? d / max : 0, max];
}

interface Props {
  value: string;
  /** Called with the final colour (swatch tap, wheel release, slider release, or a valid hex). */
  onChange: (color: string) => void;
  testId: string;
  swatchSize?: number;
  /** Square swatches (used for saved places) instead of round. */
  square?: boolean;
}

/** Swatch palette plus an expandable colour wheel with brightness slider and hex entry. */
export default function ColorPicker({ value, onChange, testId, swatchSize = 30, square = false }: Props) {
  const [open, setOpen] = useState(false);
  const [hsv, setHsv] = useState(() => hexToHsv(value));
  const [hex, setHex] = useState(value);
  const wheel = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const preview = hsvToHex(...hsv);

  useEffect(() => { if (!dragging.current) { setHsv(hexToHsv(value)); setHex(value); } }, [value]);

  const pickAt = (clientX: number, clientY: number) => {
    const box = wheel.current?.getBoundingClientRect();
    if (!box) return hsv;
    const dx = clientX - (box.left + box.width / 2), dy = clientY - (box.top + box.height / 2);
    const hue = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
    const next: [number, number, number] = [hue, clamp(Math.hypot(dx, dy) / (box.width / 2)), hsv[2] < 0.15 ? 1 : hsv[2]];
    setHsv(next); setHex(hsvToHex(...next));
    return next;
  };
  const commit = (next: [number, number, number]) => onChange(hsvToHex(...next));
  const shape = square ? "rounded-md" : "rounded-full";
  const markerAngle = (hsv[0] * Math.PI) / 180;

  return <div data-testid={testId}>
    <div className="flex flex-wrap items-center gap-2">
      {PALETTE.map((c) => <button key={c} type="button" data-testid={`${testId}-swatch-${c.slice(1)}`} title={c} onClick={() => onChange(c)}
        className={`grid place-items-center ${shape} border border-white/15 transition-transform active:scale-90 ${value.toLowerCase() === c ? "ring-2 ring-white ring-offset-2 ring-offset-[#3b4660]" : ""}`}
        style={{ backgroundColor: c, width: swatchSize, height: swatchSize }}>{value.toLowerCase() === c && <Check size={swatchSize * 0.45} className={c === "#1b1920" || c === "#64748b" || c === "#6366f1" || c === "#8b5e3c" ? "text-white" : "text-[#1b1920]"} />}</button>)}
      <button type="button" data-testid={`${testId}-wheel-toggle`} onClick={() => setOpen((o) => !o)} title="Color wheel"
        className={`grid place-items-center ${shape} text-white transition-transform active:scale-90 ${open ? "ring-2 ring-white" : ""}`}
        style={{ width: swatchSize, height: swatchSize, background: "conic-gradient(#f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)" }}><Palette size={swatchSize * 0.45} className="drop-shadow" /></button>
    </div>
    {open && <div data-testid={`${testId}-wheel-panel`} className="vq-pop mt-3 flex flex-wrap items-center gap-4 rounded-2xl bg-black/20 p-3">
      <div ref={wheel} data-testid={`${testId}-wheel`} className="relative h-40 w-40 shrink-0 touch-none rounded-full"
        style={{ background: "radial-gradient(circle closest-side, #fff, transparent), conic-gradient(#f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)" }}
        onPointerDown={(e) => { dragging.current = true; e.currentTarget.setPointerCapture(e.pointerId); pickAt(e.clientX, e.clientY); }}
        onPointerMove={(e) => { if (dragging.current) pickAt(e.clientX, e.clientY); }}
        onPointerUp={(e) => { dragging.current = false; commit(pickAt(e.clientX, e.clientY)); }}>
        <div className="pointer-events-none absolute inset-0 rounded-full bg-black" style={{ opacity: 1 - hsv[2] }} />
        <span className="pointer-events-none absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white shadow-[0_0_0_1px_rgba(0,0,0,.4)]"
          style={{ left: `${50 + 50 * hsv[1] * Math.sin(markerAngle)}%`, top: `${50 - 50 * hsv[1] * Math.cos(markerAngle)}%`, backgroundColor: preview }} />
      </div>
      <div className="flex min-w-[8rem] flex-1 flex-col gap-3">
        <div className="flex items-center gap-2"><span data-testid={`${testId}-preview`} className={`h-9 w-9 ${shape} border border-white/30`} style={{ backgroundColor: preview }} />
          <input data-testid={`${testId}-hex`} value={hex} maxLength={7} onChange={(e) => { const v = e.target.value.startsWith("#") ? e.target.value : `#${e.target.value}`; setHex(v); if (/^#[0-9a-f]{6}$/i.test(v)) { setHsv(hexToHsv(v)); onChange(v.toLowerCase()); } }}
            className="h-9 w-24 rounded-lg border border-white/15 bg-white/10 px-2 font-mono text-sm uppercase text-white outline-none focus:border-white/50" /></div>
        <label className="text-[10px] font-bold uppercase tracking-wider text-slate-300">Brightness
          <input data-testid={`${testId}-brightness`} type="range" min={0} max={100} value={Math.round(hsv[2] * 100)}
            onChange={(e) => { const next: [number, number, number] = [hsv[0], hsv[1], Number(e.target.value) / 100]; setHsv(next); setHex(hsvToHex(...next)); }}
            onPointerUp={() => commit(hsv)} onKeyUp={() => commit(hsv)}
            className="mt-1.5 block h-3 w-full cursor-pointer appearance-none rounded-full" style={{ background: `linear-gradient(to right, #000, ${hsvToHex(hsv[0], hsv[1], 1)})` }} /></label>
        <button type="button" data-testid={`${testId}-wheel-done`} onClick={() => { commit(hsv); setOpen(false); }} className="self-start rounded-full bg-white px-4 py-1.5 text-xs font-bold uppercase text-[#2f3850]">Use this color</button>
      </div>
    </div>}
  </div>;
}
