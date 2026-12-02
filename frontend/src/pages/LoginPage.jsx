import { useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../features/auth/useAuth.js';

const notices = {
  denied: 'Front Desk access denied. Sign in with a Front Desk account.',
  expired: 'Your session has expired. Sign in again.',
};

function loginError(error) {
  if (error.response?.status === 401) return 'Invalid login or password.';
  if (error.response?.status === 400) return 'Check your login and password and try again.';
  if (error.response?.status === 503) return 'Sign-in is temporarily unavailable. Try again shortly.';
  return 'Could not sign in. Check your connection and try again.';
}

export function LoginPage() {
  const { role, notice, signIn } = useAuth();
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState({});
  const heading = useRef(null);
  const loginInput = useRef(null);
  const passwordInput = useRef(null);
  const activeRequest = useRef(null);

  useEffect(() => {
    heading.current?.focus();
    return () => activeRequest.current?.abort();
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    if (activeRequest.current) return;

    const fieldErrors = {};
    if (!login.trim()) fieldErrors.login = 'Enter your staff login.';
    if (!password.trim()) {
      fieldErrors.password = 'Enter your password.';
    } else if (new TextEncoder().encode(password).length > 72) {
      fieldErrors.password = 'The password exceeds the 72-byte limit.';
    }
    setErrors(fieldErrors);
    if (fieldErrors.login || fieldErrors.password) {
      (fieldErrors.login ? loginInput : passwordInput).current.focus();
      return;
    }

    const request = new AbortController();
    activeRequest.current = request;
    setPending(true);
    try {
      await signIn(login, password, request.signal);
    } catch (error) {
      if (!request.signal.aborted) setErrors({ form: loginError(error) });
    } finally {
      if (!request.signal.aborted) {
        activeRequest.current = null;
        setPassword('');
        setPending(false);
      }
    }
  }

  if (role === 'FRONT_DESK') return <Navigate to="/front-desk" replace />;

  const message = errors.form || notices[notice];

  return (
    <section className="login-panel" aria-labelledby="sign-in-heading">
      <h1 id="sign-in-heading" ref={heading} tabIndex={-1}>Front Desk sign-in</h1>
      <p className="page-intro">Use your clinic staff account to access reception.</p>
      {message && <p className="auth-message" role="alert">{message}</p>}
      <form className="login-form" onSubmit={handleSubmit} noValidate>
        <div className="form-field">
          <label htmlFor="staff-login">Staff login</label>
          <input
            id="staff-login"
            ref={loginInput}
            name="login"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            value={login}
            readOnly={pending}
            aria-invalid={Boolean(errors.login)}
            aria-describedby={errors.login ? 'login-error' : undefined}
            onChange={(event) => setLogin(event.target.value)}
          />
          {errors.login && <p className="field-error" id="login-error">{errors.login}</p>}
        </div>
        <div className="form-field">
          <label htmlFor="staff-password">Password</label>
          <input
            id="staff-password"
            ref={passwordInput}
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            readOnly={pending}
            aria-invalid={Boolean(errors.password)}
            aria-describedby={errors.password ? 'password-error' : undefined}
            onChange={(event) => setPassword(event.target.value)}
          />
          {errors.password && <p className="field-error" id="password-error">{errors.password}</p>}
        </div>
        <button type="submit" disabled={pending}>Sign in</button>
        {pending && <p className="sign-in-status" role="status">Signing in…</p>}
      </form>
    </section>
  );
}
