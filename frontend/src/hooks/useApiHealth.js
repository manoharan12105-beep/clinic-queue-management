import { useEffect, useState } from 'react';
import { api } from '../services/api.js';

export function useApiHealth() {
  const [status, setStatus] = useState('checking');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api.get('/health', { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) {
          setStatus(data?.status === 'UP' ? 'connected' : 'unavailable');
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          const databaseUnavailable = error.response?.status === 503 &&
            error.response.data?.code === 'DATABASE_UNAVAILABLE';
          setStatus(databaseUnavailable ? 'databaseUnavailable' : 'unavailable');
        }
      });
    return () => controller.abort();
  }, [attempt]);

  function recheck() {
    setStatus('checking');
    setAttempt((previous) => previous + 1);
  }

  return { status, recheck };
}
