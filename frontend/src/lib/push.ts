import { apiGet, apiPost } from "@/lib/api";
import type { PushConfig } from "@/lib/types";

function keyBytes(value: string): Uint8Array<ArrayBuffer> {
  const raw = atob((value + "=".repeat((4 - (value.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

export const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** Must run straight from a tap: iOS only allows the permission prompt inside a user gesture. */
export async function enablePush(): Promise<void> {
  if (!pushSupported()) throw new Error("On iPhone, add ViceQuest to your Home Screen first, then open it from there.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Notifications are blocked — allow them in your phone settings.");
  const config = await apiGet<PushConfig>("/push/config");
  const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  const subscription = (await registration.pushManager.getSubscription()) ?? (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(config.public_key) }));
  const json = subscription.toJSON();
  await apiPost<PushConfig>("/push/subscriptions", { endpoint: json.endpoint, keys: json.keys });
}
