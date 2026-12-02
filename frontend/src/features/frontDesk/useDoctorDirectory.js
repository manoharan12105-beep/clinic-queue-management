import { useEffect, useState } from 'react';
import { getDoctors } from '../../services/frontDeskApi.js';

const loading = { status: 'loading', doctors: [] };

export function useDoctorDirectory(requestFrontDesk) {
  const [directory, setDirectory] = useState(loading);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    getDoctors(requestFrontDesk, controller.signal).then((doctors) => {
      if (!controller.signal.aborted) setDirectory({ status: 'ready', doctors });
    }).catch((error) => {
      if (!controller.signal.aborted && error.code !== 'ERR_CANCELED') {
        setDirectory({ status: 'error', doctors: [] });
      }
    });
    return () => controller.abort();
  }, [attempt, requestFrontDesk]);

  function reloadDoctors() {
    setDirectory(loading);
    setAttempt((previous) => previous + 1);
  }

  return { ...directory, reloadDoctors };
}
