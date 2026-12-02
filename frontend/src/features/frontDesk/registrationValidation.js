export const maxAge = 2_147_483_647;

// Match the backend's String.isBlank semantics, including its treatment of nonbreaking spaces.
const javaBlank = /^[\u0009-\u000d\u001c-\u0020\u1680\u2000-\u2006\u2008-\u200a\u2028\u2029\u205f\u3000]*$/;

export function validateRegistration(draft, selectedDoctor) {
  const errors = {};
  if (javaBlank.test(draft.patientName)) errors.patientName = 'Enter the patient name.';
  else if (draft.patientName.includes('\0')) errors.patientName = 'Remove the null character from the name.';

  if (!draft.age) errors.age = 'Enter the patient age.';
  else if (!/^-?\d+$/.test(draft.age) || Number(draft.age) < 0 || Number(draft.age) > maxAge) {
    errors.age = 'Enter a whole number from 0 to 2,147,483,647.';
  }

  if (javaBlank.test(draft.mobile)) errors.mobile = 'Enter the mobile number.';
  else if (draft.mobile.includes('\0')) errors.mobile = 'Remove the null character from the mobile number.';

  if (!selectedDoctor) errors.doctorId = 'Select a doctor from the directory.';
  return errors;
}
