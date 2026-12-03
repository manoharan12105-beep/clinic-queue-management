// @vitest-environment jsdom

import { act, cleanup, render, screen, within } from '@testing-library/react';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PublicDisplayPage } from '../src/pages/PublicDisplayPage.jsx';
import { routes } from '../src/routes/router.jsx';
import { api } from '../src/services/api.js';
import { getPublicQueue } from '../src/services/publicQueueApi.js';

const originalAdapter = api.defaults.adapter;
const originalUrl = window.location.href;
let router;

afterEach(() => {
  cleanup();
  router?.dispose();
  router = undefined;
  window.history.replaceState(null, '', originalUrl);
  api.defaults.adapter = originalAdapter;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function respondWith(data, status = 200) {
  const adapter = vi.fn().mockResolvedValue({ status, data });
  api.defaults.adapter = adapter;
  return adapter;
}

describe('Public display route', () => {
  it('loads directly at /display without an auth provider, staff shell, or redirect', async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const adapter = respondWith('{"doctors":[]}');
    window.history.replaceState(null, '', '/display');
    router = createBrowserRouter(routes);
    render(<RouterProvider router={router} />);

    const heading = await screen.findByRole('heading', { name: 'Waiting room display' });
    expect(screen.getByRole('main').contains(heading)).toBe(true);
    expect(document.querySelector('.site-header')).toBeNull();
    expect(window.location.pathname).toBe('/display');
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    expect(adapter).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ url: '/public/queue' }));
  });
});

