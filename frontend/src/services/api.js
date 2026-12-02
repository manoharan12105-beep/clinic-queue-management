import axios from 'axios';

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL ||
    (import.meta.env.DEV ? 'http://127.0.0.1:8080/api' : '/api'),
  timeout: 5000,
});

const staffRoutes = {
  FRONT_DESK: {
    '/front-desk/doctors': 'GET',
    '/front-desk/visits': 'POST',
    '/front-desk/visits/today': 'GET',
  },
  DOCTOR: {
    '/doctor/queue': 'GET',
    '/doctor/queue/call-next': 'POST',
  },
};

export function requestWithStaffToken(role, method, path, token, { data, signal }) {
  const routes = staffRoutes[role];
  const doctorDone = role === 'DOCTOR' && method === 'POST' &&
    /^\/doctor\/queue\/current\/[1-9][0-9]{0,18}\/done$/.test(path);
  const adminDoctors = role === 'ADMIN' && (
    (path === '/admin/doctors' && ['GET', 'POST'].includes(method)) ||
    (['GET', 'PATCH'].includes(method) && /^\/admin\/doctors\/[1-9][0-9]{0,18}$/.test(path)) ||
    (method === 'PATCH' && /^\/admin\/doctors\/[1-9][0-9]{0,18}\/status$/.test(path))
  );
  if (!doctorDone && !adminDoctors && (!routes || !Object.hasOwn(routes, path) || routes[path] !== method)) {
    throw new Error('Unknown protected staff API operation.');
  }

  return api.request({
    method,
    url: path,
    data,
    signal,
    ...((role === 'DOCTOR' || path === '/front-desk/visits/today') && { responseType: 'text' }),
    headers: { Authorization: `Bearer ${token}` },
  });
}
