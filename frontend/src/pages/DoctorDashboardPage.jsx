import { useEffect, useRef } from 'react';
import { formatClinicDate, formatClinicTime } from '../config/clinicTime.js';
import { useAuth } from '../features/auth/useAuth.js';
import { CurrentVisitPanel } from '../features/doctor/CurrentVisitPanel.jsx';
import { QueueActionFeedback } from '../features/doctor/QueueActionFeedback.jsx';
import { useDoctorQueue } from '../features/doctor/useDoctorQueue.js';
import { WaitingQueue } from '../features/doctor/WaitingQueue.jsx';
import '../styles/doctor.css';

export function DoctorDashboardPage() {
  const { login, requestDoctor } = useAuth();
  const {
    queue, updatedAt, loading, blocked, error, refresh, availableAction, performAction,
    pendingAction, acknowledgement, dismissAcknowledgement, actionError, uncertain, reviewReady, confirmReview,
  } = useDoctorQueue(requestDoctor);
  const heading = useRef(null);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  return (
    <div className="doctor-workspace">
      <section className="workspace-panel doctor-overview" aria-labelledby="doctor-dashboard-heading">
        <div>
          <h1 id="doctor-dashboard-heading" className="dashboard-heading" ref={heading} tabIndex={-1}>Doctor Dashboard</h1>
          <p className="staff-identity">Signed in as <strong>{login}</strong></p>
          {queue && (
            <dl className="doctor-visit-fields">
              <div><dt>Clinic date</dt><dd><time dateTime={queue.clinicDate}>{formatClinicDate(queue.clinicDate)}</time></dd></div>
              <div>
                <dt>Last successful update</dt>
                <dd><time dateTime={new Date(updatedAt).toISOString()}>{formatClinicTime(updatedAt)}</time> clinic time</dd>
              </div>
            </dl>
          )}
        </div>
        <button className="button-secondary" type="button" disabled={loading || !!pendingAction} onClick={refresh}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </section>
      {blocked && (
        <section className="workspace-panel doctor-queue-notice" role="alert" aria-labelledby="doctor-queue-blocked">
          <h2 id="doctor-queue-blocked">Queue paused</h2>
          <p>Unfinished visits from an earlier clinic date require a clinic policy decision before this queue can resume.</p>
        </section>
      )}
      {error && (
        <div className="workspace-panel doctor-queue-notice" role="alert">
          {queue && <strong>Showing stale data. </strong>}{error}
        </div>
      )}
      {!blocked && (
        <QueueActionFeedback
          pendingAction={pendingAction}
          acknowledgement={acknowledgement}
          onDismiss={dismissAcknowledgement}
          actionError={actionError}
          uncertain={uncertain}
          reviewReady={reviewReady}
          onReview={confirmReview}
        />
      )}
      {loading && !queue && !blocked && <p className="doctor-loading" role="status">Loading the doctor queue…</p>}
      {queue && (
        <>
          <CurrentVisitPanel visit={queue.current} availableAction={availableAction} onAction={performAction} />
          <WaitingQueue visits={queue.waiting} />
        </>
      )}
    </div>
  );
}
