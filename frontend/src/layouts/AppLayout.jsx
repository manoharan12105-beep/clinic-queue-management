import { Link, Outlet, useNavigate } from 'react-router-dom';
import { staffWorkspaces } from '../features/auth/staffWorkspaces.js';
import { useAuth } from '../features/auth/useAuth.js';

export function AppLayout() {
  const { role, signOut } = useAuth();
  const navigate = useNavigate();
  const workspace = staffWorkspaces[role];

  function handleSignOut() {
    signOut();
    navigate(workspace.loginPath, { replace: true });
  }

  return (
    <>
      <header className="site-header">
        <div className="container header-content">
          <Link className="wordmark" to={workspace?.path || '/login'}>
            Clinic Queue
          </Link>
          {workspace && (
            <div className="header-actions">
              <span className="role-label">{workspace.label}</span>
              <button className="button-secondary" type="button" onClick={handleSignOut}>
                Sign out
              </button>
            </div>
          )}
        </div>
      </header>
      <main className="container main-content">
        <Outlet />
      </main>
    </>
  );
}
