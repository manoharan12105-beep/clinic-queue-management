import { AppLayout } from '../layouts/AppLayout.jsx';
import { FrontDeskPage } from '../pages/FrontDeskPage.jsx';
import { LoginPage } from '../pages/LoginPage.jsx';
import { NotFoundPage } from '../pages/NotFoundPage.jsx';
import { RequireFrontDesk, SessionRedirect } from './RequireFrontDesk.jsx';

export const routes = [
  {
    element: <AppLayout />,
    children: [
      { index: true, element: <SessionRedirect /> },
      { path: 'login', element: <LoginPage /> },
      {
        element: <RequireFrontDesk />,
        children: [{ path: 'front-desk', element: <FrontDeskPage /> }],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
