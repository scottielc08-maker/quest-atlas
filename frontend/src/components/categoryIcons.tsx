import { BookOpen, Car, Flag, Flame, Heart, House, Navigation, Shield, Star, Trophy, Utensils, Zap } from "lucide-react";
import type { LucideIcon } from "lucide-react";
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
];

const iconFor = (name: IconName | undefined) => (iconChoices.find((choice) => choice.value === name) ?? iconChoices[1]).Icon;

export function Glyph({ name, size = 18 }: { name: IconName | undefined; size?: number }) {
  const Icon = iconFor(name);
  return <Icon size={size} fill="currentColor" strokeWidth={1.6} />;
}

/** A category's icon: the uploaded image if there is one, otherwise its filled glyph. */
export function CategoryGlyph({ category, size = 18 }: { category: Category | undefined; size?: number }) {
  if (category?.custom_icon) return <img src={category.custom_icon} alt="" className="object-contain" style={{ width: size, height: size }} />;
  return <Glyph name={category?.icon} size={size} />;
}

const SAFE_DATA_URL = /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i;

/** HTML for a GTA-style map blip: white filled glyph on the category colour. */
export function markerHtml(category: Category | undefined, selected: boolean) {
  const color = category?.color ?? "#ff2a85";
  const custom = category?.custom_icon && SAFE_DATA_URL.test(category.custom_icon) ? category.custom_icon : null;
  const inner = custom ? `<img src="${custom}" alt="" />` : renderToStaticMarkup(<Glyph name={category?.icon} size={20} />);
  return `<span class="vq-blip${selected ? " vq-blip--selected" : ""}" style="--blip:${color}">${inner}</span>`;
}
