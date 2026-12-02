import axios from 'axios';

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL ||
    (import.meta.env.DEV ? 'http://127.0.0.1:8080/api' : '/api'),
  timeout: 5000,
});

const frontDeskRoutes = {
  '/front-desk/doctors': 'GET',
  '/front-desk/visits': 'POST',
  '/front-desk/visits/today': 'GET',
};

export function requestWithStaffToken(method, path, token, { data, signal }) {
  if (!Object.hasOwn(frontDeskRoutes, path) || frontDeskRoutes[path] !== method) {
    throw new Error('Unknown Front Desk API operation.');
  }

  return api.request({
    method,
    url: path,
    data,
    signal,
    headers: { Authorization: `Bearer ${token}` },
  });
}
