// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../src/features/auth/AuthProvider.jsx';
import { AuthContext } from '../src/features/auth/useAuth.js';
import { DoctorDashboardPage } from '../src/pages/DoctorDashboardPage.jsx';
import { routes } from '../src/routes/router.jsx';
import { api } from '../src/services/api.js';
import { completeVisit, getDoctorQueue } from '../src/services/doctorQueueApi.js';

const clinicDate = '2026-12-02';
const current = {
  visitId: '9223372036854775807', queueNumber: 3, clinicDate, state: 'CALLED', patientName: 'Synthetic current',
  age: 39, registeredAt: '2026-12-01T18:30:05.123456Z', calledAt: '2026-12-01T18:35:10Z', doneAt: null,
};
const waiting = {
  ...current, visitId: '9007199254740993', queueNumber: 8, state: 'WAITING', patientName: 'Synthetic waiting', calledAt: null,
};
const notCalled = { clinicDate, current: null, waiting: [waiting] };
const called = { ...waiting, state: 'CALLED', calledAt: current.calledAt };
const done = {
  visitId: current.visitId, queueNumber: current.queueNumber, state: 'DONE',
  registeredAt: current.registeredAt, calledAt: current.calledAt, doneAt: '2026-12-01T18:41:12Z',
};
const originalAdapter = api.defaults.adapter;
let router;

function rawQueue(queue = { clinicDate, current, waiting: [waiting] }) {
  return JSON.stringify(queue).replace(/"visitId":"([0-9]+)"/g, '"visitId":$1');
}

function respond(data = rawQueue()) {
  return { status: 200, data };
}

function httpError(status, code) {
  return Object.assign(new Error('Synthetic failure'), { response: { status, data: JSON.stringify({ code }) } });
}

function dashboard(requestDoctor) {
  return (
    <AuthContext.Provider value={{ login: 'synthetic-doctor', requestDoctor }}>
      <DoctorDashboardPage />
    </AuthContext.Provider>
  );
}

function controlledReads(reads) {
  return vi.fn((method, path, { signal, data }) => new Promise((resolve, reject) => {
    reads.push({ method, path, signal, data, resolve, reject });
  }));
}

function complete(read, body) {
  return act(() => { read.resolve(respond(body)); });
}

function fail(read, error) {
  return act(() => { read.reject(error); });
}

function setClock(instant = '2026-12-02T04:30:00Z') {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(new Date(instant));
}

function advance(ms) {
  return act(() => vi.advanceTimersByTimeAsync(ms));
}

function refresh() {
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
}

function click(name) {
  fireEvent.click(screen.getByRole('button', { name }));
}

afterEach(() => {
  cleanup();
  router?.dispose();
  router = undefined;
  api.defaults.adapter = originalAdapter;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Doctor queue contract', () => {
  it('keeps numeric Java longs exact as decimal strings and excludes fields outside the Doctor DTO', async () => {
    const patientName = 'Synthetic name with literal "visitId":9223372036854775807';
    const data = rawQueue({ clinicDate, current: { ...current, patientName, mobile: '00000001' }, waiting: [waiting] });
    const request = vi.fn().mockResolvedValue(respond(data.replace('"visitId":9223372036854775807', '"visit\\u0049d":9223372036854775807')));
    const signal = new AbortController().signal;

    const result = await getDoctorQueue(request, signal);

    expect(request).toHaveBeenCalledExactlyOnceWith('GET', '/doctor/queue', { signal });
    expect(result.current).toEqual({ ...current, patientName });
    expect(result.waiting[0].visitId).toBe('9007199254740993');
  });

  it.each(['0', '-1', '1.2', '1e3', '9223372036854775808', '"01"', '"1x"', '"1\\n"', 'null'])
    ('rejects malformed or out-of-range visitId %s', async (token) => {
      const request = vi.fn().mockResolvedValue(respond(rawQueue().replace(current.visitId, token)));
      await expect(getDoctorQueue(request)).rejects.toMatchObject({ code: 'INVALID_DOCTOR_QUEUE' });
    });

  it('rejects an already parsed numeric ID rather than accepting a rounded value', async () => {
    const data = { clinicDate, current: { ...current, visitId: 42 }, waiting: [] };
    await expect(getDoctorQueue(vi.fn().mockResolvedValue(respond(data))))
      .rejects.toMatchObject({ code: 'INVALID_DOCTOR_QUEUE' });
  });
});

