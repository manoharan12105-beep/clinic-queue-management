import { isVisitId, parseVisitJson } from './visitIds.js';

export async function getDoctors(requestFrontDesk, signal) {
  const { data } = await requestFrontDesk('GET', '/front-desk/doctors', { signal });
  if (!Array.isArray(data) || data.some((doctor) =>
    !Number.isSafeInteger(doctor?.doctorId) || doctor.doctorId <= 0 ||
    typeof doctor.displayLabel !== 'string')) {
    throw new Error('Invalid doctor directory response.');
  }
  return data;
}

export async function registerVisit(requestFrontDesk, data, signal) {
  const { status, data: visit } = await requestFrontDesk('POST', '/front-desk/visits', { data, signal });
  if (status !== 201 || !Number.isInteger(visit?.queueNumber) || visit.queueNumber < 1 ||
      typeof visit.doctor?.displayLabel !== 'string' || visit.state !== 'WAITING' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(visit.clinicDate) ||
      !Number.isFinite(Date.parse(`${visit.clinicDate}T00:00:00Z`)) ||
      typeof visit.registeredAt !== 'string' || !Number.isFinite(Date.parse(visit.registeredAt))) {
    throw new Error('Invalid visit registration confirmation.');
  }
  return visit;
}

function isClinicDate(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const midnight = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(midnight.getTime()) && midnight.toISOString().slice(0, 10) === date;
}

function isInstant(value) {
  return typeof value === 'string' && value.endsWith('Z') && Number.isFinite(Date.parse(value));
}

function isVisitForDate(visit, clinicDate) {
  return visit?.clinicDate === clinicDate &&
    (isVisitId(visit.visitId) || (Number.isSafeInteger(visit.visitId) && visit.visitId > 0)) &&
    Number.isSafeInteger(visit.doctor?.doctorId) && visit.doctor.doctorId > 0 &&
    typeof visit.doctor.displayLabel === 'string' &&
    Number.isInteger(visit.queueNumber) && visit.queueNumber > 0 &&
    ['WAITING', 'CALLED', 'DONE'].includes(visit.state) &&
    typeof visit.patientName === 'string' &&
    Number.isInteger(visit.age) && visit.age >= 0 &&
    typeof visit.mobile === 'string' && isInstant(visit.registeredAt) &&
    (visit.calledAt === null || isInstant(visit.calledAt)) &&
    (visit.doneAt === null || isInstant(visit.doneAt));
}

export async function getTodayVisits(requestFrontDesk, signal) {
  const { status, data: response } = await requestFrontDesk('GET', '/front-desk/visits/today', { signal });
  let data;
  try {
    data = typeof response === 'string' ? parseVisitJson(response) : response;
  } catch {
    throw invalidDailyVisits();
  }
  if (status !== 200 || !isClinicDate(data?.clinicDate) || !Array.isArray(data.visits) ||
      !data.visits.every((visit) => isVisitForDate(visit, data.clinicDate))) {
    throw invalidDailyVisits();
  }
  return data;
}

function invalidDailyVisits() {
  return Object.assign(new Error('Invalid daily visits response.'), { code: 'INVALID_DAILY_VISITS' });
}