describe('Public display board', () => {
  const firstDoctor = { doctorId: 12, doctorLabel: 'Dr. Rao', currentNumber: 104, upcomingNumbers: [105, 109, 112] };
  const secondDoctor = { doctorId: 19, doctorLabel: 'Dr. Mehta', currentNumber: 104, upcomingNumbers: [105] };
  const longLabel = 'Dr. Synthetic ClinicDisplayLongLabelRamakrishnanSrinivasan';
  const fourDoctorRoster = [
    firstDoctor,
    secondDoctor,
    { doctorId: 21, doctorLabel: longLabel, currentNumber: 2147483600, upcomingNumbers: [2147483601, 2147483610, 2147483647] },
    { doctorId: 25, doctorLabel: 'Dr. Iyer', currentNumber: null, upcomingNumbers: [] },
  ];
  const board = (doctors) => ({ status: 200, data: JSON.stringify({ doctors }) });

  function renderDisplay() {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    return render(<PublicDisplayPage />);
  }

  function advance(ms) {
    return act(() => vi.advanceTimersByTimeAsync(ms));
  }

  it('groups current and ordered upcoming numbers by doctor and excludes extra fields', async () => {
    respondWith(board([
      { ...firstDoctor, patientName: 'PRIVATE_FIELD_SHOULD_NOT_RENDER', mobile: 'PRIVATE_CONTACT_SHOULD_NOT_RENDER' },
      secondDoctor,
    ]).data);
    const { container } = renderDisplay();

    const rao = within(await screen.findByRole('article', { name: 'Dr. Rao' }));
    const mehta = within(screen.getByRole('article', { name: 'Dr. Mehta' }));
    for (const doctor of [rao, mehta]) {
      expect(doctor.getByRole('heading', { name: 'Now calling', level: 3 })).toBeTruthy();
      expect(doctor.getByText('104')).toBeTruthy();
      expect(doctor.getByRole('list', { name: 'Up next' }).tagName).toBe('OL');
    }
    expect(rao.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['105', '109', '112']);
    expect(mehta.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['105']);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('status').textContent).toBe('Live');
    expect(within(screen.getByRole('status')).queryByText(/Last updated/)).toBeNull();
    expect(container.innerHTML).not.toMatch(/PRIVATE_FIELD_SHOULD_NOT_RENDER|PRIVATE_CONTACT_SHOULD_NOT_RENDER/);
  });

  it('keeps long labels and multi-digit values intact and shows independent empty states', async () => {
    const longLabel = 'Dr. ' + 'SrinivasaRamakrishnan'.repeat(4);
    respondWith(board([
      { ...firstDoctor, doctorLabel: longLabel, currentNumber: null, upcomingNumbers: [2147483647] },
      { ...secondDoctor, upcomingNumbers: [] },
    ]).data);
    renderDisplay();
    const firstCard = within(await screen.findByRole('article', { name: longLabel }));
    expect(firstCard.getByText('No patient being called')).toBeTruthy();
    expect(firstCard.getByRole('listitem').textContent).toBe('2147483647');
    expect(firstCard.queryByText('No patients waiting')).toBeNull();
    const secondCard = within(screen.getByRole('article', { name: 'Dr. Mehta' }));
    expect(secondCard.getByText('104')).toBeTruthy();
    expect(secondCard.getByText('No patients waiting')).toBeTruthy();
    expect(secondCard.queryByRole('list')).toBeNull();
  });

  it('keeps the four-doctor roster in reading order with complete labels and numbers', async () => {
    respondWith(board(fourDoctorRoster).data);
    renderDisplay();

    const cards = await screen.findAllByRole('article');
    expect(cards.map((card) => within(card).getByRole('heading', { level: 2 }).textContent))
      .toEqual(fourDoctorRoster.map(({ doctorLabel }) => doctorLabel));
    const longCard = within(screen.getByRole('article', { name: longLabel }));
    expect(longCard.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent))
      .toEqual(['Now calling', 'Up next']);
    expect(longCard.getByText('2147483600')).toBeTruthy();
    const upcoming = within(longCard.getByRole('list', { name: 'Up next' }));
    expect(upcoming.getAllByRole('listitem').map((item) => item.textContent))
      .toEqual(['2147483601', '2147483610', '2147483647']);
  });

  it('shows a loading status and then an empty board message on a valid empty response', async () => {
    let resolve;
    api.defaults.adapter = () => new Promise((complete) => { resolve = complete; });
    renderDisplay();
    expect(screen.getByRole('status').textContent).toBe('Connecting');
    expect(screen.getByRole('heading', { name: 'Loading the queue' })).toBeTruthy();
    expect(screen.queryByRole('article')).toBeNull();
    expect(screen.queryByText(/Last updated/)).toBeNull();

    await act(() => { resolve(board([])); });
    expect(screen.getByRole('heading', { name: 'No doctor queues to display' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('No queues');
    expect(screen.queryByRole('article')).toBeNull();
    expect(screen.getByText(/Last updated/)).toBeTruthy();
  });

  it.each([
    ['policy conflict', 409, 'QUEUE_POLICY_PENDING', 'Paused', 10_000],
    ['service outage', 503, 'DISPLAY_UNAVAILABLE', 'Unavailable', 5_000],
    ['network disconnect', undefined, undefined, 'Unavailable', 5_000],
  ])('hides old numbers after a %s and shows only fresh numbers after recovery',
    async (_description, status, code, label, retryDelay) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-02T04:30:00Z'));
      const error = new Error('Synthetic backend detail');
      if (status) error.response = { status, data: JSON.stringify({ code, message: error.message }) };
      api.defaults.adapter = vi.fn()
        .mockResolvedValueOnce(board(fourDoctorRoster))
        .mockRejectedValueOnce(error)
        .mockResolvedValueOnce(board([{ ...firstDoctor, currentNumber: 106 }]));
      renderDisplay();
      await advance(0);
      expect(screen.getAllByText('104')).toHaveLength(2);
      expect(screen.getAllByRole('article')).toHaveLength(4);
      expect(screen.getByText('10:00:00').dateTime).toBe('2026-12-02T04:30:00.000Z');

      await advance(2_500);
      expect(screen.getByRole('status').textContent).toBe(label);
      expect(screen.getByRole('heading', { name: `Queue display ${label.toLowerCase()}` })).toBeTruthy();
      expect(screen.queryByRole('article')).toBeNull();
      expect(screen.queryByText('104')).toBeNull();
      expect(screen.queryByText('Synthetic backend detail')).toBeNull();
      if (status === 409) {
        const notice = within(screen.getByRole('region', { name: 'Queue display paused' }));
        expect(notice.getByText(/An earlier clinic day has unfinished visits/).closest('[lang]').lang).toBe('en');
        expect(notice.getByRole('heading', { name: 'வரிசைக் காட்சி தற்காலிகமாக நிறுத்தப்பட்டுள்ளது' })
          .closest('[lang]').lang).toBe('ta');
        expect(notice.getByText(/முந்தைய நாள் முடிக்கப்படாத நோயாளர் வருகைகள் உள்ளன/)).toBeTruthy();
        expect(screen.queryByText('Dr. Rao')).toBeNull();
        expect(screen.queryByText(/Last updated/)).toBeNull();
      } else {
        expect(screen.getByText('Trying to reconnect automatically.')).toBeTruthy();
        expect(screen.getByText('10:00:00')).toBeTruthy();
      }

      await advance(retryDelay);
      expect(screen.getByRole('status').textContent).toBe('Live');
      expect(screen.queryByRole('region', { name: 'Queue display paused' })).toBeNull();
      expect(screen.getByText('106')).toBeTruthy();
      expect(screen.queryByText('104')).toBeNull();
    });

  it('keeps cards and unchanged number groups mounted and highlights only changed groups', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-02T04:30:00Z'));
    const initial = board([firstDoctor, secondDoctor]);
    const changed = board([{ ...firstDoctor, currentNumber: 106 }, secondDoctor]);
    api.defaults.adapter = vi.fn()
      .mockResolvedValueOnce(initial)
      .mockResolvedValueOnce(changed)
      .mockResolvedValueOnce(changed);
    renderDisplay();
    await advance(0);
    const first = screen.getByRole('article', { name: 'Dr. Rao' });
    const second = screen.getByRole('article', { name: 'Dr. Mehta' });
    const upcoming = within(first).getByRole('list');
    expect(first.querySelector('[data-queue-changed]')).toBeNull();
    await advance(2_500);
    expect(screen.getByRole('article', { name: 'Dr. Rao' })).toBe(first);
    expect(screen.getByRole('article', { name: 'Dr. Mehta' })).toBe(second);
    expect(within(first).getByRole('list')).toBe(upcoming);
    const highlight = first.querySelector('[data-queue-changed]');
    expect(highlight.textContent).toBe('106');
    expect(second.querySelector('[data-queue-changed]')).toBeNull();
    await advance(2_500);
    expect(first.querySelector('[data-queue-changed]')).toBe(highlight);
  });
});

