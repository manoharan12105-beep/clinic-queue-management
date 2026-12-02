import { useEffect, useRef, useState } from 'react';
import { clinicDateAt, nextClinicDateChange } from '../../config/clinicTime.js';
import { callNextVisit, completeVisit, doctorErrorCode, getDoctorQueue } from '../../services/doctorQueueApi.js';
import { isVisitId } from '../../services/visitIds.js';

const pollInterval = 5_000;
const initialState = {
  queue: null, updatedAt: null, loading: true, blocked: false, error: null,
  pendingAction: null, acknowledgement: null, actionError: null, uncertain: false, reviewReady: false,
};

function availableAction(state) {
  const { queue, loading, blocked, error, pendingAction, uncertain } = state;
  if (!queue || loading || blocked || error || pendingAction || uncertain) return null;
  if (queue.current) {
    return queue.current.state === 'CALLED' && isVisitId(queue.current.visitId) ? 'done' : null;
  }
  return queue.waiting.length ? 'call' : null;
}

function readErrorMessage(error) {
  if (error.code === 'INVALID_DOCTOR_QUEUE') return 'The clinic returned an unexpected queue response.';
  if (error.response?.status === 503) return 'The clinic database is unavailable.';
  if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') return 'Loading the queue took too long.';
  if (!error.response) return 'Could not connect to the clinic to load the queue.';
  return 'Could not load the queue.';
}

function mutationRejection(error, code) {
  const status = error.response?.status;
  if (status === 409 && ['PATIENT_ALREADY_CALLED', 'QUEUE_EMPTY', 'INVALID_VISIT_STATE'].includes(code)) {
    return 'The queue changed before the action could be completed. Review the refreshed queue.';
  }
  if (status === 404 && code === 'VISIT_NOT_FOUND') return 'That visit is no longer available. Review the refreshed queue.';
  if (status === 404 && code === 'DOCTOR_NOT_FOUND') return 'The doctor account has no available queue. Refresh to check again.';
  if (status === 400 && code === 'INVALID_REQUEST') return 'The clinic rejected the queue action. Review the refreshed queue.';
  if (status === 503 && code === 'DATABASE_UNAVAILABLE') return 'The clinic database is unavailable. Review the queue before trying again.';
  return null;
}

