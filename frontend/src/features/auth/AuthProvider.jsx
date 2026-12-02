import { useEffect, useRef, useState } from 'react';
import { requestWithStaffToken } from '../../services/api.js';
import { loginStaff } from '../../services/authApi.js';
import { staffWorkspaces } from './staffWorkspaces.js';
import { AuthContext } from './useAuth.js';

const signedOut = { session: null, notice: null };

export function AuthProvider({ children }) {
  const [auth, setAuth] = useState(signedOut);
  const currentSession = useRef(null);

  function clearSession(kind = null, role = currentSession.current?.role) {
    const previous = currentSession.current;
    currentSession.current = null;
    previous?.controller.abort();
    setAuth(kind ? { session: null, notice: { kind, role } } : signedOut);
  }

  useEffect(() => {
    const session = auth.session;
    if (!session) return;

    function expireIfNeeded() {
      if (currentSession.current === session && Date.now() >= session.expiresAt) {
        clearSession('expired');
      }
    }

    const timer = window.setTimeout(expireIfNeeded, Math.max(0, session.expiresAt - Date.now()));
    document.addEventListener('visibilitychange', expireIfNeeded);
    window.addEventListener('pageshow', expireIfNeeded);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', expireIfNeeded);
      window.removeEventListener('pageshow', expireIfNeeded);
    };
  }, [auth.session]);

  async function signIn(login, password, signal, expectedRole) {
    setAuth((previous) => ({ ...previous, notice: null }));
    const response = await loginStaff(login, password, signal);
    signal.throwIfAborted();

    if (!Object.hasOwn(staffWorkspaces, expectedRole) || !Object.hasOwn(staffWorkspaces, response?.role)) {
      throw new Error('Unexpected staff login response.');
    }
    if (response.role !== expectedRole) {
      clearSession('denied', expectedRole);
      return;
    }

    if (response.tokenType !== 'Bearer' ||
        typeof response.accessToken !== 'string' || !response.accessToken.trim() ||
        !Number.isFinite(response.expiresIn) || response.expiresIn <= 0 || response.expiresIn > 900) {
      throw new Error('Unexpected staff login response.');
    }

    currentSession.current?.controller.abort();
    const session = {
      accessToken: response.accessToken,
      role: response.role,
      login: response.role === 'DOCTOR' ? login : undefined,
      expiresAt: Date.now() + response.expiresIn * 1000,
      controller: new AbortController(),
    };
    currentSession.current = session;
    setAuth({ session, notice: null });
  }

  async function requestForRole(role, method, path, { data, signal } = {}) {
    const session = currentSession.current;
    const label = staffWorkspaces[role].label;
    if (session?.role !== role) throw new Error(`A ${label} session is required.`);
    if (Date.now() >= session.expiresAt) {
      clearSession('expired');
      throw new Error(`The ${label} session has expired.`);
    }

    const sessionSignal = session.controller.signal;
    const requestSignal = signal ? AbortSignal.any([sessionSignal, signal]) : sessionSignal;
    try {
      const response = await requestWithStaffToken(role, method, path, session.accessToken, {
        data,
        signal: requestSignal,
      });
      requestSignal.throwIfAborted();
      return response;
    } catch (error) {
      if (currentSession.current === session && !requestSignal.aborted) {
        if (error.response?.status === 401) clearSession('expired');
        if (error.response?.status === 403) clearSession('denied');
      }
      throw error;
    }
  }

  return (
    <AuthContext.Provider value={{
      role: auth.session?.role,
      login: auth.session?.login,
      notice: auth.notice,
      signIn,
      signOut: () => clearSession(),
      requestFrontDesk: (method, path, options) => requestForRole('FRONT_DESK', method, path, options),
      requestDoctor: (method, path, options) => requestForRole('DOCTOR', method, path, options),
      requestAdmin: (method, path, options) => requestForRole('ADMIN', method, path, options),
    }}>
      {children}
    </AuthContext.Provider>
  );
}
