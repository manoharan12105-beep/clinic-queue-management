import { formatClinicTime } from '../../config/clinicTime.js';

export function QueueActionFeedback({ pendingAction, acknowledgement, onDismiss, actionError, uncertain, reviewReady, onReview }) {
  const visit = acknowledgement?.visit;
  const called = acknowledgement?.action === 'call';
  const instant = called ? visit?.calledAt : visit?.doneAt;

  return (
    <>
      {pendingAction && (
        <p className="doctor-loading" role="status">
          {pendingAction === 'call' ? 'Calling the next patient…' : 'Marking the current patient done…'}
        </p>
      )}
      {acknowledgement && (
        <div className="workspace-panel doctor-action-confirmation">
          <div role="status">
            <h2>{called ? 'Patient called' : 'Visit marked done'}</h2>
            <p>
              Queue number <strong>{visit.queueNumber}</strong>{called && <> · {visit.patientName}</>}
            </p>
            <p>{called ? 'Called at' : 'Completed at'} <time dateTime={instant}>{formatClinicTime(instant)}</time> clinic time</p>
          </div>
          <button className="button-secondary" type="button" onClick={onDismiss}>Dismiss</button>
        </div>
      )}
      {actionError && <p className="workspace-panel doctor-queue-notice" role="alert">{actionError}</p>}
      {uncertain && (
        <div className="workspace-panel doctor-queue-notice">
          <p role="alert">
            The action may already have been completed. Review the fresh queue before taking another action.
          </p>
          <button className="button-secondary" type="button" disabled={!reviewReady} onClick={onReview}>
            I’ve reviewed the queue
          </button>
        </div>
      )}
    </>
  );
}