describe('Public queue API adapter', () => {
  it('sends an anonymous GET to the public endpoint and forwards the abort signal', async () => {
    const adapter = respondWith('{"doctors":[]}');
    const { signal } = new AbortController();

    await expect(getPublicQueue(signal)).resolves.toEqual({ doctors: [] });

    expect(adapter).toHaveBeenCalledTimes(1);
    const [[request]] = adapter.mock.calls;
    expect(request.method).toBe('get');
    expect(request.url).toBe('/public/queue');
    expect(api.getUri(request)).toMatch(/\/api\/public\/queue$/);
    expect(request.signal).toBe(signal);
    expect(request.responseType).toBe('text');
    expect(Object.keys(request.headers.toJSON()).map((name) => name.toLowerCase()))
      .not.toContain('authorization');
  });

  it('parses the board and returns only public fields, preserving empty queues', async () => {
    respondWith(JSON.stringify({
      doctors: [
        { doctorId: 12, doctorLabel: 'Dr. Rao', currentNumber: 4, upcomingNumbers: [5, 6, 7],
          patientName: 'Synthetic patient', age: 40, mobile: '00000000' },
        { doctorId: 19, doctorLabel: 'Dr. Mehta', currentNumber: null, upcomingNumbers: [],
          visitId: 200, registeredAt: '2026-12-02T00:00:00Z' },
      ],
      privateField: 'Synthetic internal data',
    }));

    await expect(getPublicQueue()).resolves.toEqual({
      doctors: [
        { doctorId: '12', doctorLabel: 'Dr. Rao', currentNumber: 4, upcomingNumbers: [5, 6, 7] },
        { doctorId: '19', doctorLabel: 'Dr. Mehta', currentNumber: null, upcomingNumbers: [] },
      ],
    });
  });

  it('preserves adjacent Java long values and leaves label text intact', async () => {
    const label = 'Dr. Rao with literal "doctorId":9223372036854775807';
    const data = JSON.stringify({
      doctors: [
        { doctorId: '9007199254740992', doctorLabel: label, currentNumber: null, upcomingNumbers: [] },
        { doctorId: '9007199254740993', doctorLabel: 'Dr. Mehta', currentNumber: null, upcomingNumbers: [] },
        { doctorId: '9223372036854775807', doctorLabel: 'Dr. Bose', currentNumber: null, upcomingNumbers: [] },
      ],
    }).replace(/"doctorId":"([0-9]+)"/g, '"doctor\\u0049d":$1');
    respondWith(data);

    const { doctors } = await getPublicQueue();
    expect(doctors.map(({ doctorId }) => doctorId))
      .toEqual(['9007199254740992', '9007199254740993', '9223372036854775807']);
    expect(doctors[0].doctorLabel).toBe(label);
  });

  const validDoctor = '{"doctorId":12,"doctorLabel":"Dr. Rao","currentNumber":4,"upcomingNumbers":[5,6,7]}';

  it.each([
    ['broken JSON', '{"doctors":'],
    ['wrong envelope', '[]'],
    ['missing doctors', '{}'],
    ['invalid collection', '{"doctors":null}'],
    ['invalid row after a valid row', '{"doctors":[' + validDoctor + ',null]}'],
    ['missing current number', '{"doctors":[' + validDoctor.replace('"currentNumber":4,', '') + ']}'],
    ['blank label', '{"doctors":[' + validDoctor.replace('Dr. Rao', ' ') + ']}'],
    ['fractional current number', '{"doctors":[' + validDoctor.replace(':4,', ':4.5,') + ']}'],
    ['nonpositive waiting number', '{"doctors":[' + validDoctor.replace('[5,6,7]', '[0]') + ']}'],
    ['number outside Java integer range', '{"doctors":[' + validDoctor.replace('[5,6,7]', '[2147483648]') + ']}'],
    ['null waiting list', '{"doctors":[' + validDoctor.replace('[5,6,7]', 'null') + ']}'],
    ['too many waiting numbers', '{"doctors":[' + validDoctor.replace('[5,6,7]', '[5,6,7,8]') + ']}'],
    ['unsorted waiting numbers', '{"doctors":[' + validDoctor.replace('[5,6,7]', '[6,5,7]') + ']}'],
    ['quoted doctor ID', '{"doctors":[' + validDoctor.replace(':12,', ':"12",') + ']}'],
    ['doctor ID outside Java long range', '{"doctors":[' + validDoctor.replace(':12,', ':9223372036854775808,') + ']}'],
    ['exponent doctor ID', '{"doctors":[' + validDoctor.replace(':12,', ':1e2,') + ']}'],
    ['already parsed JSON', { doctors: [{ doctorId: 12 }] }],
  ])('rejects %s without returning a partial board', async (_description, body) => {
    respondWith(body);
    await expect(getPublicQueue()).rejects.toMatchObject({ code: 'INVALID_PUBLIC_QUEUE' });
  });

  it('rejects a successful HTTP response with an unexpected status', async () => {
    respondWith('{"doctors":[]}', 201);
    await expect(getPublicQueue()).rejects.toMatchObject({ code: 'INVALID_PUBLIC_QUEUE' });
  });

  it.each([
    [409, 'QUEUE_POLICY_PENDING'],
    [503, 'DISPLAY_UNAVAILABLE'],
  ])('preserves HTTP %i and its API error body', async (status, code) => {
    const data = JSON.stringify({ code, message: 'Synthetic queue error' });
    const error = Object.assign(new Error('Request failed'), { response: { status, data } });
    api.defaults.adapter = vi.fn().mockRejectedValue(error);

    await expect(getPublicQueue()).rejects.toBe(error);
    expect(JSON.parse(error.response.data).code).toBe(code);
  });
});