describe('Doctor queue display', () => {
  it('renders the current patient, preserves server order, and displays clinic-local times without mobile numbers', async () => {
    const last = { ...waiting, visitId: '5', queueNumber: 1, patientName: 'Synthetic next in server order' };
    const reads = [];
    render(dashboard(controlledReads(reads)));
    expect(screen.getByRole('status').textContent).toMatch(/Loading the doctor queue/);
    await complete(reads[0], rawQueue({ clinicDate, current, waiting: [{ ...waiting, mobile: '00000001' }, last] }));

    expect(screen.getByText('synthetic-doctor')).toBeTruthy();
    expect(screen.getByText('2 Dec 2026').dateTime).toBe(clinicDate);
    expect(screen.getByText('Last successful update')).toBeTruthy();
    const patient = within(screen.getByRole('region', { name: 'Current patient' }));
    for (const field of ['3', 'Synthetic current', '39', 'Called']) expect(patient.getByText(field)).toBeTruthy();
    expect(patient.getByText('00:05:10').dateTime).toBe(current.calledAt);
    const list = within(screen.getByRole('region', { name: 'Waiting patients' }));
    expect(list.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent))
      .toEqual([waiting.patientName, last.patientName]);
    expect(list.getAllByText('00:00:05')[0].dateTime).toBe(waiting.registeredAt);
    expect(screen.queryByText('00000001')).toBeNull();
    expect(screen.getByRole('button', { name: 'Mark Done' }).disabled).toBe(false);
    expect(screen.queryByRole('button', { name: 'Call Next' })).toBeNull();
  });

  it('shows distinct empty current and waiting states and no fabricated queue number', async () => {
    const reads = [];
    render(dashboard(controlledReads(reads)));
    await complete(reads[0], rawQueue({ clinicDate, current: null, waiting: [] }));

    expect(screen.getByText('No patient is currently called.')).toBeTruthy();
    expect(screen.getByText('No patients are waiting.')).toBeTruthy();
    expect(screen.queryByText('Queue number')).toBeNull();
  });

  it('renders null lifecycle timestamps without showing a fabricated time', async () => {
    const reads = [];
    render(dashboard(controlledReads(reads)));
    await complete(reads[0], rawQueue({ clinicDate, current: { ...current, calledAt: null }, waiting: [] }));

    expect(screen.getByText('Not yet')).toBeTruthy();
    expect(screen.getByText('No patients are waiting.')).toBeTruthy();
  });
});

