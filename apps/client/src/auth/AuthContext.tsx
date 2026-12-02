import type { FeatureArea, PermissionAction, UserMe } from '@saanmi/shared-types';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import {
  api,
  loginRequest,
  logoutRequest,
  refreshSession,
  setAccessToken,
  setOnAuthLost,
} from '@/lib/api';
import { unregisterPush } from '@/lib/push';
import { disableWebPush } from '@/lib/webpush';

type AuthState =
  | { status: 'loading'; user: null }
  | { status: 'signedOut'; user: null }
  | { status: 'signedIn'; user: UserMe };

interface AuthContextValue {
  state: AuthState;
  user: UserMe | null;
  login: (login: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  reloadUser: () => Promise<void>;
  setUser: (u: UserMe) => void;
  /** Nur für die Anzeige – entscheidend ist immer die Prüfung im Backend. */
  can: (area: FeatureArea, action: PermissionAction) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading', user: null });

  useEffect(() => {
    setOnAuthLost(() => {
      setAccessToken(null);
      setState({ status: 'signedOut', user: null });
    });
    // Beim Start: bestehende Sitzung wiederherstellen (Cookie bzw. sicherer Speicher)
    refreshSession().then((res) =>
      setState(res ? { status: 'signedIn', user: res.user } : { status: 'signedOut', user: null }),
    );
    return () => setOnAuthLost(null);
  }, []);

  const login = useCallback(async (loginName: string, password: string) => {
    const res = await loginRequest(loginName.trim(), password);
    setState({ status: 'signedIn', user: res.user });
  }, []);

  const logout = useCallback(async () => {
    await unregisterPush();
    await disableWebPush(); // Browser: keine Meldungen für den abgemeldeten Benutzer mehr
    await logoutRequest();
    setState({ status: 'signedOut', user: null });
  }, []);

  const reloadUser = useCallback(async () => {
    const me = await api<UserMe>('/me');
    setState({ status: 'signedIn', user: me });
  }, []);

  const setUser = useCallback((u: UserMe) => setState({ status: 'signedIn', user: u }), []);

  const value = useMemo<AuthContextValue>(
    () => ({
      state,
      user: state.user,
      login,
      logout,
      reloadUser,
      setUser,
      can: (area, action) => !!state.user?.permissions[area]?.includes(action),
    }),
    [state, login, logout, reloadUser, setUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth muss innerhalb von <AuthProvider> verwendet werden');
  return ctx;
}
