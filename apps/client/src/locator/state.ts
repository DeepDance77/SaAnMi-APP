/** Gemeinsamer Zustand der eigenen Standortübertragung (für Anzeige in der App). */
export interface TrackingState {
  /** Ortung läuft gerade */
  active: boolean;
  /** background: auch bei geschlossener App (iOS/Android); foreground: nur solange geöffnet */
  mode: 'background' | 'foreground' | 'none';
  permission: 'granted' | 'foreground_only' | 'denied' | 'unavailable' | 'unknown';
  lastSentAt: string | null;
  lastError: string | null;
  pending: number;
}

let state: TrackingState = {
  active: false,
  mode: 'none',
  permission: 'unknown',
  lastSentAt: null,
  lastError: null,
  pending: 0,
};
const listeners = new Set<(s: TrackingState) => void>();

export function getTrackingState(): TrackingState {
  return state;
}

export function setTrackingState(patch: Partial<TrackingState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l(state));
}

export function subscribeTracking(cb: (s: TrackingState) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export interface TrackingOptions {
  battery: boolean;
}
