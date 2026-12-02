/**
 * Clientseitige Eingabeprüfung für eine bessere Benutzerführung.
 * WICHTIG: Ersetzt NIEMALS die Prüfung im Backend – das Backend validiert immer selbst.
 */

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[a-zA-Z0-9._-]{3,32}$/;

export function validateEmail(value: string): ValidationResult {
  const v = value.trim();
  const errors: string[] = [];
  if (!v) errors.push('Bitte eine E-Mail-Adresse eingeben.');
  else if (v.length > 254 || !EMAIL_RE.test(v)) errors.push('Die E-Mail-Adresse ist ungültig.');
  return { ok: errors.length === 0, errors };
}

export function validateUsername(value: string): ValidationResult {
  const errors: string[] = [];
  if (!USERNAME_RE.test(value)) {
    errors.push('Benutzername: 3–32 Zeichen, nur Buchstaben, Ziffern, Punkt, Binde- und Unterstrich.');
  }
  return { ok: errors.length === 0, errors };
}

/** Mindestanforderungen an Passwörter (Länge vor Komplexität, vgl. NIST SP 800-63B). */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

export function validatePassword(value: string): ValidationResult {
  const errors: string[] = [];
  if (value.length < PASSWORD_MIN_LENGTH) {
    errors.push(`Das Passwort muss mindestens ${PASSWORD_MIN_LENGTH} Zeichen lang sein.`);
  }
  if (value.length > PASSWORD_MAX_LENGTH) {
    errors.push(`Das Passwort darf höchstens ${PASSWORD_MAX_LENGTH} Zeichen lang sein.`);
  }
  if (value.trim().length === 0 && value.length > 0) {
    errors.push('Das Passwort darf nicht nur aus Leerzeichen bestehen.');
  }
  return { ok: errors.length === 0, errors };
}

/** Radius eines Favoritenorts (Family Locator, Abschnitt 10.3) in Metern. */
export const PLACE_RADIUS_MIN_M = 50;
export const PLACE_RADIUS_MAX_M = 5000;

export function validatePlaceRadius(meters: number): ValidationResult {
  const errors: string[] = [];
  if (!Number.isFinite(meters) || meters < PLACE_RADIUS_MIN_M || meters > PLACE_RADIUS_MAX_M) {
    errors.push(`Der Radius muss zwischen ${PLACE_RADIUS_MIN_M} und ${PLACE_RADIUS_MAX_M} m liegen.`);
  }
  return { ok: errors.length === 0, errors };
}
