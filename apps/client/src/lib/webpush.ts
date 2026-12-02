/**
 * Web-Push im Browser – kostenlos, ohne App Store und ohne Apple Developer Program.
 *
 * - Android/Desktop: Chrome, Edge, Firefox direkt im Browser.
 * - iPhone/iPad (iOS 16.4+): nur als Web-App auf dem Home-Bildschirm
 *   (Safari → Teilen → „Zum Home-Bildschirm“) und nur nach Tippen auf „Aktivieren“.
 */
import { Platform } from 'react-native';

import { api } from './api';

export type WebPushState =
  | 'unsupported' // Browser kann kein Push
  | 'needs_home_screen' // iPhone/iPad: erst zum Home-Bildschirm hinzufügen
  | 'not_configured' // Server hat keine VAPID-Schlüssel
  | 'denied' // im Browser blockiert
  | 'available' // kann aktiviert werden
  | 'enabled'; // dieser Browser erhält Push

export function isIos(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  // iPadOS meldet sich als Mac – aber mit Touch
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1);
}

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia?.('(display-mode: standalone)').matches === true || nav.standalone === true;
}

function supported(): boolean {
  return (
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

/** base64url → Uint8Array (für applicationServerKey) */
export function base64UrlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const b64 = (s + pad).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function serverKey(): Promise<string | null> {
  const r = await api<{ public_key: string | null }>('/devices/web-push-key');
  return r.public_key;
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration('/');
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export async function webPushState(): Promise<WebPushState> {
  if (Platform.OS !== 'web') return 'unsupported';
  if (isIos() && !isStandalone()) return 'needs_home_screen';
  if (!supported()) return 'unsupported';
  if ((await serverKey()) === null) return 'not_configured';
  if (Notification.permission === 'denied') return 'denied';
  return (await currentSubscription()) ? 'enabled' : 'available';
}

function deviceName(): string {
  const ua = navigator.userAgent;
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) || isIos() ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Computer';
  return `${os} (Browser${isStandalone() ? ', Home-Bildschirm' : ''})`;
}

/** Muss direkt aus einem Tippen/Klick aufgerufen werden (Vorgabe von iOS). */
export async function enableWebPush(): Promise<WebPushState> {
  if (!supported()) return isIos() && !isStandalone() ? 'needs_home_screen' : 'unsupported';
  // Zuerst um Erlaubnis fragen – noch innerhalb der Nutzeraktion
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'available';
  const key = await serverKey();
  if (!key) return 'not_configured';
  const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;
  let sub: PushSubscription;
  try {
    sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(key) }));
  } catch (e) {
    const name = (e as DOMException).name;
    if (name === 'NotAllowedError') return 'denied';
    // z. B. AbortError: Push-Dienst des Browsers (Apple/Google/Mozilla) nicht erreichbar
    throw new Error('Der Push-Dienst deines Browsers ist gerade nicht erreichbar. Bitte später noch einmal versuchen.');
  }
  const json = sub.toJSON();
  await api('/devices', {
    method: 'POST',
    json: {
      platform: 'web',
      push_token: sub.endpoint,
      web_push_keys: { p256dh: json.keys?.p256dh, auth: json.keys?.auth },
      device_name: deviceName(),
    },
  });
  return 'enabled';
}

/** Abschalten bzw. beim Abmelden: Dieser Browser bekommt keine Meldungen mehr. */
export async function disableWebPush(): Promise<void> {
  if (!supported()) return;
  try {
    const sub = await currentSubscription();
    if (!sub) return;
    await api('/devices/unregister', { method: 'POST', json: { push_token: sub.endpoint } }).catch(() => {});
    await sub.unsubscribe();
  } catch {
    // ohne Abo nichts zu tun
  }
}
