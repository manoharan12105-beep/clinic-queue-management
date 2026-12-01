import { useApiHealth } from '../hooks/useApiHealth.js';

const messages = {
  checking: 'Checking the connection…',
  connected: 'The API and database are reachable.',
  databaseUnavailable: 'The API is reachable. The database is unavailable.',
  unavailable: 'The health check failed. Confirm the backend is running and try again.',
};

export function ApiStatus() {
  const { status, recheck } = useApiHealth();

  return (
    <section className="status-panel" aria-labelledby="connection-heading">
      <h2 id="connection-heading">System connection</h2>
      <p role="status">{messages[status]}</p>
      <button type="button" disabled={status === 'checking'} onClick={recheck}>
        Check again
      </button>
    </section>
  );
}
