import { useEffect, useRef, useState } from 'react';
import { requestWithStaffToken } from '../../services/api.js';
import { loginStaff } from '../../services/authApi.js';
import { AuthContext } from './useAuth.js';

const signedOut = { session: null, notice: null };

export function AuthProvider({ children }) {
  const [auth, setAuth] = useState(signedOut);
  const currentSession = useRef(null);

  function clearSession(notice = null) {
    const previous = currentSession.current;
    currentSession.current = null;
    previous?.controller.abort();
    setAuth(notice ? { session: null, notice } : signedOut);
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

  async function signIn(login, password, signal) {
    setAuth((previous) => ({ ...previous, notice: null }));
    const response = await loginStaff(login, password, signal);
    signal.throwIfAborted();

    if (response?.role === 'DOCTOR') {
      clearSession('denied');
      return;
    }

    if (response?.role !== 'FRONT_DESK' || response.tokenType !== 'Bearer' ||
        typeof response.accessToken !== 'string' || !response.accessToken.trim() ||
        !Number.isFinite(response.expiresIn) || response.expiresIn <= 0 || response.expiresIn > 900) {
      throw new Error('Unexpected staff login response.');
    }

    currentSession.current?.controller.abort();
    const session = {
      accessToken: response.accessToken,
      role: response.role,
      expiresAt: Date.now() + response.expiresIn * 1000,
      controller: new AbortController(),
    };
    currentSession.current = session;
    setAuth({ session, notice: null });
  }

  async function requestFrontDesk(method, path, { data, signal } = {}) {
    const session = currentSession.current;
    if (!session) throw new Error('A Front Desk session is required.');
    if (Date.now() >= session.expiresAt) {
      clearSession('expired');
      throw new Error('The Front Desk session has expired.');
    }

    const sessionSignal = session.controller.signal;
    const requestSignal = signal ? AbortSignal.any([sessionSignal, signal]) : sessionSignal;
    try {
      const response = await requestWithStaffToken(method, path, session.accessToken, {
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
      notice: auth.notice,
      signIn,
      signOut: () => clearSession(),
      requestFrontDesk,
    }}>
      {children}
    </AuthContext.Provider>
  );
}
