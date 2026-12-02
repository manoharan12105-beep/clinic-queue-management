import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/useAuth.js';
import { registerVisit } from '../../services/frontDeskApi.js';
import { RegistrationConfirmation } from './RegistrationConfirmation.jsx';
import { maxAge, validateRegistration } from './registrationValidation.js';
import { useDoctorDirectory } from './useDoctorDirectory.js';

const emptyDraft = { patientName: '', age: '', mobile: '', doctorId: '' };

export function PatientRegistrationForm({ onRegistered, onRefreshToday }) {
  const { requestFrontDesk } = useAuth();
  const { status, doctors, reloadDoctors } = useDoctorDirectory(requestFrontDesk);
  const [draft, setDraft] = useState(emptyDraft);
  const [touched, setTouched] = useState({});
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const activeSubmission = useRef(null);
  const nameInput = useRef(null);
  const problemMessage = useRef(null);

  const selectedDoctor = doctors.find(({ doctorId }) => String(doctorId) === draft.doctorId);
  const errors = validateRegistration(draft, selectedDoctor);
  const directoryReady = status === 'ready' && doctors.length > 0;
  const outcomeUnknown = problem?.kind === 'unknown';
  const canSubmit = directoryReady && !Object.keys(errors).length && !pending && !outcomeUnknown;

  useEffect(() => () => activeSubmission.current?.abort(), []);

  useEffect(() => {
    if (confirmation) nameInput.current?.focus();
  }, [confirmation]);

  useEffect(() => {
    if (problem) problemMessage.current?.focus();
  }, [problem]);

  function fieldProps(field) {
    const showError = touched[field] && Boolean(errors[field]);
    return {
      name: field,
      value: draft[field],
      required: true,
      'aria-invalid': Boolean(showError),
      'aria-describedby': showError ? `${field}-error` : undefined,
      onChange: (event) => {
        const value = event.target.value;
        setDraft((previous) => ({ ...previous, [field]: value }));
      },
      onBlur: () => setTouched((previous) => ({ ...previous, [field]: true })),
    };
  }

  function fieldError(field) {
    return touched[field] && errors[field] && (
      <p className="field-error" id={`${field}-error`}>{errors[field]}</p>
    );
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (activeSubmission.current || outcomeUnknown || !directoryReady) return;
    if (!canSubmit) {
      setTouched({ patientName: true, age: true, mobile: true, doctorId: true });
      return;
    }

    const request = new AbortController();
    activeSubmission.current = request;
    setPending(true);
    setProblem(null);
    setConfirmation(null);

    let visit;
    try {
      visit = await registerVisit(requestFrontDesk, {
        patientName: draft.patientName,
        age: Number(draft.age),
        mobile: draft.mobile,
        doctorId: selectedDoctor.doctorId,
      }, request.signal);
    } catch (error) {
      if (request.signal.aborted || error.code === 'ERR_CANCELED') return;
      const status = error.response?.status;
      const code = error.response?.data?.code;
      if (status === 401 || status === 403) return;

      if (status === 404 && code === 'DOCTOR_NOT_FOUND') {
        setDraft((previous) => ({ ...previous, doctorId: '' }));
        setTouched((previous) => ({ ...previous, doctorId: false }));
        reloadDoctors();
        setProblem({ message: 'The selected doctor is no longer available. Select a doctor from the updated directory.' });
      } else if (status === 400 && code === 'INVALID_REQUEST') {
        setProblem({ message: 'The clinic could not accept these details. Review the fields and try again.' });
      } else if (status === 503 && code === 'DATABASE_UNAVAILABLE') {
        setProblem({ message: 'The clinic database is unavailable. Your entries are still here. Try again when it is available.' });
      } else {
        setProblem({
          kind: 'unknown',
          message: 'The registration may have been saved. Check whether the visit already exists before submitting again.',
        });
      }
      return;
    } finally {
      activeSubmission.current = null;
      if (!request.signal.aborted) setPending(false);
    }

    if (request.signal.aborted) return;
    setDraft(emptyDraft);
    setTouched({});
    setConfirmation(visit);
    onRegistered?.(visit);
  }

  return (
    <section className="workspace-panel" aria-labelledby="registration-heading">
      <h2 id="registration-heading">Patient registration</h2>
      <p>All fields are required.</p>
      <div className={`registration-content${confirmation ? ' has-confirmation' : ''}`}>
        <form className="registration-form" onSubmit={handleSubmit} noValidate>
          <fieldset className="registration-fields" aria-label="Patient and visit details" disabled={pending}>
            <div className="form-field">
              <label htmlFor="patient-name">Patient name</label>
              <input id="patient-name" ref={nameInput} type="text" {...fieldProps('patientName')} />
              {fieldError('patientName')}
            </div>
            <div className="form-field">
              <label htmlFor="patient-age">Age</label>
              <input id="patient-age" type="number" inputMode="numeric" min="0" max={maxAge} step="1" {...fieldProps('age')} />
              {fieldError('age')}
            </div>
            <div className="form-field">
              <label htmlFor="patient-mobile">Mobile number</label>
              <input id="patient-mobile" type="tel" {...fieldProps('mobile')} />
              {fieldError('mobile')}
            </div>
            <div className="form-field">
              <label htmlFor="visit-doctor">Doctor</label>
              <select id="visit-doctor" {...fieldProps('doctorId')} disabled={!directoryReady}>
                <option value="">Select a doctor</option>
                {doctors.map(({ doctorId, displayLabel }) => (
                  <option key={doctorId} value={doctorId}>{displayLabel}</option>
                ))}
              </select>
              {fieldError('doctorId')}
              {status === 'loading' && <p role="status">Loading doctors…</p>}
              {status === 'ready' && !doctors.length && <p role="status">No doctors are available for registration.</p>}
              {status === 'error' && (
                <div>
                  <p role="alert">Could not load the doctor directory.</p>
                  <button className="button-secondary" type="button" onClick={reloadDoctors}>
                    Retry loading doctors
                  </button>
                </div>
              )}
            </div>
          </fieldset>
          {problem && (
            <div className="registration-problem">
              <p role="alert" ref={problemMessage} tabIndex={-1}>{problem.message}</p>
              {outcomeUnknown && (
                <div className="registration-actions">
                  {onRefreshToday && (
                    <button className="button-secondary" type="button" onClick={() => onRefreshToday()}>
                      Refresh today’s registrations
                    </button>
                  )}
                  <button className="button-secondary" type="button" onClick={() => {
                    setProblem(null);
                    nameInput.current?.focus();
                  }}>
                    I’ve checked the outcome
                  </button>
                </div>
              )}
            </div>
          )}
          <div className="registration-actions">
            <button className="register-button" type="submit" disabled={!canSubmit}>Register patient</button>
            {pending && <span role="status">Registering patient…</span>}
          </div>
        </form>
        <div role="status">
          {confirmation && <RegistrationConfirmation visit={confirmation} />}
        </div>
      </div>
    </section>
  );
}
