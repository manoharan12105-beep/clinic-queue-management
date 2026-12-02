import { useEffect, useRef } from 'react';
import { useAuth } from '../features/auth/useAuth.js';
import { PatientRegistrationForm } from '../features/frontDesk/PatientRegistrationForm.jsx';
import { TodayVisits } from '../features/frontDesk/TodayVisits.jsx';
import { useTodayVisits } from '../features/frontDesk/useTodayVisits.js';
import '../styles/frontDesk.css';

export function FrontDeskPage() {
  const heading = useRef(null);
  const { requestFrontDesk } = useAuth();
  const { refresh, refreshAfterChange, ...today } = useTodayVisits(requestFrontDesk);

  useEffect(() => {
    heading.current?.focus();
  }, []);

  return (
    <>
      <h1 className="dashboard-heading" ref={heading} tabIndex={-1}>
        Welcome to the Front Desk
      </h1>
      <div className="front-desk-workspace">
        <PatientRegistrationForm onRegistered={refreshAfterChange} onRefreshToday={refreshAfterChange} />
        <TodayVisits {...today} onRefresh={refresh} />
      </div>
    </>
  );
}
