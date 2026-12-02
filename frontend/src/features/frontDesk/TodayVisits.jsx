import { clinicDateAt, formatClinicDate, formatClinicTime } from '../../config/clinicTime.js';

const statusLabels = { WAITING: 'Waiting', CALLED: 'Called', DONE: 'Done' };

function VisitTime({ instant, clinicDate }) {
  if (instant === null) return <span className="visit-pending">Not yet</span>;

  const eventDate = clinicDateAt(instant);
  return (
    <time dateTime={instant}>
      {eventDate !== clinicDate && <span className="visit-event-date">{formatClinicDate(eventDate)}</span>}
      {formatClinicTime(instant)}
    </time>
  );
}

const columns = [
  { label: 'Queue number', render: (visit) => <strong>{visit.queueNumber}</strong> },
  { label: 'Patient name', render: (visit) => visit.patientName },
  { label: 'Age', render: (visit) => visit.age },
  { label: 'Mobile', render: (visit) => visit.mobile },
  { label: 'Doctor', render: (visit) => visit.doctor.displayLabel },
  {
    label: 'Visit status',
    render: ({ state }) => <span className={`visit-status visit-status-${state.toLowerCase()}`}>{statusLabels[state]}</span>,
  },
  { label: 'Registered', render: (visit) => <VisitTime instant={visit.registeredAt} clinicDate={visit.clinicDate} /> },
  { label: 'Called', render: (visit) => <VisitTime instant={visit.calledAt} clinicDate={visit.clinicDate} /> },
  { label: 'Done', render: (visit) => <VisitTime instant={visit.doneAt} clinicDate={visit.clinicDate} /> },
];

function StatusSummary({ visits }) {
  const counts = { WAITING: 0, CALLED: 0, DONE: 0 };
  for (const visit of visits) counts[visit.state] += 1;

  return (
    <dl className="visits-summary" aria-label="Registration totals">
      <div><dt>Total registrations</dt><dd>{visits.length}</dd></div>
      {Object.entries(statusLabels).map(([state, label]) => (
        <div key={state}><dt>{label}</dt><dd>{counts[state]}</dd></div>
      ))}
    </dl>
  );
}

function VisitEntries({ visits }) {
  return (
    <>
      <table className="visits-table" aria-label="Registered patient visits">
        <thead>
          <tr>{columns.map(({ label }) => <th key={label} scope="col">{label}</th>)}</tr>
        </thead>
        <tbody>
          {visits.map((visit) => (
            <tr key={visit.visitId}>
              {columns.map(({ label, render }) => <td key={label}>{render(visit)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="visit-cards" role="list" aria-label="Registered patient visit cards">
        {visits.map((visit) => (
          <li className="visit-card" key={visit.visitId}>
            <dl>
              {columns.map(({ label, render }) => (
                <div key={label}><dt>{label}</dt><dd>{render(visit)}</dd></div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}

export function TodayVisits({ snapshot, refreshedAt, loading, error, onRefresh }) {
  const refreshedIso = refreshedAt === null ? null : new Date(refreshedAt).toISOString();

  return (
    <section className="workspace-panel" aria-labelledby="registrations-heading">
      <div className="visits-heading">
        <div>
          <h2 id="registrations-heading">Today’s registrations</h2>
          {snapshot && <p>Clinic date <time dateTime={snapshot.clinicDate}>{formatClinicDate(snapshot.clinicDate)}</time></p>}
        </div>
        <button className="button-secondary" type="button" disabled={loading} onClick={onRefresh}>
          {loading ? 'Refreshing…' : error ? 'Retry' : 'Refresh'}
        </button>
      </div>
      {error && (
        <p className="visit-load-error" role="alert">
          {snapshot && <strong>Showing stale data. </strong>}{error}
        </p>
      )}
      {snapshot ? (
        <>
          <p className="visits-refreshed">
            Last successful refresh <time dateTime={refreshedIso}>{formatClinicTime(refreshedAt)}</time> clinic time
          </p>
          <StatusSummary visits={snapshot.visits} />
          {snapshot.visits.length ? <VisitEntries visits={snapshot.visits} /> : <p>No registrations yet today.</p>}
        </>
      ) : loading && <p role="status">Loading today’s registrations…</p>}
    </section>
  );
}
