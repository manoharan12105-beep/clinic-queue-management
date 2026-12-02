// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createBrowserRouter, createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../src/features/auth/AuthProvider.jsx';
import { useAuth } from '../src/features/auth/useAuth.js';
import { AppLayout } from '../src/layouts/AppLayout.jsx';
import { LoginPage } from '../src/pages/LoginPage.jsx';
import { RequireStaffRole } from '../src/routes/RequireStaffRole.jsx';
import { routes } from '../src/routes/router.jsx';
import { api } from '../src/services/api.js';

const originalAdapter = api.defaults.adapter;
const credentials = { login: 'synthetic-doctor', password: 'synthetic-password' };
const doctorSession = { accessToken: 'synthetic-doctor-token', tokenType: 'Bearer', expiresIn: 900, role: 'DOCTOR' };
const frontDeskSession = { ...doctorSession, accessToken: 'synthetic-front-desk-token', role: 'FRONT_DESK' };
let router;
let adapter;

function renderRouter(testRouter) {
  router = testRouter;
  render(<AuthProvider><RouterProvider router={router} /></AuthProvider>);
}

function renderApp(path = '/doctor/login') {
  renderRouter(createMemoryRouter(routes, { initialEntries: [path] }));
}

function submitLogin(session = doctorSession) {
  adapter.mockResolvedValueOnce({ status: 200, data: session });
  fireEvent.change(screen.getByLabelText('Staff login'), { target: { value: credentials.login } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: credentials.password } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
}

function ProtectedRequestProbe() {
  const { requestDoctor, requestFrontDesk } = useAuth();

  return (
    <>
      <button type="button" onClick={() => requestDoctor('GET', '/doctor/queue').catch(() => {})}>
        Read doctor queue
      </button>
      <button type="button" onClick={() => requestDoctor('GET', '/front-desk/visits/today').catch(() => {})}>
        Try the Front Desk endpoint
      </button>
      <button type="button" onClick={() => requestFrontDesk('GET', '/front-desk/visits/today').catch(() => {})}>
        Try the Front Desk session helper
      </button>
    </>
  );
}

function renderProtectedRequest() {
  renderRouter(createMemoryRouter([{
    element: <AppLayout />,
    children: [
      { path: '/doctor/login', element: <LoginPage expectedRole="DOCTOR" /> },
      {
        element: <RequireStaffRole requiredRole="DOCTOR" />,
        children: [{ path: '/doctor', element: <ProtectedRequestProbe /> }],
      },
    ],
  }], { initialEntries: ['/doctor/login'] }));
}

async function popHistory(direction) {
  let poppedPath;
  await act(async () => {
    await new Promise((resolve) => {
      window.addEventListener('popstate', () => {
        poppedPath = window.location.pathname;
        resolve();
      }, { once: true, capture: true });
      window.history[direction]();
    });
  });
  return poppedPath;
}

beforeEach(() => {
  adapter = vi.fn(async (request) => ({
    status: 200,
    data: {
      '/front-desk/visits/today': { clinicDate: '2026-12-02', visits: [] },
      '/doctor/queue': '{"clinicDate":"2026-12-02","current":null,"waiting":[]}',
    }[request.url] ?? [],
  }));
  api.defaults.adapter = adapter;
});

afterEach(() => {
  cleanup();
  router?.dispose();
  router = undefined;
  api.defaults.adapter = originalAdapter;
  vi.restoreAllMocks();
});

describe('Doctor authentication and routing', () => {
  it('uses the shared login endpoint before loading the protected doctor workspace', async () => {
    renderApp('/login');
    fireEvent.click(screen.getByRole('link', { name: 'Doctor sign-in' }));
    await screen.findByRole('heading', { name: 'Doctor sign-in' });
    submitLogin();

    expect(await screen.findByRole('heading', { name: 'Doctor Dashboard' })).toBeTruthy();
    expect(await screen.findByText('No patients are waiting.')).toBeTruthy();
    expect(screen.getByText(credentials.login)).toBeTruthy();
    expect(router.state.location.pathname).toBe('/doctor');
    expect(screen.getByRole('banner').textContent).toContain('Doctor');
    expect(adapter.mock.calls.map(([request]) => request.url)).toEqual(['/auth/login', '/doctor/queue']);
    const [request] = adapter.mock.calls[0];
    expect(request.url).toBe('/auth/login');
    expect(request.method).toBe('post');
    expect(JSON.parse(request.data)).toEqual(credentials);
    expect(request.headers.has('Authorization')).toBe(false);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    await act(() => router.navigate('/'));
    await waitFor(() => expect(router.state.location.pathname).toBe('/doctor'));
  });

  it('rejects Front Desk credentials on Doctor sign-in and allows the original Front Desk sign-in', async () => {
    renderApp();
    submitLogin(frontDeskSession);

    expect((await screen.findByRole('alert')).textContent).toMatch(/Doctor access denied/);
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
    expect(screen.getByLabelText('Password').value).toBe('');
    expect(adapter).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('link', { name: 'Front Desk sign-in' }));
    await screen.findByRole('heading', { name: 'Front Desk sign-in' });
    expect(screen.queryByRole('alert')).toBeNull();
    submitLogin(frontDeskSession);
    expect(await screen.findByRole('heading', { name: 'Welcome to the Front Desk' })).toBeTruthy();
  });

  it('redirects unauthenticated doctor deep links to Doctor sign-in', async () => {
    renderApp('/doctor');

    await screen.findByRole('heading', { name: 'Doctor sign-in' });
    expect(router.state.location.pathname).toBe('/doctor/login');
    expect(adapter).not.toHaveBeenCalled();
  });

  it.each([
    [frontDeskSession, '/login', '/doctor', 'Doctor', 'Front Desk'],
    [doctorSession, '/doctor/login', '/front-desk', 'Front Desk', 'Doctor'],
  ])('keeps an active session out of the other workspace', async (session, loginPath, wrongPath, required, active) => {
    renderApp(loginPath);
    submitLogin(session);
    await screen.findByRole('heading', { name: active === 'Doctor' ? 'Doctor Dashboard' : 'Welcome to the Front Desk' });
    const requestsBefore = adapter.mock.calls.length;

    await act(() => router.navigate(wrongPath));

    expect(await screen.findByRole('heading', { name: `${required} access denied` })).toBeTruthy();
    expect(screen.getByRole('link', { name: `Return to ${active}` })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(adapter).toHaveBeenCalledTimes(requestsBefore);
  });
});

describe('Protected Doctor session', () => {
  it('restricts the bearer token to allowlisted requests for the Doctor role', async () => {
    renderProtectedRequest();
    submitLogin();
    const read = await screen.findByRole('button', { name: 'Read doctor queue' });
    fireEvent.click(screen.getByRole('button', { name: 'Try the Front Desk endpoint' }));
    fireEvent.click(screen.getByRole('button', { name: 'Try the Front Desk session helper' }));
    expect(adapter).toHaveBeenCalledTimes(1);
    fireEvent.click(read);
    const [request] = adapter.mock.calls[1];
    expect(request.url).toBe('/doctor/queue');
    expect(request.headers.get('Authorization')).toBe(`Bearer ${doctorSession.accessToken}`);
  });

  it('does not dispatch protected requests when the Doctor session has expired', async () => {
    const issuedAt = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(issuedAt);
    renderProtectedRequest();
    submitLogin();
    const read = await screen.findByRole('button', { name: 'Read doctor queue' });
    clock.mockReturnValue(issuedAt + 900_000);

    fireEvent.click(read);

    expect((await screen.findByRole('alert')).textContent).toMatch(/session has expired/);
    expect(router.state.location.pathname).toBe('/doctor/login');
    expect(adapter).toHaveBeenCalledTimes(1);
  });

  it.each([
    [401, 'UNAUTHORIZED', /session has expired/],
    [403, 'FORBIDDEN', /Doctor access denied/],
  ])('handles protected %i without leaving the protected route mounted', async (status, code, message) => {
    renderProtectedRequest();
    submitLogin();
    const read = await screen.findByRole('button', { name: 'Read doctor queue' });
    adapter.mockRejectedValueOnce(Object.assign(new Error('Synthetic HTTP error'), {
      response: { status, data: { code } },
    }));

    fireEvent.click(read);

    expect((await screen.findByRole('alert')).textContent).toMatch(message);
    expect(router.state.location.pathname).toBe('/doctor/login');
    expect(screen.queryByRole('button', { name: 'Read doctor queue' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
  });

  it('cancels pending Doctor requests and clears the session on sign-out', async () => {
    renderProtectedRequest();
    submitLogin();
    const read = await screen.findByRole('button', { name: 'Read doctor queue' });
    let finish;
    adapter.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    fireEvent.click(read);
    const [request] = adapter.mock.calls[1];
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    await screen.findByRole('heading', { name: 'Doctor sign-in' });
    expect(request.signal.aborted).toBe(true);
    await act(() => { finish({ status: 200, data: {} }); });
    expect(adapter).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText('Staff login').value).toBe('');
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
  });

  it('guards earlier Doctor Dashboard entries on browser Back and Forward after sign-out', async () => {
    window.history.replaceState(null, '', '/doctor/login');
    renderRouter(createBrowserRouter(routes));
    submitLogin();
    await screen.findByRole('heading', { name: 'Doctor Dashboard' });
    await act(() => router.navigate('/doctor'));
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await screen.findByRole('heading', { name: 'Doctor sign-in' });

    expect(await popHistory('back')).toBe('/doctor');
    await waitFor(() => expect(router.state.location.pathname).toBe('/doctor/login'));
    expect(screen.queryByRole('heading', { name: 'Doctor Dashboard' })).toBeNull();
    expect(await popHistory('forward')).toBe('/doctor/login');
    expect(screen.getByRole('heading', { name: 'Doctor sign-in' })).toBeTruthy();
    expect(screen.queryByText(credentials.login)).toBeNull();
  });
});
