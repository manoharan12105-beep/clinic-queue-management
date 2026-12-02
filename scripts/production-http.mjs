import { request as httpRequest } from 'node:http';

class ReadinessError extends Error {}

function requireCheck(condition, message) {
  if (!condition) throw new ReadinessError(message);
}

function hasOnlyKeys(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

const isPositiveInteger = (value) => Number.isInteger(value) && value > 0;

function request(origin, path, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = httpRequest(`${origin}${path}`, { method, headers, agent: false, signal: AbortSignal.timeout(15_000) },
      (response) => resolve(response));
    req.on('error', reject);
    req.end(body);
  });
}

async function readJson(response) {
  let text = '';
  response.setEncoding('utf8');
  for await (const chunk of response) text += chunk;
  return JSON.parse(text);
}

async function checkStaff(origin) {
  const { CLINIC_CHECK_LOGIN: login, CLINIC_CHECK_PASSWORD: password } = process.env;
  requireCheck(login && password, 'Supply Front Desk credentials through the private prompt.');
  const credentials = JSON.stringify({ login, password });
  const session = await request(origin, '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(credentials) },
    body: credentials,
  });
  requireCheck(session.statusCode === 200, `Staff sign-in returned HTTP ${session.statusCode}.`);
  const { accessToken, tokenType, role } = await readJson(session);
  requireCheck(typeof accessToken === 'string' && accessToken && tokenType === 'Bearer' && role === 'FRONT_DESK',
    'Staff sign-in did not return a Front Desk session.');
  const directory = await request(origin, '/api/front-desk/doctors', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  requireCheck(directory.statusCode === 200, `Authenticated doctor directory returned HTTP ${directory.statusCode}.`);
  const body = await readJson(directory);
  requireCheck(Array.isArray(body) && body.every((doctor) => hasOnlyKeys(doctor, ['doctorId', 'displayLabel'])
    && isPositiveInteger(doctor.doctorId) && typeof doctor.displayLabel === 'string'),
  'Authenticated doctor directory returned an invalid response.');
  console.log('Authenticated, read-only staff API returned HTTP 200.');
}

async function checkPublic(origin) {
  const response = await request(origin, '/api/public/queue');
  const status = response.statusCode;
  requireCheck([200, 409, 503].includes(status), `Anonymous public display returned HTTP ${status}.`);
  requireCheck(/^application\/json(?:\s*;|$)/i.test(response.headers['content-type'] ?? '')
    && response.headers['cache-control']?.split(',').some((value) => value.trim().toLowerCase() === 'no-store'),
  'Public display is missing the expected JSON or no-store header.');
  const body = await readJson(response);
  if (status !== 200) {
    requireCheck(hasOnlyKeys(body, ['code', 'message']), 'Public error response contains unexpected fields.');
    if (status === 409 && body.code === 'QUEUE_POLICY_PENDING'
        && body.message === "The public queue is unavailable pending the clinic's queue policy.") {
      throw new ReadinessError('HTTP 409 QUEUE_POLICY_PENDING. The display is paused by the open clinic policy.');
    }
    if (status === 503 && body.code === 'DISPLAY_UNAVAILABLE'
        && body.message === 'The public queue is temporarily unavailable.') {
      throw new ReadinessError('HTTP 503 DISPLAY_UNAVAILABLE. Verify the display connection and view permissions.');
    }
    throw new ReadinessError(`Public display returned an unexpected error response (HTTP ${status}).`);
  }
  requireCheck(hasOnlyKeys(body, ['doctors']) && Array.isArray(body.doctors) && body.doctors.every((doctor) =>
    hasOnlyKeys(doctor, ['doctorId', 'doctorLabel', 'currentNumber', 'upcomingNumbers'])
      && isPositiveInteger(doctor.doctorId) && typeof doctor.doctorLabel === 'string' && doctor.doctorLabel.trim()
      && (doctor.currentNumber === null || isPositiveInteger(doctor.currentNumber))
      && Array.isArray(doctor.upcomingNumbers) && doctor.upcomingNumbers.length <= 3
      && doctor.upcomingNumbers.every(isPositiveInteger)),
  'Public display response failed the exact field and value allowlist.');
  console.log('Anonymous public display returned HTTP 200 and passed the public field allowlist.');
}

const port = process.argv[2] ?? '8080';
if (process.argv.length > 3 || !/^[1-9][0-9]{0,4}$/.test(port) || Number(port) > 65535) {
  console.error('Supply the published NGINX loopback port.');
  process.exitCode = 1;
} else {
  const origin = `http://127.0.0.1:${port}`;
  const results = await Promise.allSettled([checkStaff(origin), checkPublic(origin)]);
  const checks = ['Staff', 'Public display'];
  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      const error = result.reason;
      console.error(`${checks[index]} readiness failed. ${error instanceof ReadinessError ? error.message : 'Request or JSON parsing failed.'}`);
      process.exitCode = 1;
    }
  });
}
