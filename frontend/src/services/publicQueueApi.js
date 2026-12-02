import { api } from './api.js';

const maxDoctorId = '9223372036854775807';
const maxQueueNumber = 2_147_483_647;
// Scan whole JSON strings so text in a label cannot be mistaken for an ID property.
const stringOrIdProperty = /("(?:[^"\\]|\\[\s\S])*")(?:(\s*:\s*)("(?:[^"\\]|\\[\s\S])*"|[1-9][0-9]*)(?=\s*[,}]))?/g;

function invalidPublicQueue() {
  return Object.assign(new Error('Unexpected public queue response.'), { code: 'INVALID_PUBLIC_QUEUE' });
}

function parsePublicJson(text) {
  if (typeof text !== 'string') throw invalidPublicQueue();

  try {
    return JSON.parse(text.replace(stringOrIdProperty, (match, key, separator, token) => {
      if (token === undefined || JSON.parse(key) !== 'doctorId') return match;
      // Only an unquoted integer on the wire can become a decimal-string ID.
      if (token.startsWith('"')) {
        JSON.parse(token);
        return `${key}${separator}null`;
      }
      return `${key}${separator}"${token}"`;
    }));
  } catch {
    throw invalidPublicQueue();
  }
}

function isDoctorId(value) {
  return typeof value === 'string' && /^[1-9][0-9]{0,18}$/.test(value) &&
    (value.length < maxDoctorId.length || value <= maxDoctorId);
}

function isQueueNumber(value) {
  return Number.isInteger(value) && value > 0 && value <= maxQueueNumber;
}

function readDoctor(doctor) {
  const { doctorId, doctorLabel, currentNumber, upcomingNumbers } = doctor ?? {};
  if (!isDoctorId(doctorId) || typeof doctorLabel !== 'string' || !doctorLabel.trim() ||
      (currentNumber !== null && !isQueueNumber(currentNumber)) ||
      !Array.isArray(upcomingNumbers) || upcomingNumbers.length > 3 ||
      !upcomingNumbers.every((number, index) =>
        isQueueNumber(number) && (index === 0 || number > upcomingNumbers[index - 1]))) {
    throw invalidPublicQueue();
  }
  return { doctorId, doctorLabel, currentNumber, upcomingNumbers };
}

export async function getPublicQueue(signal) {
  const { status, data } = await api.get('/public/queue', {
    signal,
    responseType: 'text',
    headers: { Authorization: null },
  });
  if (status !== 200) throw invalidPublicQueue();

  const board = parsePublicJson(data);
  if (!Array.isArray(board?.doctors)) throw invalidPublicQueue();
  return { doctors: board.doctors.map(readDoctor) };
}
