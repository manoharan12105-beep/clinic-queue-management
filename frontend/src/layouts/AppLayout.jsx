import { Link, Outlet } from 'react-router-dom';

export function AppLayout() {
  return (
    <>
      <header className="site-header">
        <div className="container">
          <Link className="wordmark" to="/">Clinic Queue</Link>
        </div>
      </header>
      <main className="container main-content">
        <Outlet />
      </main>
    </>
  );
}
