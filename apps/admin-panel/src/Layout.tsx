import { NavLink, Outlet } from 'react-router-dom';

import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/ui';

type NavItem = { to: string; label: string; end?: boolean };

const SECTIONS: { title?: string; items: NavItem[] }[] = [
  {
    items: [
      { to: '/', label: 'Dashboard', end: true },
      { to: '/applications', label: 'Distributor applications' },
      { to: '/electrician-requests', label: 'Electrician requests' },
      { to: '/claims', label: 'Claims' },
      { to: '/disputes', label: 'Disputes' },
      { to: '/users', label: 'Users' },
      { to: '/qr-batches', label: 'QR batches' },
      { to: '/activity', label: 'Activity log' },
    ],
  },
  {
    title: 'App customisation',
    items: [
      { to: '/banners', label: 'Home banners' },
      { to: '/pdfs', label: 'PDFs & brochures' },
      { to: '/products', label: 'Catalogue & points' },
      { to: '/feature-switches', label: 'Feature switches' },
    ],
  },
];

/** Sidebar + page. QR print sheets render outside this layout. */
export function Layout() {
  const { email, signOut } = useAuth();
  return (
    <div className="shell">
      <nav className="sidebar no-print">
        <div className="brand">
          <span className="brand-mark">P</span>
          Pantan Admin
        </div>
        {SECTIONS.map((s) => (
          <div key={s.title ?? 'main'} className="nav-section">
            {s.title ? <div className="nav-heading">{s.title}</div> : null}
            {s.items.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}>
                {n.label}
              </NavLink>
            ))}
          </div>
        ))}
        <div className="sidebar-foot">
          <div style={{ marginBottom: 8 }}>{email}</div>
          <Button small variant="ghost" onClick={() => void signOut()}>
            <span style={{ color: '#fff' }}>Sign out</span>
          </Button>
        </div>
      </nav>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