export function useDoctorQueue(requestDoctor) {
  const [state, setState] = useState(initialState);
  const operations = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    let latest = initialState;
    let observedDate = clinicDateAt(Date.now());
    let earliestDate = null;
    let inFlight = false;
    let rolloverReadPending = false;
    let pollTimer;
    let midnightTimer;

    function update(changes) {
      latest = { ...latest, ...changes };
      setState(latest);
    }

    function observeClinicDate() {
      const date = clinicDateAt(Date.now());
      if (date === observedDate) return false;

      const movedForward = date > observedDate;
      observedDate = date;
      if (!movedForward || (earliestDate && date <= earliestDate)) return false;

      earliestDate = date;
      if (latest.queue && latest.queue.clinicDate < date) {
        update({ queue: null, updatedAt: null, error: null, reviewReady: false });
      }
      return true;
    }

    function schedulePoll() {
      if (document.visibilityState === 'visible') {
        pollTimer = window.setTimeout(() => { void refresh(); }, pollInterval);
      }
    }

    function isAbandoned(error) {
      return controller.signal.aborted || error.code === 'ERR_CANCELED' ||
        error.response?.status === 401 || error.response?.status === 403;
    }

    function blockQueue() {
      update({
        queue: null, updatedAt: null, blocked: true, loading: false, error: null,
        acknowledgement: null, pendingAction: null, actionError: null, reviewReady: false,
      });
    }

    function scheduleMidnight() {
      window.clearTimeout(midnightTimer);
      const now = Date.now();
      midnightTimer = window.setTimeout(() => {
        void refresh();
        scheduleMidnight();
      }, nextClinicDateChange(now) - now);
    }

    async function refresh() {
      if (controller.signal.aborted) return;
      const dateChanged = observeClinicDate();
      if (inFlight) {
        rolloverReadPending ||= dateChanged;
        return;
      }

      window.clearTimeout(pollTimer);
      inFlight = true;
      update({ loading: true, reviewReady: false });

      let queue;
      let readError;
      try {
        queue = await getDoctorQueue(requestDoctor, controller.signal);
      } catch (error) {
        if (isAbandoned(error)) return;
        readError = error;
      }

      if (controller.signal.aborted) return;
      inFlight = false;
      rolloverReadPending = observeClinicDate() || rolloverReadPending;
      const policyPending = readError?.response?.status === 409 && doctorErrorCode(readError) === 'QUEUE_POLICY_PENDING';
      if (policyPending) blockQueue();
      if (rolloverReadPending) {
        rolloverReadPending = false;
        void refresh();
        return;
      }

      if (queue && earliestDate && queue.clinicDate < earliestDate) {
        update({ loading: false, error: 'The clinic is still reporting a previous date.' });
      } else if (queue) {
        earliestDate = queue.clinicDate;
        update({ queue, updatedAt: Date.now(), loading: false, blocked: false, error: null, reviewReady: latest.uncertain });
      } else if (!policyPending) {
        update({ loading: false, error: readErrorMessage(readError) });
      }

      schedulePoll();
    }

    async function performAction(action, displayedQueue) {
      if (controller.signal.aborted || inFlight) return;
      if (observeClinicDate()) {
        void refresh();
        return;
      }
      if (displayedQueue !== latest.queue || action !== availableAction(latest)) return;

      const visitId = displayedQueue.current?.visitId;
      window.clearTimeout(pollTimer);
      inFlight = true;
      update({ pendingAction: action, acknowledgement: null, actionError: null });

      try {
        const visit = action === 'call'
          ? await callNextVisit(requestDoctor, controller.signal)
          : await completeVisit(requestDoctor, visitId, controller.signal);
        if (controller.signal.aborted) return;
        update({ acknowledgement: { action, visit } });
      } catch (error) {
        if (isAbandoned(error)) return;
        const code = doctorErrorCode(error);
        if (error.response?.status === 409 && code === 'QUEUE_POLICY_PENDING') {
          inFlight = false;
          rolloverReadPending = false;
          blockQueue();
          schedulePoll();
          return;
        }
        const rejection = mutationRejection(error, code);
        update({ actionError: rejection, uncertain: !rejection, reviewReady: false });
      }

      inFlight = false;
      rolloverReadPending = false;
      update({ pendingAction: null });
      void refresh();
    }

    function handleVisibility() {
      window.clearTimeout(pollTimer);
      if (document.visibilityState === 'visible') {
        void refresh();
        scheduleMidnight();
      }
    }

    operations.current = {
      refresh,
      performAction,
      dismissAcknowledgement: () => update({ acknowledgement: null }),
      confirmReview: (displayedQueue) => {
        if (controller.signal.aborted || inFlight || !latest.reviewReady || displayedQueue !== latest.queue) return;
        if (observeClinicDate()) {
          void refresh();
          return;
        }
        update({ uncertain: false, reviewReady: false });
      },
    };
    setState(latest);
    document.addEventListener('visibilitychange', handleVisibility);
    void refresh();
    scheduleMidnight();
    return () => {
      controller.abort();
      window.clearTimeout(pollTimer);
      window.clearTimeout(midnightTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
      operations.current = null;
    };
  }, [requestDoctor]);

  return {
    ...state,
    availableAction: availableAction(state),
    refresh: () => operations.current?.refresh(),
    performAction: (action) => operations.current?.performAction(action, state.queue),
    confirmReview: () => operations.current?.confirmReview(state.queue),
    dismissAcknowledgement: () => operations.current?.dismissAcknowledgement(),
  };
}
