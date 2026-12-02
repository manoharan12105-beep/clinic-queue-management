import { useEffect, useRef, useState } from 'react';
import { clinicDateAt, nextClinicDateChange } from '../../config/clinicTime.js';
import { getTodayVisits } from '../../services/frontDeskApi.js';

const configuredInterval = Number(import.meta.env.VITE_DAILY_VISITS_REFRESH_MS);
const refreshInterval = Number.isInteger(configuredInterval) && configuredInterval > 0 &&
  configuredInterval <= 2_147_483_647 ? configuredInterval : 15_000;
const initialState = { snapshot: null, refreshedAt: null, loading: true, error: null };

function refreshError(error) {
  if (error.code === 'INVALID_DAILY_VISITS') return 'The clinic returned an unexpected registrations response.';
  if (error.response?.status === 503) return 'The clinic database is unavailable.';
  if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') return 'Loading registrations took too long.';
  if (!error.response) return 'Could not connect to the clinic to load registrations.';
  return 'Could not load registrations.';
}

export function useTodayVisits(requestFrontDesk) {
  const [state, setState] = useState(initialState);
  const refreshRef = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    let observedDate = clinicDateAt(Date.now());
    let earliestDate = null;
    let inFlight = false;
    let followUpNeeded = false;
    let pollTimer;
    let rolloverTimer;

    function scheduleRollover() {
      window.clearTimeout(rolloverTimer);
      const now = Date.now();
      rolloverTimer = window.setTimeout(() => {
        void refresh();
        scheduleRollover();
      }, nextClinicDateChange(now) - now);
    }

    function observeClinicDate() {
      const date = clinicDateAt(Date.now());
      if (date === observedDate) return false;

      const movedForward = date > observedDate;
      observedDate = date;
      if (!movedForward || (earliestDate && date <= earliestDate)) return false;

      earliestDate = date;
      setState((previous) => previous.snapshot && previous.snapshot.clinicDate < date
        ? initialState
        : previous);
      return true;
    }

    function schedulePoll() {
      if (document.visibilityState === 'visible') {
        pollTimer = window.setTimeout(() => { void refresh(); }, refreshInterval);
      }
    }

    async function refresh(afterActiveRead = false) {
      if (controller.signal.aborted) return;
      const dateChanged = observeClinicDate();
      if (inFlight) {
        followUpNeeded ||= afterActiveRead || dateChanged;
        return;
      }

      inFlight = true;
      window.clearTimeout(pollTimer);
      setState((previous) => ({ ...previous, loading: true }));

      let snapshot;
      let errorMessage;
      try {
        snapshot = await getTodayVisits(requestFrontDesk, controller.signal);
      } catch (error) {
        if (controller.signal.aborted || error.code === 'ERR_CANCELED' ||
            error.response?.status === 401 || error.response?.status === 403) return;
        errorMessage = refreshError(error);
      }

      if (controller.signal.aborted) return;
      inFlight = false;
      if (observeClinicDate()) followUpNeeded = true;

      // A read that began before registration or rollover cannot satisfy the follow-up.
      if (followUpNeeded) {
        followUpNeeded = false;
        void refresh();
        return;
      }

      if (snapshot && earliestDate && snapshot.clinicDate < earliestDate) {
        snapshot = null;
        errorMessage = 'The clinic is still reporting a previous date.';
      }

      if (snapshot) {
        earliestDate = snapshot.clinicDate;
        setState({ snapshot, refreshedAt: Date.now(), loading: false, error: null });
      } else {
        setState((previous) => ({ ...previous, loading: false, error: errorMessage }));
      }
      schedulePoll();
    }

    function handleVisibility() {
      window.clearTimeout(pollTimer);
      if (document.visibilityState === 'visible') {
        void refresh();
        scheduleRollover();
      }
    }

    refreshRef.current = refresh;
    document.addEventListener('visibilitychange', handleVisibility);
    void refresh();
    scheduleRollover();

    return () => {
      controller.abort();
      window.clearTimeout(pollTimer);
      window.clearTimeout(rolloverTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
      refreshRef.current = null;
    };
  }, [requestFrontDesk]);

  return {
    ...state,
    refresh: () => refreshRef.current?.(),
    refreshAfterChange: () => refreshRef.current?.(true),
  };
}
