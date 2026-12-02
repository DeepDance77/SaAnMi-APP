import type { UserCreateInput } from '@saanmi/shared-types';
import { validateEmail, validatePassword, validateUsername } from '@saanmi/validation';

/** Prüfung vor dem Absenden (Komfort) – das Backend prüft unabhängig davon selbst. */
export function validateNewUser(input: UserCreateInput): Partial<Record<keyof UserCreateInput, string>> {
  const errors: Partial<Record<keyof UserCreateInput, string>> = {};
  const u = validateUsername(input.username);
  if (!u.ok) errors.username = u.errors[0];
  const e = validateEmail(input.email);
  if (!e.ok) errors.email = e.errors[0];
  if (!input.first_name.trim()) errors.first_name = 'Bitte Vornamen eingeben.';
  if (!input.last_name.trim()) errors.last_name = 'Bitte Nachnamen eingeben.';
  const p = validatePassword(input.password);
  if (!p.ok) errors.password = p.errors[0];
  return errors;
}

