import type { HealthResponse, TokenResponse } from '@saanmi/shared-types';
import { Platform } from 'react-native';

import { tokenStore } from './tokenStore';

/**
 * Basis-URL der API.
 * - Produktion/Web: EXPO_PUBLIC_API_URL (z. B. https://familie.duckdns.org/api)
 * - Web ohne Angabe: gleicher Ursprung ("/api"), Caddy leitet weiter
 * - Native Entwicklung ohne Angabe: lokales Backend
 * EXPO_PUBLIC_* landet im App-Bundle – dort niemals Geheimnisse ablegen!
 */
export function getApiBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL;
  if (configured) return configured.replace(/\/+$/, '');
  return Platform.OS === 'web' ? '/api' : 'http://localhost:8000/api';
}

/** Absolute Adresse für einen Server-Pfad wie /api/v1/… (für den Kurzbefehl auf dem iPhone). */
export function absoluteApiUrl(path: string, base = getApiBaseUrl()): string {
  const origin = /^https?:\/\//.test(base)
    ? new URL(base).origin
    : typeof window !== 'undefined'
      ? window.location.origin
      : '';
  return origin + path;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const DEFAULT_TIMEOUT_MS = 15000;
const isWeb = () => Platform.OS === 'web';

// ------------------------------------------------------------------ Sitzung

let accessToken: string | null = null;
let onAuthLost: (() => void) | null = null;
let refreshInFlight: Promise<TokenResponse | null> | null = null;

/** Access-Token nur im Arbeitsspeicher (nie in localStorage o. Ä.). */
export function setAccessToken(token: string | null) {
  accessToken = token;
}
export function getAccessToken() {
  return accessToken;
}
export function setOnAuthLost(cb: (() => void) | null) {
  onAuthLost = cb;
}

function errorMessage(body: unknown, status: number): string {
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail) && detail.length > 0) {
    const first = detail[0] as { msg?: string };
    if (first?.msg) return first.msg.replace(/^Value error, /, '');
  }
  if (status === 429) return 'Zu viele Versuche. Bitte warte einige Minuten.';
  if (status >= 500) return `Serverfehler (${status})`;
  return `Anfrage fehlgeschlagen (${status})`;
}

async function rawFetch(path: string, init: RequestInit, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(`${getApiBaseUrl()}/v1${path}`, { ...init, signal: controller.signal });
  } catch {
    throw new ApiError('Server nicht erreichbar');
  } finally {
    clearTimeout(timer);
  }
}

async function parse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  // JSON auch ohne (korrekten) content-type-Header auswerten
  const text = await res.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }
  if (!res.ok) throw new ApiError(errorMessage(body, res.status), res.status);
  if (body === null) throw new ApiError('Ungültige Antwort vom Server', res.status);
  return body as T;
}

/** Erneuert die Sitzung genau einmal, auch wenn mehrere Anfragen gleichzeitig 401 erhalten. */
export function refreshSession(): Promise<TokenResponse | null> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        let init: RequestInit;
        if (isWeb()) {
          init = {
            method: 'POST',
            credentials: 'include',
            headers: { 'X-SaAnMi-Client': 'web', Accept: 'application/json' },
          };
        } else {
          const stored = await tokenStore.getRefresh();
          if (!stored) return null;
          init = {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ refresh_token: stored }),
          };
        }
        const res = await rawFetch('/auth/refresh', init);
        if (!res.ok) {
          if (res.status === 401) await tokenStore.setRefresh(null);
          setAccessToken(null);
          return null;
        }
        const data = (await res.json()) as TokenResponse;
        setAccessToken(data.access_token);
        if (data.refresh_token) await tokenStore.setRefresh(data.refresh_token);
        return data;
      } catch {
        return null;
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
}

export interface ApiOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  json?: unknown;
  form?: FormData;
  auth?: boolean;
  /** Zeitlimit in ms (Standard 15 s; größere Uploads brauchen mehr). */
  timeoutMs?: number;
}

/** Zentrale Anfragefunktion: hängt das Token an und erneuert es bei Bedarf einmal. */
export async function api<T>(path: string, opts: ApiOptions = {}): Promise<T> {
  const { method = 'GET', json, form, auth = true, timeoutMs } = opts;
  const build = (): RequestInit => {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (json !== undefined) headers['Content-Type'] = 'application/json';
    if (auth && accessToken) headers.Authorization = `Bearer ${accessToken}`;
    return { method, headers, body: form ?? (json !== undefined ? JSON.stringify(json) : undefined) };
  };
  let res = await rawFetch(path, build(), timeoutMs);
  if (res.status === 401 && auth) {
    const renewed = await refreshSession();
    if (renewed) {
      res = await rawFetch(path, build(), timeoutMs);
    }
    if (res.status === 401) {
      onAuthLost?.();
    }
  }
  return parse<T>(res);
}

/** Lädt eine geschützte Datei (z. B. Profilbild) als Blob. */
export async function apiBlob(path: string): Promise<Blob> {
  const go = () =>
    rawFetch(path, { headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {} });
  let res = await go();
  if (res.status === 401 && (await refreshSession())) res = await go();
  if (!res.ok) throw new ApiError(`Datei nicht verfügbar (${res.status})`, res.status);
  return res.blob();
}

// ------------------------------------------------------------------ Anmeldung

export async function loginRequest(login: string, password: string): Promise<TokenResponse> {
  const res = await rawFetch('/auth/login', {
    method: 'POST',
    credentials: isWeb() ? 'include' : undefined,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      login,
      password,
      client: isWeb() ? 'web' : 'native',
      device_name: isWeb() ? 'Browser' : Platform.OS === 'ios' ? 'iPhone/iPad' : 'Android',
    }),
  });
  const data = await parse<TokenResponse>(res);
  setAccessToken(data.access_token);
  if (data.refresh_token) await tokenStore.setRefresh(data.refresh_token);
  return data;
}

export async function logoutRequest(): Promise<void> {
  try {
    if (accessToken) {
      await rawFetch('/auth/logout', {
        method: 'POST',
        credentials: isWeb() ? 'include' : undefined,
        headers: { Authorization: `Bearer ${accessToken}` },
      });
    }
  } catch {
    // Auch ohne Server lokal abmelden
  } finally {
    setAccessToken(null);
    await tokenStore.setRefresh(null);
  }
}

export function fetchHealth(): Promise<HealthResponse> {
  return api<HealthResponse>('/health', { auth: false });
}

/** Kompatibilität mit Phase 1 */
export function apiGet<T>(path: string): Promise<T> {
  return api<T>(path, { auth: false });
}
