import { formatClinicDate, formatClinicTime } from '../../config/clinicTime.js';

export function RegistrationConfirmation({ visit }) {
  return (
    <section className="registration-confirmation" aria-labelledby="confirmation-heading">
      <h3 id="confirmation-heading">Patient registered</h3>
      <p className="queue-number-label">Queue number</p>
      <strong className="queue-number">{visit.queueNumber}</strong>
      <dl className="confirmation-details">
        <div><dt>Doctor</dt><dd>{visit.doctor.displayLabel}</dd></div>
        <div><dt>Status</dt><dd>Waiting</dd></div>
        <div><dt>Clinic date</dt><dd><time dateTime={visit.clinicDate}>{formatClinicDate(visit.clinicDate)}</time></dd></div>
        <div><dt>Clinic time</dt><dd><time dateTime={visit.registeredAt}>{formatClinicTime(visit.registeredAt)}</time></dd></div>
      </dl>
    </section>
  );
}
