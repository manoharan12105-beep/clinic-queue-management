import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { staffWorkspaces } from './staffWorkspaces.js';

export function WorkspaceAccessDenied({ activeRole, requiredRole }) {
  const heading = useRef(null);
  const activeWorkspace = staffWorkspaces[activeRole];
  const requiredWorkspace = staffWorkspaces[requiredRole];

  useEffect(() => {
    heading.current?.focus();
  }, []);

  return (
    <section className="login-panel" aria-labelledby="workspace-access-heading">
      <h1 id="workspace-access-heading" ref={heading} tabIndex={-1}>
        {requiredWorkspace.label} access denied
      </h1>
      <p className="page-intro">This workspace requires a {requiredWorkspace.label} account.</p>
      <p className="login-alternate"><Link to={activeWorkspace.path}>Return to {activeWorkspace.label}</Link></p>
    </section>
  );
}
