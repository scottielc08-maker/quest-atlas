import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import type { MissionPhoto } from "@/lib/types";

/** Shrink a phone photo to at most 1400px on its long side and re-encode as JPEG so it stays light to store and load. */
export async function compressPhoto(file: File, maxSide = 1400): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.82);
}

/** The mission's photo, loaded only when its full detail page is open. */
export function MissionPhotoImage({ missionId, version, path }: { missionId: string; version: string; path?: string }) {
  const url = path ?? `/missions/${missionId}/photo`;
  const { data, isLoading } = useQuery({ queryKey: ["mission-photo", url, version], queryFn: () => apiGet<MissionPhoto>(url), staleTime: Infinity });
  if (isLoading) return <div data-testid="mission-detail-photo-loading" className="mt-3 h-48 w-full animate-pulse rounded-2xl bg-white/10" />;
  if (!data) return null;
  return <a href={data.photo} target="_blank" rel="noreferrer" data-testid="mission-detail-photo-link"><img data-testid="mission-detail-photo" src={data.photo} alt="Mission photo" className="mt-3 max-h-72 w-full rounded-2xl object-cover shadow-lg" /></a>;
}
