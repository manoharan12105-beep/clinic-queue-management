export const listDoctors = (request, signal) => request('GET', '/admin/doctors', { signal });
export const createDoctor = (request, data) => request('POST', '/admin/doctors', { data });
export const getDoctor = (request, id) => request('GET', `/admin/doctors/${id}`);
export const renameDoctor = (request, id, displayLabel) => request('PATCH', `/admin/doctors/${id}`, { data: { displayLabel } });
export const setDoctorStatus = (request, id, active) => request('PATCH', `/admin/doctors/${id}/status`, { data: { active } });
