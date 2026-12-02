// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../src/features/auth/AuthProvider.jsx';
import { AuthContext } from '../src/features/auth/useAuth.js';
import { PatientRegistrationForm } from '../src/features/frontDesk/PatientRegistrationForm.jsx';
import { routes } from '../src/routes/router.jsx';
import { api } from '../src/services/api.js';

const doctor = { doctorId: 17, displayLabel: 'Dr. Synthetic' };
const draft = { patientName: 'Synthetic patient', age: 25, mobile: '+000123', doctorId: 17 };
const confirmation = {
  visitId: 51,
  doctor,
  queueNumber: 237,
  clinicDate: '2026-12-02',
  state: 'WAITING',
  registeredAt: '2026-12-01T18:30:05.000001Z',
};
const session = { accessToken: 'synthetic-token', tokenType: 'Bearer', expiresIn: 900, role: 'FRONT_DESK' };
const originalAdapter = api.defaults.adapter;
let adapter;
let router;

function respond(status, data) {
  adapter.mockResolvedValueOnce({ status, data });
}

function reject(status, code) {
  adapter.mockRejectedValueOnce(Object.assign(new Error('Synthetic API failure'), {
    response: { status, data: { code } },
  }));
}

async function openDashboard() {
  router = createMemoryRouter(routes, { initialEntries: ['/login'] });
  render(<AuthProvider><RouterProvider router={router} /></AuthProvider>);
  fireEvent.change(screen.getByLabelText('Staff login'), { target: { value: 'synthetic-reception' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'synthetic-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  await screen.findByRole('heading', { name: 'Patient registration' });
}

async function openWithDoctor() {
  respond(200, [doctor]);
  await openDashboard();
  await screen.findByRole('option', { name: doctor.displayLabel });
}

function submitButton() {
  return screen.getByRole('button', { name: 'Register patient' });
}

function enterDraft(values = draft) {
  fireEvent.change(screen.getByLabelText('Patient name'), { target: { value: values.patientName } });
  fireEvent.change(screen.getByLabelText('Age'), { target: { value: String(values.age) } });
  fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: values.mobile } });
  fireEvent.change(screen.getByLabelText('Doctor'), { target: { value: String(values.doctorId) } });
}

function expectDraft(values = draft) {
  expect(screen.getByLabelText('Patient name').value).toBe(values.patientName);
  expect(screen.getByLabelText('Age').value).toBe(String(values.age));
  expect(screen.getByLabelText('Mobile number').value).toBe(values.mobile);
  expect(screen.getByLabelText('Doctor').value).toBe(String(values.doctorId));
}

function registrationRequests() {
  return adapter.mock.calls.map(([request]) => request).filter(({ method, url }) =>
    method === 'post' && url === '/front-desk/visits');
}

