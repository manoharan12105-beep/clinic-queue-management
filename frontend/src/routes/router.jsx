import { AppLayout } from '../layouts/AppLayout.jsx';
import { AdminDoctorsPage } from '../pages/AdminDoctorsPage.jsx';
import { DoctorDashboardPage } from '../pages/DoctorDashboardPage.jsx';
import { FrontDeskPage } from '../pages/FrontDeskPage.jsx';
import { LoginPage } from '../pages/LoginPage.jsx';
import { NotFoundPage } from '../pages/NotFoundPage.jsx';
import { PublicDisplayPage } from '../pages/PublicDisplayPage.jsx';
import { RequireFrontDesk, SessionRedirect } from './RequireFrontDesk.jsx';
import { RequireStaffRole } from './RequireStaffRole.jsx';

export const routes = [
  { path: '/display', element: <PublicDisplayPage /> },
  {
    element: <AppLayout />,
    children: [
      { index: true, element: <SessionRedirect /> },
      { path: 'login', element: <LoginPage key="FRONT_DESK" /> },
      { path: 'doctor/login', element: <LoginPage key="DOCTOR" expectedRole="DOCTOR" /> },
      { path: 'admin/login', element: <LoginPage key="ADMIN" expectedRole="ADMIN" /> },
      {
        element: <RequireStaffRole requiredRole="ADMIN" />,
        children: [{ path: 'admin/doctors', element: <AdminDoctorsPage /> }],
      },
      {
        element: <RequireFrontDesk />,
        children: [{ path: 'front-desk', element: <FrontDeskPage /> }],
      },
      {
        element: <RequireStaffRole requiredRole="DOCTOR" />,
        children: [{ path: 'doctor', element: <DoctorDashboardPage /> }],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
