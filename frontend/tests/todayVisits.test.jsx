// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../src/features/auth/AuthProvider.jsx';
import { AuthContext } from '../src/features/auth/useAuth.js';
import { FrontDeskPage } from '../src/pages/FrontDeskPage.jsx';
import { routes } from '../src/routes/router.jsx';
import { api } from '../src/services/api.js';
import { getTodayVisits } from '../src/services/frontDeskApi.js';

const clinicDate = '2026-12-02';
const doctor = { doctorId: 11, displayLabel: 'Dr. Synthetic' };
const visit = {
  visitId: 100,
  doctor,
  queueNumber: 9,
  clinicDate,
  state: 'WAITING',
  patientName: 'Synthetic first patient',
  age: 25,
  mobile: '+000123',
  registeredAt: '2026-12-01T18:30:05.000001Z',
  calledAt: null,
  doneAt: null,
};
const second = {
  ...visit,
  visitId: 101,
  queueNumber: 1,
  patientName: 'Synthetic second patient',
  state: 'CALLED',
  registeredAt: '2026-12-01T18:31:00Z',
  calledAt: '2026-12-01T19:00:00Z',
};
const third = {
  ...second,
  visitId: 102,
  queueNumber: 3,
  patientName: 'Synthetic third patient',
  state: 'DONE',
  doneAt: '2026-12-02T18:30:10Z',
};
const originalAdapter = api.defaults.adapter;
let reads;
let writes;
let requestFrontDesk;
let router;

function deferred(signal) {
  let resolve;
  let reject;
  const promise = new Promise((resolveRequest, rejectRequest) => {
    resolve = resolveRequest;
    reject = rejectRequest;
  });
  return { promise, resolve, reject, signal };
}

function buildRequestMock(dailyReads) {
  return vi.fn((method, path, { signal, data }) => {
    if (method === 'GET' && path === '/front-desk/doctors') {
      return Promise.resolve({ status: 200, data: [doctor] });
    }
    const request = deferred(signal);
    if (method === 'GET' && path === '/front-desk/visits/today') {
      dailyReads.push(request);
    } else if (method === 'POST' && path === '/front-desk/visits') {
      writes.push({ ...request, data });
    } else {
      throw new Error(`Unexpected synthetic ${method} ${path}`);
    }
    return request.promise;
  });
}

function dashboard(request = requestFrontDesk) {
  return <AuthContext.Provider value={{ requestFrontDesk: request }}><FrontDeskPage /></AuthContext.Provider>;
}

function section() {
  return within(screen.getByRole('region', { name: 'Today’s registrations' }));
}

function table() {
  return within(section().getByRole('table', { name: 'Registered patient visits' }));
}

function complete(read, visits = [visit], date = clinicDate) {
  return act(() => { read.resolve({ status: 200, data: { clinicDate: date, visits } }); });
}

function fail(read, error) {
  return act(() => { read.reject(error); });
}

function httpError(status, code) {
  return Object.assign(new Error('Synthetic API failure'), { response: { status, data: { code } } });
}

function setClock(instant) {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(new Date(instant));
}

function advance(milliseconds) {
  return act(() => vi.advanceTimersByTimeAsync(milliseconds));
}

beforeEach(() => {
  reads = [];
  writes = [];
  requestFrontDesk = buildRequestMock(reads);
});

