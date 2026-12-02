import { Link, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../features/auth/useAuth.js';

export function AppLayout() {
  const { role, signOut } = useAuth();
  const navigate = useNavigate();
  const isFrontDesk = role === 'FRONT_DESK';

  function handleSignOut() {
    signOut();
    navigate('/login', { replace: true });
  }

  return (
    <>
      <header className="site-header">
        <div className="container header-content">
          <Link className="wordmark" to={isFrontDesk ? '/front-desk' : '/login'}>
            Clinic Queue
          </Link>
          {isFrontDesk && (
            <div className="header-actions">
              <span className="role-label">Front Desk</span>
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
