import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../features/auth/useAuth.js';

export function SessionRedirect() {
  const { role } = useAuth();
  return <Navigate to={role === 'FRONT_DESK' ? '/front-desk' : '/login'} replace />;
}

export function RequireFrontDesk() {
  const { role } = useAuth();
  return role === 'FRONT_DESK' ? <Outlet /> : <Navigate to="/login" replace />;
}
