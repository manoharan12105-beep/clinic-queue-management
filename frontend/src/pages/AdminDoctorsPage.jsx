import { useEffect, useRef, useState } from 'react';
import { createDoctor, getDoctor, listDoctors, renameDoctor, setDoctorStatus } from '../features/admin/adminDoctorApi.js';
import { useAuth } from '../features/auth/useAuth.js';
import '../styles/admin.css';

const emptyForm = { displayLabel: '', login: '', password: '' };

function errorMessage(error) {
  switch (error.response?.data?.code) {
    case 'DUPLICATE_LOGIN': return 'That staff login is already in use.';
    case 'DOCTOR_HAS_UNFINISHED_VISITS': return 'Complete this doctor’s waiting or called visits before deactivating.';
    case 'DOCTOR_NOT_FOUND': return 'This doctor could not be found. Refresh the list and try again.';
    case 'INVALID_REQUEST': return 'Check the form and try again.';
    default: return 'The request could not be completed. Refresh the list before retrying a change.';
  }
}

export function AdminDoctorsPage() {
  const { requestAdmin } = useAuth();
  const [doctors, setDoctors] = useState(null);
  const [reload, setReload] = useState(0);
  const [mode, setMode] = useState(null);
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const activeRequest = useRef(false);
  const editorHeading = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    listDoctors(requestAdmin, controller.signal).then(({ data }) => setDoctors(data)).catch(() => {
      if (!controller.signal.aborted) setError('The doctor list could not be loaded.');
    });
    return () => controller.abort();
  }, [requestAdmin, reload]);

  useEffect(() => {
    if (mode) editorHeading.current?.focus();
  }, [mode, selected?.doctorId]);

  function resetFeedback() {
    setError('');
    setMessage('');
  }

  async function run(action) {
    if (activeRequest.current) return;
    activeRequest.current = true;
    setBusy(true);
    resetFeedback();
    try {
      await action();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      activeRequest.current = false;
      setBusy(false);
    }
  }

  function openDetails(doctorId) {
    return run(async () => {
      const { data } = await getDoctor(requestAdmin, doctorId);
      setSelected(data);
      setForm({ ...emptyForm, displayLabel: data.displayLabel });
      setMode('detail');
    });
  }

  function useSavedDoctor(doctor, feedback) {
    setDoctors((previous) => [...previous.filter((row) => row.doctorId !== doctor.doctorId), doctor]
      .sort((left, right) => left.displayLabel.localeCompare(right.displayLabel)));
    setSelected(doctor);
    setForm({ ...emptyForm, displayLabel: doctor.displayLabel });
    setMode('detail');
    setMessage(feedback);
  }

  function submit(event) {
    event.preventDefault();
    const displayLabel = form.displayLabel.trim();
    const login = form.login.trim();
    if (!displayLabel || (mode === 'add' && (!login || !form.password.trim() ||
        form.password.length < 12 || new TextEncoder().encode(form.password).length > 72))) {
      resetFeedback();
      setError(mode === 'add' ? 'Enter a label, a login, and a password of 12 characters to 72 UTF-8 bytes.' : 'Enter a display label.');
      return;
    }
    return run(async () => {
      if (mode === 'add') {
        try {
          const { data } = await createDoctor(requestAdmin, { displayLabel, login, password: form.password });
          useSavedDoctor(data, 'Doctor added.');
        } finally {
          setForm((previous) => ({ ...previous, password: '' }));
        }
      } else {
        const { data } = await renameDoctor(requestAdmin, selected.doctorId, displayLabel);
        useSavedDoctor(data, 'Display label saved.');
      }
    });
  }

  function changeStatus() {
    return run(async () => {
      const { data } = await setDoctorStatus(requestAdmin, selected.doctorId, !selected.active);
      useSavedDoctor(data, data.active ? 'Doctor activated.' : 'Doctor deactivated.');
    });
  }

  return (
    <section aria-labelledby="admin-doctors-title">
      <h1 id="admin-doctors-title">Doctor management</h1>
      {error && <p className="auth-message" role="alert">{error}</p>}
      <p role="status" className="admin-feedback">{busy ? 'Working…' : message}</p>
      <div className="admin-doctors-grid">
        <section className="admin-doctor-panel" aria-labelledby="doctor-list-title">
          <div className="admin-doctor-heading">
            <h2 id="doctor-list-title">Doctors</h2>
            <button type="button" disabled={!doctors || busy} onClick={() => {
              resetFeedback(); setForm(emptyForm); setSelected(null); setMode('add');
            }}>Add doctor</button>
          </div>
          <button className="button-secondary" type="button" disabled={busy} onClick={() => {
            resetFeedback(); setMode(null); setSelected(null); setDoctors(null); setReload(reload + 1);
          }}>Refresh list</button>
          {!doctors && !error && <p role="status">Loading doctors…</p>}
          {doctors?.length === 0 && <p>No doctors have been added.</p>}
          {doctors?.length > 0 && <ul className="admin-doctor-list">
            {doctors.map((doctor) => (
              <li key={doctor.doctorId}>
                <span><strong>{doctor.displayLabel}</strong><br />{doctor.active ? 'Active' : 'Inactive'}</span>
                <button className="button-secondary" type="button" disabled={busy}
                  aria-label={`View ${doctor.displayLabel} (${doctor.login ?? `doctor ${doctor.doctorId}`})`}
                  onClick={() => openDetails(doctor.doctorId)}>View details</button>
              </li>
            ))}
          </ul>}
        </section>
        {mode && <section className="admin-doctor-panel" aria-labelledby="doctor-editor-title">
          <h2 id="doctor-editor-title" tabIndex={-1} ref={editorHeading}>{mode === 'add' ? 'Add doctor' : selected.displayLabel}</h2>
          {selected && <p>Staff login: {selected.login ?? 'None'} · {selected.active ? 'Active' : 'Inactive'}</p>}
          <form className="login-form" onSubmit={submit}>
            <div className="form-field">
              <label htmlFor="admin-doctor-label">Display label</label>
              <input id="admin-doctor-label" required maxLength={120} value={form.displayLabel}
                onChange={(event) => setForm({ ...form, displayLabel: event.target.value })} />
            </div>
            {mode === 'add' && <>
              <div className="form-field">
                <label htmlFor="admin-doctor-login">Doctor login</label>
                <input id="admin-doctor-login" required maxLength={128} autoComplete="off" value={form.login}
                  onChange={(event) => setForm({ ...form, login: event.target.value })} />
              </div>
              <div className="form-field">
                <label htmlFor="admin-doctor-password">Initial password</label>
                <input id="admin-doctor-password" required minLength={12} type="password" autoComplete="new-password"
                  value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} />
              </div>
            </>}
            <button type="submit" disabled={busy}>{mode === 'add' ? 'Create doctor' : 'Save display label'}</button>
          </form>
          {selected && <button type="button" className="button-secondary admin-status-action" disabled={busy} onClick={changeStatus}>
            {selected.active ? 'Deactivate doctor' : 'Activate doctor'}
          </button>}
        </section>}
      </div>
    </section>
  );
}
