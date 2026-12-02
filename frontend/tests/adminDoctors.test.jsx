// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AuthProvider } from '../src/features/auth/AuthProvider.jsx';
import { routes } from '../src/routes/router.jsx';
import { api } from '../src/services/api.js';

const original = api.defaults.adapter;
const login = { login: 'synthetic-admin', password: 'synthetic-admin-password' };
const doctor = { doctorId: '41', displayLabel: 'Synthetic Doctor', login: 'synthetic-doctor', active: true };
let adapter;
let router;

beforeEach(() => {
  adapter = vi.fn();
  api.defaults.adapter = adapter;
});

afterEach(() => {
  cleanup();
  router?.dispose();
  api.defaults.adapter = original;
});

function open(path) {
  router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<AuthProvider><RouterProvider router={router} /></AuthProvider>);
}

function reply(data, status = 200) {
  adapter.mockResolvedValueOnce({ data, status });
}

function loginResponse(role) {
  return { accessToken: 'synthetic-token', tokenType: 'Bearer', expiresIn: 900, role };
}

function signIn() {
  fireEvent.change(screen.getByLabelText('Staff login'), { target: { value: login.login } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: login.password } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
}

it('redirects anonymous visitors and denies a mismatched staff role', async () => {
  open('/admin/doctors');
  await screen.findByRole('heading', { name: 'Admin sign-in' });
  reply(loginResponse('DOCTOR'));
  signIn();
  expect((await screen.findByRole('alert')).textContent).toMatch(/Admin access denied/);
  expect(adapter).toHaveBeenCalledTimes(1);
  expect(router.state.location.pathname).toBe('/admin/login');
});

it('signs in and creates a doctor using the protected API', async () => {
  reply(loginResponse('ADMIN'));
  reply([]);
  open('/admin/login');
  signIn();
  await screen.findByText('No doctors have been added.');
  fireEvent.click(screen.getByRole('button', { name: 'Add doctor' }));
  fireEvent.change(screen.getByLabelText('Display label'), { target: { value: doctor.displayLabel } });
  fireEvent.change(screen.getByLabelText('Doctor login'), { target: { value: doctor.login } });
  fireEvent.change(screen.getByLabelText('Initial password'), { target: { value: 'synthetic-initial-password' } });
  reply(doctor, 201);
  fireEvent.click(screen.getByRole('button', { name: 'Create doctor' }));
  expect(await screen.findByText('Doctor added.')).toBeTruthy();
  const [request] = adapter.mock.calls[2];
  expect(request.url).toBe('/admin/doctors');
  expect(request.method).toBe('post');
  expect(request.headers.get('Authorization')).toBe('Bearer synthetic-token');
  expect(JSON.parse(request.data)).toEqual({ displayLabel: doctor.displayLabel, login: doctor.login, password: 'synthetic-initial-password' });
  expect(screen.queryByLabelText('Initial password')).toBeNull();
});

it('loads details, edits the label, and explains blocked deactivation', async () => {
  reply(loginResponse('ADMIN'));
  reply([doctor]);
  open('/admin/login');
  signIn();
  const details = await screen.findByRole('button', { name: /View Synthetic Doctor/ });
  reply(doctor);
  fireEvent.click(details);
  await screen.findByLabelText('Display label');
  fireEvent.change(screen.getByLabelText('Display label'), { target: { value: 'Updated doctor' } });
  reply({ ...doctor, displayLabel: 'Updated doctor' });
  fireEvent.click(screen.getByRole('button', { name: 'Save display label' }));
  expect(await screen.findByText('Display label saved.')).toBeTruthy();
  adapter.mockRejectedValueOnce({ response: { status: 409, data: { code: 'DOCTOR_HAS_UNFINISHED_VISITS' } } });
  fireEvent.click(screen.getByRole('button', { name: 'Deactivate doctor' }));
  expect((await screen.findByRole('alert')).textContent).toMatch(/waiting or called visits/);
  expect(screen.getByRole('button', { name: 'Deactivate doctor' })).toBeTruthy();
  reply({ ...doctor, displayLabel: 'Updated doctor', active: false });
  fireEvent.click(screen.getByRole('button', { name: 'Deactivate doctor' }));
  expect(await screen.findByRole('button', { name: 'Activate doctor' })).toBeTruthy();
});
