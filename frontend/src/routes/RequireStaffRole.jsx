import { Navigate, Outlet } from 'react-router-dom';
import { staffWorkspaces } from '../features/auth/staffWorkspaces.js';
import { useAuth } from '../features/auth/useAuth.js';
import { WorkspaceAccessDenied } from '../features/auth/WorkspaceAccessDenied.jsx';

export function RequireStaffRole({ requiredRole }) {
  const { role } = useAuth();
  if (!role) return <Navigate to={staffWorkspaces[requiredRole].loginPath} replace />;
  if (role !== requiredRole) {
    return <WorkspaceAccessDenied activeRole={role} requiredRole={requiredRole} />;
  }
  return <Outlet />;
}
