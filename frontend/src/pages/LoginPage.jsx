import { useEffect, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { staffWorkspaces } from '../features/auth/staffWorkspaces.js';
import { useAuth } from '../features/auth/useAuth.js';
import { WorkspaceAccessDenied } from '../features/auth/WorkspaceAccessDenied.jsx';

function loginError(error) {
  if (error.response?.status === 401) return 'Invalid login or password.';
  if (error.response?.status === 400) return 'Check your login and password and try again.';
  if (error.response?.status === 503) return 'Sign-in is temporarily unavailable. Try again shortly.';
  return 'Could not sign in. Check your connection and try again.';
}

export function LoginPage({ expectedRole = 'FRONT_DESK' }) {
  const { role, notice, signIn } = useAuth();
  const workspace = staffWorkspaces[expectedRole];
  const isDoctor = expectedRole === 'DOCTOR';
  const alternate = staffWorkspaces[isDoctor ? 'FRONT_DESK' : 'DOCTOR'];
  const intro = expectedRole === 'ADMIN' ? 'Sign in to manage doctors.'
    : isDoctor ? 'Use your doctor account to access your workspace.' : 'Use your clinic staff account to access reception.';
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
      await signIn(login, password, request.signal, expectedRole);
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

  if (role === expectedRole) return <Navigate to={workspace.path} replace />;
  if (role) return <WorkspaceAccessDenied activeRole={role} requiredRole={expectedRole} />;

  const notices = {
    denied: `${workspace.label} access denied. Sign in with a ${workspace.label} account.`,
    expired: 'Your session has expired. Sign in again.',
  };
  const message = errors.form || (notice?.role === expectedRole && notices[notice.kind]);

  return (
    <section className="login-panel" aria-labelledby="sign-in-heading">
      <h1 id="sign-in-heading" ref={heading} tabIndex={-1}>{workspace.label} sign-in</h1>
      <p className="page-intro">
        {intro}
      </p>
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
      <p className="login-alternate">
        <Link to={expectedRole === 'ADMIN' ? '/login' : alternate.loginPath}>
          {expectedRole === 'ADMIN' ? 'Front Desk sign-in' : `${alternate.label} sign-in`}
        </Link>
        {expectedRole === 'FRONT_DESK' && <> · <Link to="/admin/login">Admin sign-in</Link></>}
      </p>
    </section>
  );
}