describe('Doctor queue actions', () => {
  it('calls the next patient using the bodyless POST and keeps the GET authoritative', async () => {
    const requests = [];
    render(dashboard(controlledReads(requests)));
    await complete(requests[0], rawQueue(notCalled));
    click('Call Next');
    expect(requests[1]).toMatchObject({ method: 'POST', path: '/doctor/queue/call-next', data: undefined });
    await complete(requests[1], rawQueue({ ...called, patientName: 'Name confirmed by Spring' }));

    const notice = within(screen.getByRole('status'));
    expect(notice.getByText('Patient called')).toBeTruthy();
    expect(notice.getByText(/Name confirmed by Spring/)).toBeTruthy();
    expect(notice.getByText('00:05:10').dateTime).toBe(called.calledAt);
    expect(requests[2]).toMatchObject({ method: 'GET', path: '/doctor/queue' });
    expect(screen.getByText('No patient is currently called.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Call Next' })).toBeNull();
    await complete(requests[2], rawQueue({ clinicDate, current: called, waiting: [] }));
    expect(within(screen.getByRole('region', { name: 'Current patient' })).getByText(waiting.patientName)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mark Done' }).disabled).toBe(false);
  });

  it('uses the exact current decimal ID, acknowledges completion time, and retains the acknowledgement across reads', async () => {
    const requests = [];
    render(dashboard(controlledReads(requests)));
    await complete(requests[0]);
    click('Mark Done');
    expect(requests[1]).toMatchObject({ method: 'POST', path: '/doctor/queue/current/9223372036854775807/done', data: undefined });
    await complete(requests[1], rawQueue(done));
    expect(requests[2]).toMatchObject({ method: 'GET', path: '/doctor/queue' });
    expect(screen.getByRole('button', { name: 'Mark Done' }).disabled).toBe(true);
    await complete(requests[2], rawQueue(notCalled));
    const confirmation = within(screen.getByRole('status'));
    expect(confirmation.getByText('Visit marked done')).toBeTruthy();
    expect(confirmation.getByText('3')).toBeTruthy();
    expect(confirmation.getByText('00:11:12').dateTime).toBe(done.doneAt);
    expect(screen.getByRole('button', { name: 'Call Next' })).toBeTruthy();
    click('Refresh');
    await complete(requests[3], rawQueue(notCalled));
    expect(screen.getByText('Visit marked done')).toBeTruthy();
    click('Dismiss');
    expect(screen.queryByText('Visit marked done')).toBeNull();
  });

  it.each([
    ['Call Next', rawQueue(notCalled), 'Calling the next patient'],
    ['Mark Done', rawQueue(), 'Marking the current patient done'],
  ])('guards rapid %s clicks, disables other controls, and pauses polling', async (label, data, pendingText) => {
    setClock();
    const requests = [];
    render(dashboard(controlledReads(requests)));
    await complete(requests[0], data);
    const action = screen.getByRole('button', { name: label });
    act(() => {
      fireEvent.click(action);
      fireEvent.click(action);
    });
    expect(screen.getByRole('status').textContent).toContain(pendingText);
    expect(screen.getByRole('button', { name: 'Refresh' }).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Call Next' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mark Done' })?.disabled ?? true).toBe(true);
    fireEvent(document, new Event('visibilitychange'));
    await advance(15_000);
    expect(requests.map(({ method }) => method)).toEqual(['GET', 'POST']);
  });

  it.each(['PATIENT_ALREADY_CALLED', 'QUEUE_EMPTY', 'INVALID_VISIT_STATE'])
    ('refreshes and recomputes controls after %s', async (code) => {
      const requests = [];
      render(dashboard(controlledReads(requests)));
      await complete(requests[0], rawQueue(notCalled));
      click('Call Next');
      await fail(requests[1], httpError(409, code));
      expect(screen.getByRole('alert').textContent).toMatch(/queue changed/);
      expect(screen.queryByRole('button', { name: 'Call Next' })).toBeNull();
      await complete(requests[2], rawQueue({ clinicDate, current: called, waiting: [] }));
      expect(screen.getByRole('button', { name: 'Mark Done' }).disabled).toBe(false);
      expect(requests.map(({ method }) => method)).toEqual(['GET', 'POST', 'GET']);
    });

  it('clears the snapshot after a mutation policy block and leaves Refresh enabled', async () => {
    const requests = [];
    render(dashboard(controlledReads(requests)));
    await complete(requests[0]);
    click('Mark Done');
    await fail(requests[1], httpError(409, 'QUEUE_POLICY_PENDING'));
    expect(screen.getByRole('alert').textContent).toMatch(/Queue paused/);
    expect(screen.queryByText(current.patientName)).toBeNull();
    expect(screen.queryByText(waiting.patientName)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mark Done' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Refresh' }).disabled).toBe(false);
  });

  it.each([
    [404, 'VISIT_NOT_FOUND', /visit is no longer available/],
    [404, 'DOCTOR_NOT_FOUND', /no available queue/],
    [400, 'INVALID_REQUEST', /rejected the queue action/],
    [503, 'DATABASE_UNAVAILABLE', /database is unavailable/],
  ])('explains %s %s and refreshes before another action', async (status, code, message) => {
    const requests = [];
    render(dashboard(controlledReads(requests)));
    await complete(requests[0]);
    click('Mark Done');
    await fail(requests[1], httpError(status, code));
    expect(screen.getByRole('alert').textContent).toMatch(message);
    expect(screen.getByRole('button', { name: 'Mark Done' }).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'I’ve reviewed the queue' })).toBeNull();
    await complete(requests[2], rawQueue(notCalled));
    expect(requests.map(({ method }) => method)).toEqual(['GET', 'POST', 'GET']);
  });

  it.each(['timeout', 'connection loss', 'malformed acknowledgement'])
    ('reconciles a %s without retrying or unlocking on an unchanged GET', async (failure) => {
      const requests = [];
      render(dashboard(controlledReads(requests)));
      await complete(requests[0], rawQueue(notCalled));
      click('Call Next');
      if (failure === 'malformed acknowledgement') await complete(requests[1], '{}');
      else await fail(requests[1], Object.assign(new Error(failure), {
        code: failure === 'timeout' ? 'ECONNABORTED' : 'ERR_NETWORK',
      }));

      expect(screen.getByRole('alert').textContent).toMatch(/may already have been completed/);
      expect(screen.getByRole('button', { name: 'I’ve reviewed the queue' }).disabled).toBe(true);
      await fail(requests[2], new Error('still offline'));
      expect(screen.getByRole('button', { name: 'I’ve reviewed the queue' }).disabled).toBe(true);
      refresh();
      await complete(requests[3], rawQueue(notCalled));
      expect(screen.queryByRole('button', { name: 'Call Next' })).toBeNull();
      expect(screen.getByRole('alert').textContent).toMatch(/may already have been completed/);
      click('I’ve reviewed the queue');
      expect(screen.getByRole('button', { name: 'Call Next' })).toBeTruthy();
      expect(requests.filter(({ method }) => method === 'POST')).toHaveLength(1);
    });

  it('preserves a confirmed completion through a failed read and prevents actions on the stale snapshot', async () => {
    const requests = [];
    render(dashboard(controlledReads(requests)));
    await complete(requests[0]);
    click('Mark Done');
    await complete(requests[1], rawQueue(done));
    await fail(requests[2], new Error('offline'));
    expect(screen.getByText('Visit marked done')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(/Showing stale data/);
    expect(screen.getByRole('button', { name: 'Mark Done' }).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Call Next' })).toBeNull();
  });

  it('never sends Done for a malformed identifier or renders Mark Done from a malformed snapshot', async () => {
    const requests = [];
    const request = controlledReads(requests);
    await expect(completeVisit(request, '9223372036854775808')).rejects.toThrow(/identifier/);
    expect(request).not.toHaveBeenCalled();
    render(dashboard(request));
    await complete(requests[0], rawQueue().replace(current.visitId, '9223372036854775808'));
    expect(screen.getByRole('alert').textContent).toMatch(/unexpected queue response/);
    expect(screen.queryByRole('button', { name: 'Mark Done' })).toBeNull();
    expect(requests.map(({ method }) => method)).toEqual(['GET']);
  });

  it('does not let a late canceled GET overwrite the queue refreshed after a mutation', async () => {
    const older = [];
    const currentRequests = [];
    const view = render(dashboard(controlledReads(older)));
    view.rerender(dashboard(controlledReads(currentRequests)));
    expect(older[0].signal.aborted).toBe(true);
    await complete(currentRequests[0], rawQueue(notCalled));
    click('Call Next');
    await complete(currentRequests[1], rawQueue(called));
    await complete(currentRequests[2], rawQueue({ clinicDate, current: called, waiting: [] }));
    await complete(older[0]);
    expect(screen.getByText('Patient called')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Current patient' })).getByText(called.patientName)).toBeTruthy();
    expect(screen.queryByText(current.patientName)).toBeNull();
  });

  it('blocks an action from the old render as soon as a refresh starts', async () => {
    const requests = [];
    render(dashboard(controlledReads(requests)));
    await complete(requests[0], rawQueue(notCalled));
    const call = screen.getByRole('button', { name: 'Call Next' });

    act(() => {
      refresh();
      fireEvent.click(call);
    });

    expect(requests.map(({ method }) => method)).toEqual(['GET', 'GET']);
    await complete(requests[1], rawQueue({ clinicDate, current: called, waiting: [] }));
    expect(screen.queryByRole('button', { name: 'Call Next' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Mark Done' }).disabled).toBe(false);
  });
});

describe('Doctor queue refresh', () => {
  it('polls five seconds after settlement and coalesces triggers during an active read', async () => {
    setClock();
    const reads = [];
    render(dashboard(controlledReads(reads)));
    await complete(reads[0]);
    await advance(4999);
    expect(reads).toHaveLength(1);
    await advance(1);
    expect(reads).toHaveLength(2);
    fireEvent(document, new Event('visibilitychange'));
    fireEvent.click(screen.getByRole('button', { name: 'Refreshing…' }));
    await advance(10_000);
    expect(reads).toHaveLength(2);
    await complete(reads[1]);
    refresh();
    expect(reads).toHaveLength(3);
  });

  it('pauses polls while hidden and refreshes immediately when visible again', async () => {
    setClock();
    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    const reads = [];
    render(dashboard(controlledReads(reads)));
    await complete(reads[0]);
    visibility.mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    await advance(15_000);
    expect(reads).toHaveLength(1);
    visibility.mockReturnValue('visible');
    fireEvent(document, new Event('visibilitychange'));
    expect(reads).toHaveLength(2);
  });

  it('reads at clinic midnight ahead of polling and rejects a previous-day result', async () => {
    setClock('2026-12-02T18:29:59Z');
    const reads = [];
    render(dashboard(controlledReads(reads)));
    await complete(reads[0]);
    await advance(1000);
    expect(reads).toHaveLength(2);
    expect(screen.queryByText(current.patientName)).toBeNull();
    await complete(reads[1]);
    expect(screen.getByRole('alert').textContent).toMatch(/previous date/);
    refresh();
    await complete(reads[2], rawQueue({ clinicDate: '2026-12-03', current: null, waiting: [] }));
    expect(screen.getByText('3 Dec 2026')).toBeTruthy();
  });

  it('drops a response that began before rollover and queues the new-day read without overlap', async () => {
    setClock('2026-12-02T18:29:59Z');
    const reads = [];
    render(dashboard(controlledReads(reads)));
    await advance(1000);
    expect(reads).toHaveLength(1);
    await complete(reads[0]);
    expect(reads).toHaveLength(2);
    expect(screen.queryByText(current.patientName)).toBeNull();
    await complete(reads[1], rawQueue({ clinicDate: '2026-12-03', current: null, waiting: [] }));
    expect(screen.getByText('3 Dec 2026')).toBeTruthy();
  });

  it('ignores an older response after its effect is canceled', async () => {
    const older = [];
    const newer = [];
    const view = render(dashboard(controlledReads(older)));
    view.rerender(dashboard(controlledReads(newer)));
    expect(older[0].signal.aborted).toBe(true);
    await complete(newer[0], rawQueue({ clinicDate, current: null, waiting: [] }));
    await complete(older[0]);
    expect(screen.getByText('No patients are waiting.')).toBeTruthy();
    expect(screen.queryByText(current.patientName)).toBeNull();
  });

  it.each([
    [httpError(503, 'DATABASE_UNAVAILABLE'), /database is unavailable/],
    [new Error('Synthetic network failure'), /Could not connect/],
    [Object.assign(new Error('Synthetic timeout'), { code: 'ECONNABORTED' }), /took too long/],
  ])('keeps the same-day snapshot and last update on failed refresh', async (error, message) => {
    setClock();
    const reads = [];
    render(dashboard(controlledReads(reads)));
    await complete(reads[0]);
    await advance(2000);
    refresh();
    await fail(reads[1], error);

    expect(screen.getByRole('alert').textContent).toMatch(/Showing stale data/);
    expect(screen.getByRole('alert').textContent).toMatch(message);
    expect(screen.getByText('10:00:00').dateTime).toBe('2026-12-02T04:30:00.000Z');
    expect(screen.getByText(current.patientName)).toBeTruthy();
  });

  it('clears all queue data on a policy block and recovers only after a valid read', async () => {
    const reads = [];
    render(dashboard(controlledReads(reads)));
    await complete(reads[0]);
    refresh();
    await fail(reads[1], httpError(409, 'QUEUE_POLICY_PENDING'));
    expect(screen.getByRole('alert').textContent).toMatch(/earlier clinic date/);
    expect(screen.queryByRole('region', { name: 'Current patient' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Waiting patients' })).toBeNull();
    expect(screen.queryByText('Last successful update')).toBeNull();
    refresh();
    await complete(reads[2], '{"clinicDate":"2026-12-02","waiting":[]}');
    expect(screen.getByText('Queue paused')).toBeTruthy();
    expect(screen.getByText(/unexpected queue response/)).toBeTruthy();
    refresh();
    await complete(reads[3]);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText(current.patientName)).toBeTruthy();
  });
});

describe('Doctor queue authenticated transport', () => {
  it.each([
    [401, 'UNAUTHORIZED', /session has expired/],
    [403, 'FORBIDDEN', /Doctor access denied/],
  ])('clears protected data on mutation HTTP %i and sends the bodyless, exact-ID request', async (status, code, message) => {
    const requests = [];
    api.defaults.adapter = async (request) => {
      requests.push(request);
      if (request.url === '/auth/login') {
        return { status: 200, data: { accessToken: 'synthetic-token', tokenType: 'Bearer', expiresIn: 900, role: 'DOCTOR' } };
      }
      if (request.method === 'post') throw httpError(status, code);
      return respond();
    };
    router = createMemoryRouter(routes, { initialEntries: ['/doctor/login'] });
    render(<AuthProvider><RouterProvider router={router} /></AuthProvider>);
    fireEvent.change(screen.getByLabelText('Staff login'), { target: { value: 'synthetic-doctor' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'synthetic-password' } });
    click('Sign in');
    await screen.findByRole('button', { name: 'Mark Done' });
    click('Mark Done');

    expect((await screen.findByRole('alert')).textContent).toMatch(message);
    const post = requests[2];
    expect(post.url).toBe('/doctor/queue/current/9223372036854775807/done');
    expect(post.method).toBe('post');
    expect(post.data).toBeUndefined();
    expect(post.params).toBeUndefined();
    expect(post.responseType).toBe('text');
    expect(post.headers.get('Authorization')).toBe('Bearer synthetic-token');
    expect(requests).toHaveLength(3);
    expect(router.state.location.pathname).toBe('/doctor/login');
    expect(screen.queryByText(current.patientName)).toBeNull();
  });

  it.each([
    [401, 'UNAUTHORIZED', /session has expired/],
    [403, 'FORBIDDEN', /Doctor access denied/],
  ])('routes away and clears the queue on HTTP %i', async (status, code, message) => {
    let rejectRead = false;
    const requests = [];
    api.defaults.adapter = async (request) => {
      requests.push(request);
      if (request.url === '/auth/login') {
        return { status: 200, data: { accessToken: 'synthetic-token', tokenType: 'Bearer', expiresIn: 900, role: 'DOCTOR' } };
      }
      if (rejectRead) throw httpError(status, code);
      return respond();
    };
    router = createMemoryRouter(routes, { initialEntries: ['/doctor/login'] });
    render(<AuthProvider><RouterProvider router={router} /></AuthProvider>);
    fireEvent.change(screen.getByLabelText('Staff login'), { target: { value: 'synthetic-doctor' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'synthetic-password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByText(current.patientName);
    const read = requests[1];
    expect(read.url).toBe('/doctor/queue');
    expect(read.method).toBe('get');
    expect(read.responseType).toBe('text');
    expect(read.params).toBeUndefined();
    expect(read.data).toBeUndefined();
    expect(read.headers.get('Authorization')).toBe('Bearer synthetic-token');

    rejectRead = true;
    refresh();
    expect((await screen.findByRole('alert')).textContent).toMatch(message);
    expect(router.state.location.pathname).toBe('/doctor/login');
    expect(screen.queryByText(current.patientName)).toBeNull();
  });
});
