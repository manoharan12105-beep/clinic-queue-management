import { formatClinicTime } from '../../config/clinicTime.js';

export function WaitingQueue({ visits }) {
  return (
    <section className="workspace-panel" aria-labelledby="doctor-waiting-heading">
      <h2 id="doctor-waiting-heading">Waiting patients</h2>
      {visits.length ? (
        <ol className="doctor-waiting-list" role="list">
          {visits.map((visit) => (
            <li className="doctor-waiting-visit" key={visit.visitId}>
              <div className="doctor-waiting-number">
                <span>Queue</span>
                <strong>{visit.queueNumber}</strong>
              </div>
              <div className="doctor-waiting-patient">
                <h3>{visit.patientName}</h3>
                <dl className="doctor-visit-fields">
                  <div><dt>Age</dt><dd>{visit.age}</dd></div>
                  <div>
                    <dt>Registered</dt>
                    <dd><time dateTime={visit.registeredAt}>{formatClinicTime(visit.registeredAt)}</time></dd>
                  </div>
                </dl>
              </div>
              <span className="doctor-status doctor-status-waiting">Waiting</span>
            </li>
          ))}
        </ol>
      ) : <p>No patients are waiting.</p>}
    </section>
  );
}
