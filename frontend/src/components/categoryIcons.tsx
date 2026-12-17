import { Banknote, BookOpen, CalendarClock, Car, Eye, Flag, Flame, Heart, House, Navigation, Shield, Star, Trophy, User, Utensils, Zap } from "lucide-react";
import type { LucideProps } from "lucide-react";
import { forwardRef } from "react";
import type { LucideIcon } from "lucide-react";

/** Mirror-ball silhouette for the Upcoming events category. */
const DiscoBall = forwardRef<SVGSVGElement, LucideProps>(({ size = 24, ...props }, ref) => (
  <svg ref={ref} width={size} height={size} viewBox="0 0 24 24" fill="currentColor" {...props} strokeWidth={0}>
    <rect x="11.25" y="0.5" width="1.5" height="4" rx=".6" />
    <circle cx="12" cy="13.5" r="9" />
    <path d="M3.4 11h17.2M3.2 15.5h17.6M5.6 7.2h12.8M6 19.6h12M12 4.5v18M7.6 5.8c-1.9 4.6-1.9 10.8 0 15.4M16.4 5.8c1.9 4.6 1.9 10.8 0 15.4" stroke="#0006" strokeWidth="1.1" fill="none" />
  </svg>
));
DiscoBall.displayName = "DiscoBall";
import { renderToStaticMarkup } from "react-dom/server";
import type { Category, IconName } from "@/lib/types";

// Filled silhouette glyphs: lucide paths rendered with fill so they read as solid shapes, not line art.
export const iconChoices: Array<{ value: IconName; label: string; Icon: LucideIcon }> = [
  { value: "heart", label: "Heart", Icon: Heart },
  { value: "star", label: "Star", Icon: Star },
  { value: "house", label: "House", Icon: House },
  { value: "food", label: "Food", Icon: Utensils },
  { value: "flame", label: "Flame", Icon: Flame },
  { value: "zap", label: "Bolt", Icon: Zap },
  { value: "shield", label: "Shield", Icon: Shield },
  { value: "car", label: "Car", Icon: Car },
  { value: "book", label: "Book", Icon: BookOpen },
  { value: "compass", label: "Arrow", Icon: Navigation },
  { value: "trophy", label: "Trophy", Icon: Trophy },
  { value: "crosshair", label: "Flag", Icon: Flag },
  { value: "money", label: "Money", Icon: Banknote },
  { value: "disco", label: "Disco", Icon: DiscoBall as LucideIcon },
  { value: "person", label: "Person", Icon: User },
  { value: "appointment", label: "Appointment", Icon: CalendarClock },
  { value: "eye", label: "Eye", Icon: Eye },
];

const iconFor = (name: IconName | undefined) => (iconChoices.find((choice) => choice.value === name) ?? iconChoices[1]).Icon;

/** Custom letters ("txt:AB") are stored in the same icon field as the built-in glyphs. */
export const lettersOf = (name: IconName | undefined) => (name?.startsWith("txt:") ? name.slice(4) : null);

export function Glyph({ name, size = 18 }: { name: IconName | undefined; size?: number }) {
  const letters = lettersOf(name);
  if (letters) return <span className="inline-grid place-items-center font-heading font-black leading-none tracking-tight" style={{ width: size * 1.15, height: size, fontSize: size * (letters.length === 1 ? 0.95 : letters.length === 2 ? 0.72 : 0.56) }}>{letters}</span>;
  const Icon = iconFor(name);
  // Eye and appointment lose their inner detail when filled, so they stay bold outlines.
  if (name === "eye" || name === "appointment") return <Icon size={size} strokeWidth={2.6} />;
  return <Icon size={size} fill="currentColor" strokeWidth={1.6} />;
}

/** A category's icon: the uploaded image if there is one, otherwise its filled glyph. */
export function CategoryGlyph({ category, size = 18 }: { category: Category | undefined; size?: number }) {
  if (category?.custom_icon) return <img src={category.custom_icon} alt="" className="object-contain" style={{ width: size, height: size }} />;
  return <Glyph name={category?.icon} size={size} />;
}

/** Inner HTML for a friend's live-location dot (glyph only; the name is added as text by the map). */
export function friendDotHtml(icon: IconName) {
  return renderToStaticMarkup(<Glyph name={icon} size={13} />);
}

const SAFE_DATA_URL = /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i;

/** HTML for a GTA-style map blip: white filled glyph on the category colour. */
export function markerHtml(category: Category | undefined, selected: boolean) {
  const color = category?.color ?? "#ff2a85";
  const custom = category?.custom_icon && SAFE_DATA_URL.test(category.custom_icon) ? category.custom_icon : null;
  const inner = custom ? `<img src="${custom}" alt="" />` : renderToStaticMarkup(<Glyph name={category?.icon} size={14} />);
  return `<span class="vq-blip${selected ? " vq-blip--selected" : ""}" style="--blip-color:${color}">${inner}</span>`;
}

/** "Going together": up to 4 small dots in the colours of friends who accepted my invite, tucked on a pin's corner. */
export function goingDotsHtml(colors: string[] | undefined) {
  const safe = (colors ?? []).filter((c) => /^#[0-9a-f]{6}$/i.test(c));
  if (!safe.length) return "";
  const dots = safe.slice(0, 4).map((c) => `<i style="background:${c}"></i>`).join("");
  return `<span class="vq-going" data-going="${safe.length}">${dots}${safe.length > 4 ? `<b>+${safe.length - 4}</b>` : ""}</span>`;
}

/** Saved places use a different blip: a white square with a dark bookmark, so they never read as missions. */
export function placeMarkerHtml(color: string, ring: string | null) {
  const safe = (c: string | null) => (c && /^#[0-9a-f]{6}$/i.test(c) ? c : null);
  return `<span class="vq-place${ring ? " vq-place--ring" : ""}" style="background:${safe(color) ?? "#fff"};--ring:${safe(ring) ?? "transparent"}"><svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M6 2h12a1 1 0 0 1 1 1v19l-7-4.5L5 22V3a1 1 0 0 1 1-1z"/></svg></span>`;
}
