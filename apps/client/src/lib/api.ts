import type { HealthResponse } from '@saanmi/shared-types';
import { Platform } from 'react-native';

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

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const DEFAULT_TIMEOUT_MS = 8000;

export async function apiGet<T>(path: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${getApiBaseUrl()}/v1${path}`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) throw new ApiError(`Serverfehler (${res.status})`, res.status);
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError('Server nicht erreichbar');
  } finally {
    clearTimeout(timer);
  }
}

export function fetchHealth(): Promise<HealthResponse> {
  return apiGet<HealthResponse>('/health');
}
