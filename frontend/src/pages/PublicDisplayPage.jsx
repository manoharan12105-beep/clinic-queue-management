import { PublicDoctorCard } from '../features/display/PublicDoctorCard.jsx';
import { usePublicQueue } from '../features/display/usePublicQueue.js';
import '../styles/publicDisplay.css';

const feedStates = {
  loading: {
    label: 'Connecting',
    title: 'Loading the queue',
    message: 'The display is connecting to the clinic queue.',
  },
  empty: {
    label: 'No queues',
    title: 'No doctor queues to display',
    message: 'Queues will appear here when available.',
  },
  paused: { label: 'Paused' },
  unavailable: {
    label: 'Unavailable',
    title: 'Queue display unavailable',
    message: 'Trying to reconnect automatically.',
  },
  ready: { label: 'Live' },
};

export function PublicDisplayPage() {
  const { status, snapshot, updatedAt, updatedTime } = usePublicQueue();
  const boardState = status === 'ready' && snapshot.doctors.length === 0 ? 'empty' : status;
  const feed = feedStates[boardState];

  return (
    <main className="public-display">
      <div className="public-display__layout">
        <header className="public-display__header">
          <div>
            <p className="public-display__brand">Clinic Queue</p>
            <h1>Waiting room display</h1>
          </div>
          <div className="public-display__feed">
            <p className="public-display__status" data-state={boardState} role="status">
              {feed.label}
            </p>
            {updatedAt !== null && (
              <p className="public-display__time">
                Last updated <time dateTime={new Date(updatedAt).toISOString()}>{updatedTime}</time>
                {' '}clinic time
              </p>
            )}
          </div>
        </header>

        {boardState === 'ready' ? (
          <div className="public-display__board">
            {snapshot.doctors.map((doctor) => <PublicDoctorCard key={doctor.doctorId} doctor={doctor} />)}
          </div>
        ) : boardState === 'paused' ? (
          <section className="public-display__pause" aria-labelledby="public-queue-paused">
            <div lang="en">
              <h2 id="public-queue-paused">Queue display paused</h2>
              <p>An earlier clinic day has unfinished visits. Live queue information is temporarily unavailable.</p>
            </div>
            <div lang="ta">
              <h2>வரிசைக் காட்சி தற்காலிகமாக நிறுத்தப்பட்டுள்ளது</h2>
              <p>முந்தைய நாள் முடிக்கப்படாத நோயாளர் வருகைகள் உள்ளன. நேரடி வரிசைத் தகவல் தற்காலிகமாகக் கிடைக்கவில்லை.</p>
            </div>
          </section>
        ) : (
          <section className="public-display__notice" aria-labelledby="public-queue-notice">
            <h2 id="public-queue-notice">{feed.title}</h2>
            {feed.message && <p>{feed.message}</p>}
          </section>
        )}
      </div>
    </main>
  );
}
