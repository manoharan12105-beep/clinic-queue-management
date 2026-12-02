import { Navigate } from 'react-router-dom';
import { staffWorkspaces } from '../features/auth/staffWorkspaces.js';
import { useAuth } from '../features/auth/useAuth.js';
import { RequireStaffRole } from './RequireStaffRole.jsx';

export function SessionRedirect() {
  const { role } = useAuth();
  return <Navigate to={staffWorkspaces[role]?.path || '/login'} replace />;
}

export function RequireFrontDesk() {
  return <RequireStaffRole requiredRole="FRONT_DESK" />;
}
