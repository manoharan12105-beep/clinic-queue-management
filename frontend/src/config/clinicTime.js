const timeZone = import.meta.env.VITE_CLINIC_TIMEZONE || 'Asia/Kolkata';

const clinicDateFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

const clinicTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const clinicCalendar = new Intl.DateTimeFormat('en-IN', {
  timeZone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function clinicDateAt(instant) {
  const parts = Object.fromEntries(clinicCalendar.formatToParts(new Date(instant))
    .map(({ type, value }) => [type, value]));
  return `${parts.year.padStart(4, '0')}-${parts.month}-${parts.day}`;
}

export function nextClinicDateChange(instant) {
  const currentDate = clinicDateAt(instant);
  let lower = instant;
  let upper = instant + 36 * 60 * 60 * 1000;

  // Find the first millisecond of the next clinic date without assuming a fixed UTC offset.
  while (upper - lower > 1) {
    const middle = lower + Math.floor((upper - lower) / 2);
    if (clinicDateAt(middle) === currentDate) lower = middle;
    else upper = middle;
  }
  return upper;
}

export function formatClinicDate(clinicDate) {
  return clinicDateFormatter.format(new Date(`${clinicDate}T00:00:00Z`));
}

export function formatClinicTime(instant) {
  return clinicTimeFormatter.format(new Date(instant));
}
