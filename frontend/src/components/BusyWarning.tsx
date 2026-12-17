import { useQuery } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { apiGet } from "@/lib/api";
import type { CalendarEntry } from "@/lib/types";

const HOUR = 3_600_000;
const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** Heads-up in the mission form when the chosen date/time overlaps something already booked. */
export default function BusyWarning({ date, start, end, excludeId }: { date: string; start: string; end: string; excludeId: string | null }) {
  const dayStart = new Date(`${date}T00:00`);
  const valid = !Number.isNaN(dayStart.getTime());
  const dayEnd = new Date(dayStart.getTime() + 24 * HOUR);
  const { data = [] } = useQuery({
    queryKey: ["calendar", "day", date],
    queryFn: () => apiGet<CalendarEntry[]>(`/calendar?start=${encodeURIComponent(dayStart.toISOString())}&end=${encodeURIComponent(dayEnd.toISOString())}`),
    enabled: valid,
    staleTime: 30_000,
  });
  if (!valid) return null;
  const booked = data.filter((e) => e.mission_id !== excludeId && new Date(e.at) < dayEnd);
  if (booked.length === 0) return null;

  // Untimed new event, or no end: treat as a 1-hour slot when a start is set.
  const mine = start ? [new Date(`${date}T${start}`).getTime(), 0] : null;
  if (mine) { let e = end ? new Date(`${date}T${end}`).getTime() : mine[0] + HOUR; if (e <= mine[0]) e += 24 * HOUR; mine[1] = e; }
  const clashes = mine ? booked.filter((e) => { if (e.all_day) return false; const s = new Date(e.at).getTime(); const f = e.end ? new Date(e.end).getTime() : s + HOUR; return s < mine[1] && f > mine[0]; }) : [];

  if (clashes.length) return <div data-testid="busy-warning-overlap" className="vq-pop mt-3 flex gap-2.5 rounded-2xl border border-[#ffb35c]/50 bg-[#ffb35c]/15 p-3 text-sm text-[#ffe2bd]">
    <AlertTriangle size={18} className="mt-0.5 shrink-0 text-[#ffb35c]" />
    <div><div className="font-bold text-[#ffcf91]">Heads up — this overlaps</div>
      <ul className="mt-0.5 space-y-0.5">{clashes.map((e, i) => <li key={i} data-testid={`busy-clash-${e.mission_id}`}>{e.title} · {clock(e.at)}{e.end ? `–${clock(e.end)}` : ""}</li>)}</ul></div>
  </div>;
  return <div data-testid="busy-warning-day" className="mt-3 rounded-2xl bg-white/[.07] px-3 py-2 text-xs text-slate-300">
    Also that day: {booked.slice(0, 3).map((e) => `${e.title}${e.all_day ? "" : ` (${clock(e.at)})`}`).join(", ")}{booked.length > 3 ? ` +${booked.length - 3} more` : ""}
  </div>;
}
