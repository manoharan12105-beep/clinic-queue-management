// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createBrowserRouter, createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../src/features/auth/AuthProvider.jsx';
import { useAuth } from '../src/features/auth/useAuth.js';
import { AppLayout } from '../src/layouts/AppLayout.jsx';
import { LoginPage } from '../src/pages/LoginPage.jsx';
import { RequireFrontDesk } from '../src/routes/RequireFrontDesk.jsx';
import { routes } from '../src/routes/router.jsx';
import { api } from '../src/services/api.js';

const loginResponse = {
  accessToken: 'synthetic-front-desk-token',
  tokenType: 'Bearer',
  expiresIn: 900,
  role: 'FRONT_DESK',
};
const credentials = { login: 'synthetic-reception', password: 'synthetic-password' };
const originalAdapter = api.defaults.adapter;
let adapter;
let router;

function resolveRequest(data) {
  adapter.mockResolvedValueOnce({ status: 200, data });
}

function rejectRequest(status, code) {
  adapter.mockRejectedValueOnce(Object.assign(new Error('Test HTTP error'), {
    response: { status, data: { code, message: 'Test HTTP error' } },
  }));
}

function renderRouter(testRouter) {
  router = testRouter;
  render(
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>,
  );
}

function renderApp(path = '/login') {
  renderRouter(createMemoryRouter(routes, { initialEntries: [path] }));
}

function ProtectedAction() {
  const { requestFrontDesk } = useAuth();
  return (
    <button type="button" onClick={() => requestFrontDesk('GET', '/front-desk/doctors').catch(() => {})}>
      Load doctors
    </button>
  );
}

function renderProtectedRequest() {
  renderRouter(createMemoryRouter([{
    element: <AppLayout />,
    children: [
      { path: '/login', element: <LoginPage /> },
      {
        element: <RequireFrontDesk />,
        children: [{ path: '/front-desk', element: <ProtectedAction /> }],
      },
    ],
  }], { initialEntries: ['/login'] }));
}

