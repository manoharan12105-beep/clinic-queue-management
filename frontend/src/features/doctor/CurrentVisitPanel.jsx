import { formatClinicTime } from '../../config/clinicTime.js';

export function CurrentVisitPanel({ visit, availableAction, onAction }) {
  return (
    <section className="workspace-panel doctor-current" aria-labelledby="doctor-current-heading">
      <h2 id="doctor-current-heading">Current patient</h2>
      {visit ? (
        <div className="doctor-current-details">
          <div>
            <p>Queue number</p>
            <strong className="doctor-current-number">{visit.queueNumber}</strong>
          </div>
          <div>
            <h3>{visit.patientName}</h3>
            <span className="doctor-status doctor-status-called">Called</span>
            <dl className="doctor-visit-fields">
              <div><dt>Age</dt><dd>{visit.age}</dd></div>
              <div>
                <dt>Called time</dt>
                <dd>{visit.calledAt === null ? 'Not yet' : (
                  <time dateTime={visit.calledAt}>{formatClinicTime(visit.calledAt)}</time>
                )}</dd>
              </div>
            </dl>
          </div>
        </div>
      ) : <p>No patient is currently called.</p>}
      {availableAction === 'call' && (
        <button className="doctor-queue-action" type="button" onClick={() => onAction('call')}>Call Next</button>
      )}
      {visit?.state === 'CALLED' && (
        <button className="doctor-queue-action" type="button" disabled={availableAction !== 'done'} onClick={() => onAction('done')}>
          Mark Done
        </button>
      )}
    </section>
  );
}