afterEach(() => {
  cleanup();
  router?.dispose();
  router = undefined;
  api.defaults.adapter = originalAdapter;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Daily visits display', () => {
  it('preserves a Java long visit ID in the daily list', async () => {
    const ordinaryResponse = JSON.stringify({ clinicDate, visits: [visit] });
    const data = ordinaryResponse.replace('"visitId":100', '"visitId":9223372036854775807');
    const request = vi.fn().mockResolvedValue({ status: 200, data });
    const result = await getTodayVisits(request);
    expect(result.visits[0].visitId).toBe('9223372036854775807');
  });

  it('loads the server date and preserves registration order and all table fields', async () => {
    render(dashboard());
    expect(section().getByRole('status').textContent).toMatch(/Loading today’s registrations/);
    expect(reads).toHaveLength(1);
    await complete(reads[0], [visit, second, third]);

    expect(section().getByText('2 Dec 2026').dateTime).toBe(clinicDate);
    expect(table().getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      'Queue number', 'Patient name', 'Age', 'Mobile', 'Doctor', 'Visit status', 'Registered', 'Called', 'Done',
    ]);
    const [, firstRow, secondRow, thirdRow] = table().getAllByRole('row');
    expect(within(firstRow).getAllByRole('cell').map((cell) => cell.textContent)).toEqual([
      '9', visit.patientName, '25', '+000123', doctor.displayLabel, 'Waiting', '00:00:05', 'Not yet', 'Not yet',
    ]);
    expect(within(secondRow).getByText('1')).toBeTruthy();
    expect(within(secondRow).getByText('00:30:00').dateTime).toBe(second.calledAt);
    expect(within(thirdRow).getByText('3 Dec 2026')).toBeTruthy();
    expect(within(thirdRow).getByText('00:00:10').dateTime).toBe(third.doneAt);
  });

  it('displays an empty day and zero totals', async () => {
    render(dashboard());
    await complete(reads[0], []);
    expect(section().getByText('No registrations yet today.')).toBeTruthy();
    expect(section().queryByRole('table')).toBeNull();
    expect(within(section().getByLabelText('Registration totals')).getAllByText('0')).toHaveLength(4);
  });

  it('renders labeled mobile cards and derives counts from displayed visits', async () => {
    render(dashboard());
    await complete(reads[0], [visit, second, third, { ...visit, visitId: 103 }]);
    const cards = within(section().getByRole('list', { name: 'Registered patient visit cards' }));
    const [firstCard, secondCard, thirdCard] = cards.getAllByRole('listitem');

    expect(within(firstCard).getAllByRole('term').map((term) => term.textContent)).toEqual([
      'Queue number', 'Patient name', 'Age', 'Mobile', 'Doctor', 'Visit status', 'Registered', 'Called', 'Done',
    ]);
    expect(within(firstCard).getByText('+000123')).toBeTruthy();
    expect(within(firstCard).getByText('Waiting').className).toContain('visit-status-waiting');
    expect(within(secondCard).getAllByText('Called').some((element) =>
      element.classList.contains('visit-status-called'))).toBe(true);
    expect(within(thirdCard).getAllByText('Done').some((element) =>
      element.classList.contains('visit-status-done'))).toBe(true);

    const summary = within(section().getByLabelText('Registration totals'));
    expect(summary.getAllByRole('term').map((term) => [term.textContent, term.nextElementSibling.textContent]))
      .toEqual([['Total registrations', '4'], ['Waiting', '2'], ['Called', '1'], ['Done', '1']]);
  });
});

