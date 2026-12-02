import { useEffect, useState } from 'react';
import { clinicDateAt, formatClinicTime, nextClinicDateChange } from '../../config/clinicTime.js';
import { getPublicQueue } from '../../services/publicQueueApi.js';

const pollInterval = 2_500;
const pausedInterval = 10_000;
const retryStep = 5_000;
const maxRetryInterval = 15_000;
const initialState = { status: 'loading', snapshot: null, updatedAt: null };

function isPolicyPending(error) {
  if (error?.response?.status !== 409) return false;
  const body = error.response.data;
  try {
    return (typeof body === 'string' ? JSON.parse(body) : body)?.code === 'QUEUE_POLICY_PENDING';
  } catch {
    return false;
  }
}

export function usePublicQueue() {
  const [state, setState] = useState(initialState);

  useEffect(() => {
    let visible = false;
    let clinicDate = clinicDateAt(Date.now());
    let retryDelay = 0;
    let activeRequest;
    let pollTimer;
    let rolloverTimer;

    function stopPolling() {
      window.clearTimeout(pollTimer);
      window.clearTimeout(rolloverTimer);
      const request = activeRequest;
      activeRequest = undefined;
      request?.abort();
    }

    function observeClinicDate(now) {
      const date = clinicDateAt(now);
      if (date === clinicDate) return false;
      clinicDate = date;
      stopPolling();
      retryDelay = 0;
      setState(initialState);
      return true;
    }

    function canPoll() {
      return visible && document.visibilityState === 'visible';
    }

    function scheduleRollover(now) {
      window.clearTimeout(rolloverTimer);
      rolloverTimer = window.setTimeout(() => {
        if (!canPoll()) return;
        const currentTime = Date.now();
        const changed = observeClinicDate(currentTime);
        scheduleRollover(currentTime);
        if (changed) void poll();
      }, nextClinicDateChange(now) - now);
    }

    async function poll() {
      if (!canPoll() || activeRequest) return;
      const startedAt = Date.now();
      if (observeClinicDate(startedAt)) scheduleRollover(startedAt);

      const request = new AbortController();
      activeRequest = request;
      let snapshot;
      let error;
      try {
        snapshot = await getPublicQueue(request.signal);
      } catch (failure) {
        error = failure;
      }

      // Cancellation detaches the request even if its transport settles later.
      if (activeRequest !== request || !canPoll()) return;
      const receivedAt = Date.now();
      // A delayed midnight timer must not let a previous-date read through.
      if (observeClinicDate(receivedAt)) {
        scheduleRollover(receivedAt);
        void poll();
        return;
      }
      activeRequest = undefined;

      let delay = pollInterval;
      if (snapshot) {
        retryDelay = 0;
        setState({ status: 'ready', snapshot, updatedAt: receivedAt });
      } else if (isPolicyPending(error)) {
        retryDelay = 0;
        delay = pausedInterval;
        setState({ status: 'paused', snapshot: null, updatedAt: null });
      } else if (error?.code !== 'ERR_CANCELED') {
        retryDelay = Math.min(retryDelay + retryStep, maxRetryInterval);
        delay = retryDelay;
        setState((previous) => ({ status: 'unavailable', snapshot: null, updatedAt: previous.updatedAt }));
      }
      pollTimer = window.setTimeout(poll, delay);
    }

    function handleVisibility() {
      const isVisible = document.visibilityState === 'visible';
      if (visible === isVisible) return;
      visible = isVisible;
      if (!visible) {
        stopPolling();
        return;
      }
      const now = Date.now();
      observeClinicDate(now);
      scheduleRollover(now);
      void poll();
    }

    document.addEventListener('visibilitychange', handleVisibility);
    handleVisibility();
    return () => {
      visible = false;
      stopPolling();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  return {
    ...state,
    updatedTime: state.updatedAt === null ? null : formatClinicTime(state.updatedAt),
  };
}