function submitLogin() {
  fireEvent.change(screen.getByLabelText('Staff login'), { target: { value: credentials.login } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: credentials.password } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
}

async function signIn() {
  resolveRequest(loginResponse);
  submitLogin();
  return screen.findByRole('button', { name: 'Sign out' });
}

beforeEach(() => {
  adapter = vi.fn(async () => ({ status: 200, data: [] }));
  api.defaults.adapter = (request) => request.url === '/front-desk/visits/today'
    ? Promise.resolve({ status: 200, data: { clinicDate: '2026-12-02', visits: [] } })
    : adapter(request);
});

afterEach(() => {
  cleanup();
  router?.dispose();
  router = undefined;
  api.defaults.adapter = originalAdapter;
  vi.restoreAllMocks();
});

describe('Front Desk sign-in', () => {
  it('sends the exact login request without a bearer token and opens the dashboard', async () => {
    renderApp('/');
    await screen.findByRole('heading', { name: 'Front Desk sign-in' });
    await signIn();

    const [request] = adapter.mock.calls[0];
    expect(request.method).toBe('post');
    expect(request.url).toBe('/auth/login');
    expect(JSON.parse(request.data)).toEqual(credentials);
    expect(request.headers.has('Authorization')).toBe(false);
    expect(await screen.findByRole('heading', { name: 'Welcome to the Front Desk' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/front-desk');
    expect(screen.getByText('Front Desk')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Patient registration' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Today’s registrations' })).toBeTruthy();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('shows an invalid-credentials error and clears the password', async () => {
    renderApp();
    rejectRequest(401, 'INVALID_CREDENTIALS');
    submitLogin();

    expect((await screen.findByRole('alert')).textContent).toBe('Invalid login or password.');
    expect(screen.getByLabelText('Password').value).toBe('');
    expect(screen.getByLabelText('Staff login').value).toBe(credentials.login);
    expect(router.state.location.pathname).toBe('/login');
  });

  it('rejects a Doctor login and permits a new Front Desk login', async () => {
    renderApp();
    resolveRequest({ ...loginResponse, role: 'DOCTOR' });
    submitLogin();

    expect((await screen.findByRole('alert')).textContent).toMatch(/Front Desk access denied/);
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
    await act(() => router.navigate('/front-desk'));
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    await signIn();
    expect(router.state.location.pathname).toBe('/front-desk');
  });

  it('redirects unauthenticated deep links without calling the API', async () => {
    renderApp('/front-desk');
    await screen.findByRole('heading', { name: 'Front Desk sign-in' });

    expect(router.state.location.pathname).toBe('/login');
    expect(screen.queryByRole('heading', { name: 'Welcome to the Front Desk' })).toBeNull();
    expect(adapter).not.toHaveBeenCalled();
  });

  it('identifies and focuses the first invalid field before sending a request', () => {
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    const login = screen.getByLabelText('Staff login');
    expect(login.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(login);
    expect(screen.getByText('Enter your password.')).toBeTruthy();
    expect(adapter).not.toHaveBeenCalled();
  });

  it('shows loading during sign-in and recovers from a network failure', async () => {
    renderApp();
    let reject;
    adapter.mockImplementationOnce(() => new Promise((_, rejectRequest) => { reject = rejectRequest; }));
    submitLogin();

    const button = screen.getByRole('button', { name: 'Sign in' });
    expect(button.disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toBe('Signing in…');
    fireEvent.submit(button.form);
    expect(adapter).toHaveBeenCalledTimes(1);
    reject(new Error('Network Error'));

    expect((await screen.findByRole('alert')).textContent).toMatch(/Check your connection/);
    expect(button.disabled).toBe(false);
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('Protected requests and sign-out', () => {
  it('blocks a request when the local session has expired', async () => {
    renderProtectedRequest();
    const clock = vi.spyOn(Date, 'now');
    const startedAt = Date.now();
    clock.mockReturnValue(startedAt);
    await signIn();

    const loadDoctors = await screen.findByRole('button', { name: 'Load doctors' });
    clock.mockReturnValue(startedAt + 900_000);
    fireEvent.click(loadDoctors);

    expect((await screen.findByRole('alert')).textContent).toMatch(/session has expired/);
    expect(adapter).toHaveBeenCalledTimes(1);
  });

  it.each([
    [401, 'UNAUTHORIZED', /session has expired/],
    [403, 'FORBIDDEN', /Front Desk access denied/],
  ])('includes the bearer token and handles protected %i distinctly', async (status, code, message) => {
    renderProtectedRequest();
    await signIn();
    rejectRequest(status, code);
    fireEvent.click(await screen.findByRole('button', { name: 'Load doctors' }));

    expect((await screen.findByRole('alert')).textContent).toMatch(message);
    const [request] = adapter.mock.calls[1];
    expect(request.url).toBe('/front-desk/doctors');
    expect(request.headers.get('Authorization')).toBe(`Bearer ${loginResponse.accessToken}`);
    expect(screen.queryByRole('button', { name: 'Load doctors' })).toBeNull();
  });

  it('clears the session and cancels pending protected requests without sending logout', async () => {
    renderProtectedRequest();
    const signOut = await signIn();
    let finishRequest;
    adapter.mockImplementationOnce(() => new Promise((resolve) => { finishRequest = resolve; }));
    fireEvent.click(await screen.findByRole('button', { name: 'Load doctors' }));
    const [request] = adapter.mock.calls[1];
    fireEvent.click(signOut);

    await screen.findByRole('heading', { name: 'Front Desk sign-in' });
    expect(request.signal.aborted).toBe(true);
    await act(() => { finishRequest({ status: 200, data: [] }); });
    expect(adapter).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    await act(() => router.navigate('/front-desk'));
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
  });

  it('guards an earlier Front Desk history entry when using browser Back after sign-out', async () => {
    window.history.replaceState(null, '', '/login');
    renderRouter(createBrowserRouter(routes));
    const signOut = await signIn();
    await screen.findByRole('heading', { name: 'Welcome to the Front Desk' });
    await act(() => router.navigate('/front-desk'));
    fireEvent.click(signOut);
    await screen.findByRole('heading', { name: 'Front Desk sign-in' });

    let backPath;
    await act(async () => {
      await new Promise((resolve) => {
        window.addEventListener('popstate', () => {
          backPath = window.location.pathname;
          resolve();
        }, { once: true, capture: true });
        window.history.back();
      });
    });

    expect(backPath).toBe('/front-desk');
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    expect(screen.queryByRole('heading', { name: 'Welcome to the Front Desk' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
  });
});