describe('Daily visits refresh', () => {
  it('refreshes manually while keeping the current list visible', async () => {
    render(dashboard());
    await complete(reads[0]);
    fireEvent.click(section().getByRole('button', { name: 'Refresh' }));

    expect(section().getByRole('button', { name: 'Refreshing…' }).disabled).toBe(true);
    expect(table().getByText(visit.patientName)).toBeTruthy();
    await complete(reads[1], [second]);
    expect(table().getByText(second.patientName)).toBeTruthy();
    expect(table().queryByText(visit.patientName)).toBeNull();
  });

  it.each([
    ['database outage', httpError(503, 'DATABASE_UNAVAILABLE'), /database is unavailable/],
    ['timeout', Object.assign(new Error('timed out'), { code: 'ECONNABORTED' }), /took too long/],
    ['network error', new Error('offline'), /Could not connect/],
  ])('retains the last snapshot and refresh time after a %s', async (_, error, message) => {
    setClock('2026-12-02T04:30:00Z');
    render(dashboard());
    await complete(reads[0]);
    await advance(4_000);
    fireEvent.click(section().getByRole('button', { name: 'Refresh' }));
    await fail(reads[1], error);

    expect(section().getByRole('alert').textContent).toMatch(/Showing stale data/);
    expect(section().getByRole('alert').textContent).toMatch(message);
    expect(section().getByText('10:00:00').dateTime).toBe('2026-12-02T04:30:00.000Z');
    expect(table().getByText(visit.patientName)).toBeTruthy();
    fireEvent.click(section().getByRole('button', { name: 'Retry' }));
    await complete(reads[2], [second]);
    expect(section().queryByRole('alert')).toBeNull();
    expect(section().getByText('10:00:04')).toBeTruthy();
  });

  it('rejects an unexpected response without replacing the previous snapshot', async () => {
    render(dashboard());
    await complete(reads[0]);
    fireEvent.click(section().getByRole('button', { name: 'Refresh' }));
    await complete(reads[1], [{ ...visit, calledAt: undefined }]);

    expect(section().getByRole('alert').textContent).toMatch(/unexpected registrations response/);
    expect(table().getByText(visit.patientName)).toBeTruthy();
  });

  it('refreshes after 15 seconds and coalesces triggers while a request is in flight', async () => {
    setClock('2026-12-02T04:30:00Z');
    render(dashboard());
    await complete(reads[0]);
    await advance(14_999);
    expect(reads).toHaveLength(1);
    await advance(1);
    expect(reads).toHaveLength(2);

    fireEvent.click(section().getByRole('button', { name: 'Refreshing…' }));
    fireEvent(document, new Event('visibilitychange'));
    await advance(30_000);
    expect(reads).toHaveLength(2);
    await complete(reads[1]);
    await advance(15_000);
    expect(reads).toHaveLength(3);
  });

  it('pauses periodic reads while hidden and refreshes when visible again', async () => {
    setClock('2026-12-02T04:30:00Z');
    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    render(dashboard());
    await complete(reads[0]);
    visibility.mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    await advance(30_000);
    expect(reads).toHaveLength(1);
    visibility.mockReturnValue('visible');
    fireEvent(document, new Event('visibilitychange'));
    expect(reads).toHaveLength(2);
  });

  it('hides yesterday at clinic midnight, skips the in-flight result and rejects earlier dates', async () => {
    setClock('2026-12-02T18:29:50Z');
    render(dashboard());
    await complete(reads[0]);
    fireEvent.click(section().getByRole('button', { name: 'Refresh' }));
    await advance(10_000);
    expect(section().queryByRole('table')).toBeNull();
    expect(section().queryByText('2 Dec 2026')).toBeNull();
    expect(reads).toHaveLength(2);

    await complete(reads[1]);
    expect(reads).toHaveLength(3);
    expect(section().queryByRole('table')).toBeNull();
    await complete(reads[2]);
    expect(section().getByRole('alert').textContent).toMatch(/previous date/);
    fireEvent.click(section().getByRole('button', { name: 'Retry' }));
    await complete(reads[3], [], '2026-12-03');
    expect(section().getByText('3 Dec 2026').dateTime).toBe('2026-12-03');
    expect(section().getByText('No registrations yet today.')).toBeTruthy();
  });

  it('starts a clinic-midnight read independently of the next periodic refresh', async () => {
    setClock('2026-12-02T18:29:59Z');
    render(dashboard());
    await complete(reads[0]);
    await advance(999);
    expect(reads).toHaveLength(1);
    await advance(1);
    expect(reads).toHaveLength(2);
    expect(section().queryByRole('table')).toBeNull();
  });

  it('ignores an older response even when transport returns it after cancellation', async () => {
    const view = render(dashboard());
    const older = reads[0];
    const newerReads = [];
    view.rerender(dashboard(buildRequestMock(newerReads)));
    expect(older.signal.aborted).toBe(true);
    await complete(newerReads[0], [second]);
    await complete(older);
    expect(table().getByText(second.patientName)).toBeTruthy();
    expect(table().queryByText(visit.patientName)).toBeNull();
  });

  it('refreshes after registration, keeps confirmation through a list failure and sends one POST', async () => {
    render(dashboard());
    await complete(reads[0]);
    await screen.findByRole('option', { name: doctor.displayLabel });
    fireEvent.change(screen.getByLabelText('Patient name'), { target: { value: second.patientName } });
    fireEvent.change(screen.getByLabelText('Age'), { target: { value: '25' } });
    fireEvent.change(screen.getByLabelText('Mobile number'), { target: { value: '000123' } });
    fireEvent.change(screen.getByLabelText('Doctor'), { target: { value: String(doctor.doctorId) } });
    fireEvent.click(section().getByRole('button', { name: 'Refresh' }));
    fireEvent.click(screen.getByRole('button', { name: 'Register patient' }));

    await act(() => { writes[0].resolve({ status: 201, data: { ...visit, queueNumber: 10 } }); });
    expect(screen.getByRole('region', { name: 'Patient registered' })).toBeTruthy();
    expect(reads).toHaveLength(2);
    await complete(reads[1], [second]);
    expect(reads).toHaveLength(3);
    expect(table().getByText(visit.patientName)).toBeTruthy();
    await fail(reads[2], new Error('offline'));
    expect(section().getByRole('alert').textContent).toMatch(/Showing stale data/);
    expect(screen.getByRole('region', { name: 'Patient registered' })).toBeTruthy();
    expect(writes).toHaveLength(1);
  });

  it.each([
    [401, 'UNAUTHORIZED', /session has expired/],
    [403, 'FORBIDDEN', /Front Desk access denied/],
  ])('leaves the protected interface after a %i from the daily visits endpoint', async (status, code, message) => {
    let authorized = true;
    api.defaults.adapter = async (request) => {
      if (request.url === '/auth/login') {
        return { status: 200, data: { accessToken: 'synthetic-token', tokenType: 'Bearer', role: 'FRONT_DESK', expiresIn: 900 } };
      }
      if (request.url === '/front-desk/doctors') return { status: 200, data: [doctor] };
      expect(request.url).toBe('/front-desk/visits/today');
      expect(request.method).toBe('get');
      expect(request.headers.get('Authorization')).toBe('Bearer synthetic-token');
      if (!authorized) throw httpError(status, code);
      return { status: 200, data: { clinicDate, visits: [visit] } };
    };
    router = createMemoryRouter(routes, { initialEntries: ['/login'] });
    render(<AuthProvider><RouterProvider router={router} /></AuthProvider>);
    fireEvent.change(screen.getByLabelText('Staff login'), { target: { value: 'synthetic-front-desk' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'synthetic-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('table', { name: 'Registered patient visits' });
    authorized = false;
    fireEvent.click(section().getByRole('button', { name: 'Refresh' }));

    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.queryByText(visit.patientName)).toBeNull();
    expect(router.state.location.pathname).toBe('/login');
  });
});
