import { useId, useState } from 'react';

export function PublicDoctorCard({ doctor: { doctorLabel, currentNumber, upcomingNumbers } }) {
  const headingId = useId();
  const upcomingLabelId = useId();
  const upcomingKey = upcomingNumbers.join(',');
  const [previous, setPrevious] = useState({
    currentNumber, upcomingKey, currentRevision: 0, upcomingRevision: 0,
  });
  const currentChanged = previous.currentNumber !== currentNumber;
  const upcomingChanged = previous.upcomingKey !== upcomingKey;
  if (currentChanged || upcomingChanged) {
    setPrevious({
      currentNumber,
      upcomingKey,
      currentRevision: previous.currentRevision + Number(currentChanged),
      upcomingRevision: previous.upcomingRevision + Number(upcomingChanged),
    });
  }
  const hasLongUpcomingNumber = upcomingNumbers.some((number) => number >= 1_000_000);

  return (
    <article className="public-doctor" aria-labelledby={headingId}>
      <h2 className="public-doctor__name" id={headingId}>{doctorLabel}</h2>
      <div className="public-doctor__current">
        <h3 className="public-doctor__label">Now calling</h3>
        <div className="public-doctor__current-value" key={previous.currentRevision}
          data-queue-changed={previous.currentRevision > 0 ? '' : undefined}>
          {currentNumber === null ? (
            <p className="public-doctor__empty">No patient being called</p>
          ) : (
            <p className="public-doctor__number" style={{ '--digits': String(currentNumber).length }}>
              {currentNumber}
            </p>
          )}
        </div>
      </div>
      <div className="public-doctor__upcoming">
        <h3 className="public-doctor__label" id={upcomingLabelId}>Up next</h3>
        <div key={previous.upcomingRevision} data-queue-changed={previous.upcomingRevision > 0 ? '' : undefined}>
          {upcomingNumbers.length === 0 ? (
            <p className="public-doctor__empty">No patients waiting</p>
          ) : (
            <ol className="public-doctor__numbers" role="list" aria-labelledby={upcomingLabelId}
              data-long-numbers={hasLongUpcomingNumber ? '' : undefined}>
              {upcomingNumbers.map((number) => <li key={number}>{number}</li>)}
            </ol>
          )}
        </div>
      </div>
    </article>
  );
}
