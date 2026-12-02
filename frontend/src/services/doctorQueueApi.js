import { isVisitId, parseVisitJson } from './visitIds.js';

function invalidQueue() {
  return Object.assign(new Error('Unexpected doctor queue response.'), { code: 'INVALID_DOCTOR_QUEUE' });
}

function isClinicDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isInstant(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(value) &&
    Number.isFinite(Date.parse(value));
}

function readVisit(visit, clinicDate, expectedState) {
  const { visitId, queueNumber, state, patientName, age, registeredAt, calledAt, doneAt } = visit ?? {};
  if (!isVisitId(visitId) || visit.clinicDate !== clinicDate || state !== expectedState ||
      !Number.isInteger(queueNumber) || queueNumber <= 0 || !Number.isInteger(age) || age < 0 ||
      typeof patientName !== 'string' || !isInstant(registeredAt) ||
      (calledAt !== null && !isInstant(calledAt)) || (doneAt !== null && !isInstant(doneAt))) {
    throw invalidQueue();
  }
  return { visitId, queueNumber, clinicDate, state, patientName, age, registeredAt, calledAt, doneAt };
}

function parseDoctorJson(text) {
  if (typeof text !== 'string') throw invalidQueue();

  try {
    return parseVisitJson(text);
  } catch {
    throw invalidQueue();
  }
}

function readQueue(queue) {
  if (!isClinicDate(queue?.clinicDate) || !Array.isArray(queue.waiting)) throw invalidQueue();
  const { clinicDate, current, waiting } = queue;
  return {
    clinicDate,
    current: current === null ? null : readVisit(current, clinicDate, 'CALLED'),
    waiting: waiting.map((visit) => readVisit(visit, clinicDate, 'WAITING')),
  };
}

export function doctorErrorCode(error) {
  const body = error.response?.data;
  try {
    const error = typeof body === 'string' ? JSON.parse(body) : body;
    return error?.code;
  } catch {
    return undefined;
  }
}

export async function getDoctorQueue(requestDoctor, signal) {
  const { status, data } = await requestDoctor('GET', '/doctor/queue', { signal });
  if (status !== 200) throw invalidQueue();
  return readQueue(parseDoctorJson(data));
}

export async function callNextVisit(requestDoctor, signal) {
  const { status, data } = await requestDoctor('POST', '/doctor/queue/call-next', { signal });
  if (status !== 200) throw invalidQueue();
  const visit = parseDoctorJson(data);
  if (!isClinicDate(visit?.clinicDate) || !isInstant(visit.calledAt) || visit.doneAt !== null) {
    throw invalidQueue();
  }
  return readVisit(visit, visit.clinicDate, 'CALLED');
}

export async function completeVisit(requestDoctor, visitId, signal) {
  if (!isVisitId(visitId)) throw new Error('Invalid current visit identifier.');
  const { status, data } = await requestDoctor('POST', `/doctor/queue/current/${visitId}/done`, { signal });
  if (status !== 200) throw invalidQueue();
  const visit = parseDoctorJson(data);
  if (!visit || visit.visitId !== visitId || visit.state !== 'DONE' ||
      !Number.isInteger(visit.queueNumber) || visit.queueNumber <= 0 ||
      !isInstant(visit.registeredAt) || !isInstant(visit.calledAt) || !isInstant(visit.doneAt)) {
    throw invalidQueue();
  }
  return {
    visitId, queueNumber: visit.queueNumber, state: visit.state,
    registeredAt: visit.registeredAt, calledAt: visit.calledAt, doneAt: visit.doneAt,
  };
}
