// @vitest-environment jsdom

import { act, cleanup, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePublicQueue } from '../src/features/display/usePublicQueue.js';
import { api } from '../src/services/api.js';
import * as publicQueueApi from '../src/services/publicQueueApi.js';

const midnight = Date.parse('2026-12-02T18:30:00Z');
const doctor = { doctorId: 12, doctorLabel: 'Dr. Rao', currentNumber: 4, upcomingNumbers: [5] };
const board = { doctors: [{ ...doctor, doctorId: '12' }] };
const emptyBoard = { doctors: [] };
const originalAdapter = api.defaults.adapter;
const resetState = { status: 'loading', snapshot: null, updatedAt: null, updatedTime: null };
let requests;
let visibility;

function changeVisibility(state) {
  visibility.mockReturnValue(state);
  act(() => { document.dispatchEvent(new Event('visibilitychange')); });
}

function advance(ms) {
  return act(() => vi.advanceTimersByTimeAsync(ms));
}

function respond(request, doctors = [doctor]) {
  return act(() => { request.resolve({ status: 200, data: JSON.stringify({ doctors }) }); });
}

function fail(request, error) {
  return act(() => { request.reject(error); });
}

function httpError(status, code) {
  return Object.assign(new Error('Synthetic HTTP error'), {
    response: { status, data: JSON.stringify({ code }) },
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(new Date('2026-12-02T04:30:00Z'));
  visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  requests = [];
  api.defaults.adapter = ({ signal }) => new Promise((resolve, reject) => {
    requests.push({ signal, resolve, reject });
  });
});

afterEach(() => {
  cleanup();
  api.defaults.adapter = originalAdapter;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('public queue polling lifecycle', () => {
  it('fetches on mount and polls 2.5 seconds after completion without overlapping a slow request', async () => {
    const { result } = renderHook(usePublicQueue);
    expect(requests).toHaveLength(1);
    expect(result.current).toEqual(resetState);

    await advance(7_000);
    expect(requests).toHaveLength(1);
    await respond(requests[0]);
    expect(result.current).toEqual({
      status: 'ready', snapshot: board, updatedAt: Date.now(), updatedTime: '10:00:07',
    });
    await advance(2_499);
    expect(requests).toHaveLength(1);
    await advance(1);
    expect(requests).toHaveLength(2);
    expect(result.current.snapshot).toEqual(board);
    await respond(requests[1], []);
    expect(result.current.snapshot).toEqual(emptyBoard);
    expect(result.current.updatedAt).toBe(Date.now());
  });

  it('aborts when hidden, refreshes on visibility, and discards a late successful completion', async () => {
    let resolveOld;
    const getQueue = vi.spyOn(publicQueueApi, 'getPublicQueue').mockImplementationOnce(
      () => new Promise((resolve) => { resolveOld = resolve; }),
    );
    const { result } = renderHook(usePublicQueue);
    expect(getQueue).toHaveBeenCalledTimes(1);
    const [[oldSignal]] = getQueue.mock.calls;

    changeVisibility('hidden');
    expect(oldSignal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    await advance(60_000);
    expect(getQueue).toHaveBeenCalledTimes(1);
    expect(result.current).toEqual(resetState);

    changeVisibility('visible');
    expect(requests).toHaveLength(1);
    await respond(requests[0], []);
    const accepted = result.current;
    await act(() => { resolveOld(board); });
    expect(result.current).toEqual(accepted);
    await advance(2_500);
    expect(requests).toHaveLength(2);
  });

  it('stays idle on a hidden mount and cancels a scheduled retry on hide', async () => {
    visibility.mockReturnValue('hidden');
    const { result } = renderHook(usePublicQueue);
    await advance(60_000);
    expect(requests).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);

    changeVisibility('visible');
    expect(requests).toHaveLength(1);
    await fail(requests[0], new Error('Network Error'));
    expect(result.current.status).toBe('unavailable');
    changeVisibility('hidden');
    expect(vi.getTimerCount()).toBe(0);
    await advance(60_000);
    expect(requests).toHaveLength(1);
    changeVisibility('visible');
    expect(requests).toHaveLength(2);
  });

  it('keeps one live request and polling loop after Strict Mode effect replay', async () => {
    const { result } = renderHook(usePublicQueue, { wrapper: StrictMode });
    expect(requests).toHaveLength(2);
    expect(requests[0].signal.aborted).toBe(true);
    expect(requests[1].signal.aborted).toBe(false);
    await respond(requests[0]);
    expect(result.current).toEqual(resetState);
    await respond(requests[1], []);
    await advance(2_500);
    expect(requests).toHaveLength(3);
    await advance(10_000);
    expect(requests).toHaveLength(3);
  });

  it.each(['pending read', 'scheduled poll'])('cleans up listeners and timers on unmount with a %s', async (state) => {
    const add = vi.spyOn(document, 'addEventListener');
    const remove = vi.spyOn(document, 'removeEventListener');
    const { unmount } = renderHook(usePublicQueue);
    if (state === 'scheduled poll') await respond(requests[0]);
    const [, listener] = add.mock.calls.find(([event]) => event === 'visibilitychange');
    unmount();

    expect(remove).toHaveBeenCalledWith('visibilitychange', listener);
    if (state === 'pending read') expect(requests[0].signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    changeVisibility('hidden');
    changeVisibility('visible');
    await advance(60_000);
    expect(requests).toHaveLength(1);
  });
});

describe('public queue failures', () => {
  it('clears the entire board and receipt time on a policy conflict and retries in 10 seconds', async () => {
    const { result } = renderHook(usePublicQueue);
    await respond(requests[0]);
    await advance(2_500);
    await fail(requests[1], httpError(409, 'QUEUE_POLICY_PENDING'));
    expect(result.current).toEqual({ ...resetState, status: 'paused' });
    await advance(9_999);
    expect(requests).toHaveLength(2);
    await advance(1);
    expect(requests).toHaveLength(3);
    await respond(requests[2], []);
    expect(result.current).toMatchObject({ status: 'ready', snapshot: emptyBoard, updatedAt: Date.now() });
  });

  it('hides the board on 503, network and timeout errors, caps retry at 15 seconds, and resets after success', async () => {
    const { result } = renderHook(usePublicQueue);
    await respond(requests[0]);
    const { updatedAt, updatedTime } = result.current;
    await advance(2_500);

    const failures = [
      [httpError(503, 'DISPLAY_UNAVAILABLE'), 5_000],
      [new Error('Network Error'), 10_000],
      [Object.assign(new Error('Timed out'), { code: 'ECONNABORTED' }), 15_000],
      [httpError(503, 'DISPLAY_UNAVAILABLE'), 15_000],
    ];
    for (const [index, [error, delay]] of failures.entries()) {
      await fail(requests[index + 1], error);
      expect(result.current).toEqual({ status: 'unavailable', snapshot: null, updatedAt, updatedTime });
      await advance(delay - 1);
      expect(requests).toHaveLength(index + 2);
      await advance(1);
      expect(requests).toHaveLength(index + 3);
    }
    await respond(requests[5], []);
    expect(result.current).toMatchObject({ status: 'ready', snapshot: emptyBoard, updatedAt: Date.now() });
    await advance(2_500);
    await fail(requests[6], httpError(503, 'DISPLAY_UNAVAILABLE'));
    await advance(4_999);
    expect(requests).toHaveLength(7);
    await advance(1);
    expect(requests).toHaveLength(8);
  });

  it.each([
    ['malformed board', (request) => request.resolve({ status: 200, data: '{"doctors":[null]}' })],
    ['unexpected HTTP error', (request) => request.reject(httpError(502, 'BAD_GATEWAY'))],
    ['unrecognized conflict', (request) => request.reject(httpError(409, 'OTHER_CONFLICT'))],
  ])('uses generic unavailable state for a %s', async (_description, settle) => {
    const { result } = renderHook(usePublicQueue);
    await respond(requests[0]);
    const { updatedAt, updatedTime } = result.current;
    await advance(2_500);
    await act(() => { settle(requests[1]); });
    expect(result.current).toEqual({ status: 'unavailable', snapshot: null, updatedAt, updatedTime });
    await advance(5_000);
    expect(requests).toHaveLength(3);
  });
});

describe('public queue clinic date rollover', () => {
  it('clears the board at 18:30 UTC, cancels an old-date read, and immediately starts a new one', async () => {
    vi.setSystemTime(midnight - 3_000);
    const { result } = renderHook(usePublicQueue);
    await respond(requests[0]);
    expect(result.current.updatedTime).toBe('23:59:57');
    await advance(2_999);
    expect(requests).toHaveLength(2);
    expect(result.current.snapshot).toEqual(board);

    await advance(1);
    expect(requests[1].signal.aborted).toBe(true);
    expect(requests).toHaveLength(3);
    expect(result.current).toEqual(resetState);
    await respond(requests[1]);
    expect(result.current).toEqual(resetState);
    await respond(requests[2], []);
    expect(result.current).toEqual({
      status: 'ready', snapshot: emptyBoard, updatedAt: midnight, updatedTime: '00:00:00',
    });
  });

  it('rejects a previous-date result when the clock crosses midnight before the timer fires', async () => {
    vi.setSystemTime(midnight - 1_000);
    const { result } = renderHook(usePublicQueue);
    vi.setSystemTime(midnight);
    await respond(requests[0]);
    expect(result.current).toEqual(resetState);
    expect(requests).toHaveLength(2);
    await respond(requests[1], []);
    expect(result.current.snapshot).toEqual(emptyBoard);
  });

  it('clears the old board on return from a hidden tab across midnight', async () => {
    vi.setSystemTime(midnight - 1_000);
    const { result } = renderHook(usePublicQueue);
    await respond(requests[0]);
    changeVisibility('hidden');
    expect(vi.getTimerCount()).toBe(0);
    await advance(2_000);
    expect(requests).toHaveLength(1);

    changeVisibility('visible');
    expect(requests).toHaveLength(2);
    expect(result.current).toEqual(resetState);
  });
});