beforeEach(() => {
  adapter = vi.fn().mockResolvedValueOnce({ status: 200, data: session });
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

describe('Doctor directory', () => {
  it('announces loading and enables selection only after the response', async () => {
    let finish;
    adapter.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    await openDashboard();

    expect(screen.getByText('Loading doctors…')).toBeTruthy();
    expect(screen.getByLabelText('Doctor').disabled).toBe(true);
    expect(submitButton().disabled).toBe(true);
    await waitFor(() => expect(adapter).toHaveBeenCalledTimes(2));
    const [request] = adapter.mock.calls[1];
    expect(request.method).toBe('get');
    expect(request.url).toBe('/front-desk/doctors');
    expect(request.headers.get('Authorization')).toBe('Bearer synthetic-token');

    await act(() => { finish({ status: 200, data: [doctor] }); });
    expect(screen.getByRole('option', { name: doctor.displayLabel })).toBeTruthy();
    expect(screen.getByLabelText('Doctor').disabled).toBe(false);
  });

  it('explains an empty directory and prevents submission', async () => {
    respond(200, []);
    await openDashboard();

    expect(await screen.findByText('No doctors are available for registration.')).toBeTruthy();
    expect(screen.getByLabelText('Doctor').disabled).toBe(true);
    expect(submitButton().disabled).toBe(true);
  });

  it('retries a failed directory request and keeps entered data', async () => {
    reject(503, 'DATABASE_UNAVAILABLE');
    await openDashboard();
    expect(await screen.findByText('Could not load the doctor directory.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Patient name'), { target: { value: draft.patientName } });

    respond(200, [doctor]);
    fireEvent.click(screen.getByRole('button', { name: 'Retry loading doctors' }));

    expect(await screen.findByRole('option', { name: doctor.displayLabel })).toBeTruthy();
    expect(screen.getByLabelText('Patient name').value).toBe(draft.patientName);
    expect(adapter.mock.calls.filter(([request]) => request.url === '/front-desk/doctors')).toHaveLength(2);
  });
});

describe('Patient registration', () => {
  it('validates all four required fields and associates errors with their inputs', async () => {
    await openWithDoctor();
    fireEvent.change(screen.getByLabelText('Patient name'), { target: { value: '\u2003' } });
    fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '  ' } });
    expect(submitButton().disabled).toBe(true);
    fireEvent.submit(submitButton().form);

    for (const label of ['Patient name', 'Age', 'Mobile number', 'Doctor']) {
      const field = screen.getByLabelText(label);
      expect(field.getAttribute('aria-invalid')).toBe('true');
      expect(document.getElementById(field.getAttribute('aria-describedby')).textContent).toBeTruthy();
    }
    expect(registrationRequests()).toHaveLength(0);
  });

  it('rejects fractional and out-of-range ages and accepts the integer boundaries', async () => {
    await openWithDoctor();
    enterDraft();
    const input = screen.getByLabelText('Age');
    for (const value of ['-1', '25.5', '2147483648']) {
      fireEvent.change(input, { target: { value } });
      fireEvent.blur(input);
      expect(screen.getByText('Enter a whole number from 0 to 2,147,483,647.')).toBeTruthy();
      expect(submitButton().disabled).toBe(true);
    }
    for (const value of ['0', '2147483647']) {
      fireEvent.change(input, { target: { value } });
      expect(submitButton().disabled).toBe(false);
    }
  });

  it('submits the exact payload and shows the server queue number, doctor, status and clinic time', async () => {
    await openWithDoctor();
    enterDraft();
    respond(201, { ...confirmation, doctor: { ...doctor, displayLabel: 'Dr. Confirmed by server' } });
    fireEvent.click(submitButton());

    const panel = await screen.findByRole('region', { name: 'Patient registered' });
    expect(within(panel).getByText('237')).toBeTruthy();
    expect(within(panel).getByText('Dr. Confirmed by server')).toBeTruthy();
    expect(within(panel).getByText('Waiting')).toBeTruthy();
    expect(within(panel).getByText('2 Dec 2026').dateTime).toBe(confirmation.clinicDate);
    expect(within(panel).getByText('00:00:05').dateTime).toBe(confirmation.registeredAt);
    const [request] = registrationRequests();
    expect(JSON.parse(request.data)).toEqual(draft);
    expect(request.headers.get('Authorization')).toBe('Bearer synthetic-token');
    expectDraft({ patientName: '', age: '', mobile: '', doctorId: '' });
    expect(document.activeElement).toBe(screen.getByLabelText('Patient name'));
  });

  it('prevents duplicate clicks and Enter submissions while confirmation is pending', async () => {
    await openWithDoctor();
    enterDraft();
    let finish;
    adapter.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const button = submitButton();
    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
      fireEvent.submit(button.form);
    });

    expect(screen.getByText('Registering patient…')).toBeTruthy();
    expect(button.disabled).toBe(true);
    expect(registrationRequests()).toHaveLength(1);
    expectDraft();
    await act(() => { finish({ status: 201, data: confirmation }); });
    expect(await screen.findByRole('region', { name: 'Patient registered' })).toBeTruthy();
  });

  it('reloads the directory if the doctor disappears and preserves patient details', async () => {
    await openWithDoctor();
    enterDraft();
    reject(404, 'DOCTOR_NOT_FOUND');
    respond(200, [{ doctorId: 18, displayLabel: 'Dr. Replacement' }]);
    fireEvent.click(submitButton());

    expect(await screen.findByText(/selected doctor is no longer available/)).toBeTruthy();
    expect(await screen.findByRole('option', { name: 'Dr. Replacement' })).toBeTruthy();
    expectDraft({ ...draft, doctorId: '' });
    expect(submitButton().disabled).toBe(true);
    expect(registrationRequests()).toHaveLength(1);
  });

  it.each([
    [400, 'INVALID_REQUEST', /could not accept these details/],
    [503, 'DATABASE_UNAVAILABLE', /clinic database is unavailable/],
  ])('retains the draft after a confirmed %i error', async (status, code, message) => {
    await openWithDoctor();
    enterDraft({ ...draft, mobile: '000123' });
    reject(status, code);
    fireEvent.click(submitButton());

    expect(await screen.findByText(message)).toBeTruthy();
    expectDraft({ ...draft, mobile: '000123' });
    expect(JSON.parse(registrationRequests()[0].data).mobile).toBe('000123');
    expect(submitButton().disabled).toBe(false);
    expect(screen.queryByRole('region', { name: 'Patient registered' })).toBeNull();
  });

  it.each(['ERR_NETWORK', 'ECONNABORTED'])('holds the draft after %s without replaying the POST', async (code) => {
    await openWithDoctor();
    enterDraft();
    adapter.mockRejectedValueOnce(Object.assign(new Error('Response was lost'), { code }));
    fireEvent.click(submitButton());

    expect(await screen.findByText(/registration may have been saved/)).toBeTruthy();
    expectDraft();
    expect(submitButton().disabled).toBe(true);
    expect(screen.queryByRole('region', { name: 'Patient registered' })).toBeNull();
    fireEvent.submit(submitButton().form);
    fireEvent.click(screen.getByRole('button', { name: 'I’ve checked the outcome' }));
    expect(registrationRequests()).toHaveLength(1);
    expect(submitButton().disabled).toBe(false);
  });

  it('uses the Step 3 refresh hooks without dispatching another registration', async () => {
    const onRegistered = vi.fn();
    const onRefreshToday = vi.fn();
    const requestFrontDesk = vi.fn()
      .mockResolvedValueOnce({ status: 200, data: [doctor] })
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce({ status: 201, data: confirmation });
    render(
      <AuthContext.Provider value={{ requestFrontDesk }}>
        <PatientRegistrationForm onRegistered={onRegistered} onRefreshToday={onRefreshToday} />
      </AuthContext.Provider>,
    );
    await screen.findByRole('option', { name: doctor.displayLabel });
    enterDraft();
    fireEvent.click(submitButton());

    fireEvent.click(await screen.findByRole('button', { name: 'Refresh today’s registrations' }));
    expect(onRefreshToday).toHaveBeenCalledOnce();
    expect(requestFrontDesk).toHaveBeenCalledTimes(2);
    expect(onRegistered).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'I’ve checked the outcome' }));
    fireEvent.click(submitButton());
    await screen.findByRole('region', { name: 'Patient registered' });
    expect(onRegistered).toHaveBeenCalledExactlyOnceWith(confirmation);
  });

  it.each([
    [401, 'UNAUTHORIZED', /session has expired/],
    [403, 'FORBIDDEN', /Front Desk access denied/],
  ])('follows the existing sign-in flow after a protected %i', async (status, code, message) => {
    await openWithDoctor();
    enterDraft();
    reject(status, code);
    fireEvent.click(submitButton());

    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.queryByLabelText('Patient name')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Patient registered' })).toBeNull();
    expect(registrationRequests()).toHaveLength(1);
  });

  it('cancels the pending registration when the local session expires', async () => {
    const startedAt = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(startedAt);
    await openWithDoctor();
    enterDraft();
    let finish;
    adapter.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    fireEvent.click(submitButton());
    const [request] = registrationRequests();

    clock.mockReturnValue(startedAt + 900_000);
    fireEvent(window, new Event('pageshow'));
    expect(await screen.findByText(/session has expired/)).toBeTruthy();
    expect(request.signal.aborted).toBe(true);

    await act(() => { finish({ status: 201, data: confirmation }); });
    expect(screen.queryByRole('region', { name: 'Patient registered' })).toBeNull();
    expect(registrationRequests()).toHaveLength(1);
  });
});
