import { api } from './api.js';

export async function loginStaff(login, password, signal) {
  const { data } = await api.post('/auth/login', { login, password }, { signal });
  return data;
}
