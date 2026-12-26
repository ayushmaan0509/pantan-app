import { NavLink, Outlet } from 'react-router-dom';

import { AlertsProvider, useAlerts } from '@/alerts/AlertsProvider';
import type { AlertCounts } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { CountBadge, Icon } from '@/ui';

/** `count` picks the item's red badge from the alarm's counts (what's waiting now). */
type NavItem = { to: string; label: string; end?: boolean; count?: (c: AlertCounts) => number; countTitle?: string };

const SECTIONS: { title?: string; items: NavItem[] }[] = [
  {
    items: [
      { to: '/', label: 'Dashboard', end: true },
      { to: '/applications', label: 'Distributor applications', count: (c) => c.applications, countTitle: 'applications waiting' },
      { to: '/dealer-requests', label: 'Dealer requests', count: (c) => c.dealerRequests, countTitle: "new dealers waiting for Pantan's approval" },
      {
        to: '/approval-requests',
        label: 'Electrician requests',
        count: (c) => c.electricianRequests,
        countTitle: 'electricians waiting for their dealer',
      },
      { to: '/claims', label: 'Claims', count: (c) => c.claims, countTitle: 'open claims' },
      { to: '/disputes', label: 'Disputes', count: (c) => c.disputes, countTitle: 'open disputes' },
    ],
  },
  {
    title: 'Records',
    items: [
      { to: '/users', label: 'Users' },
      { to: '/transactions', label: 'Transactions' },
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
      { to: '/gifts', label: 'Gifts' },
      { to: '/content', label: 'Content' },
      { to: '/feature-switches', label: 'Feature switches' },
    ],
  },
];

/** Sidebar + page, with the new-request alarm. QR print sheets render outside this layout. */
export function Layout() {
  return (
    <AlertsProvider>
      <Shell />
    </AlertsProvider>
  );
}

function Shell() {
  const { email, signOut } = useAuth();
  const { counts } = useAlerts();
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
            {s.items.map((n) => {
              const count = counts && n.count ? n.count(counts) : 0;
              return (
                <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}>
                  <span>{n.label}</span>
                  <CountBadge count={count} title={`${count} ${n.countTitle ?? 'waiting'}`} />
                </NavLink>
              );
            })}
          </div>
        ))}
        <div className="sidebar-foot">
          <AlarmControls />
          <div className="sidebar-email">{email}</div>
          <button type="button" className="sidebar-btn sidebar-signout" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      </nav>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}

/** The alarm's sound switch and the browser-notification permission. */
function AlarmControls() {
  const { soundOn, setSoundOn, permission, askPermission } = useAlerts();
  return (
    <div className="sidebar-alerts">
      <button
        type="button"
        className={soundOn ? 'sidebar-btn sidebar-btn-on' : 'sidebar-btn'}
        onClick={() => setSoundOn(!soundOn)}
        title={soundOn ? 'A chime plays when a new request comes in. Click to mute.' : 'Muted. Click to play a chime for new requests.'}
      >
        <Icon name={soundOn ? 'sound' : 'soundOff'} />
        {soundOn ? 'Alert sound on' : 'Alert sound off'}
      </button>
      {permission === 'granted' ? (
        <button type="button" className="sidebar-btn sidebar-btn-on" disabled title="New requests also show as a notification when this tab isn't in front.">
          <Icon name="bell" />
          Desktop alerts on
        </button>
      ) : permission === 'default' ? (
        <button type="button" className="sidebar-btn sidebar-btn-warn" onClick={askPermission} title="Get a notification for new requests even when this tab isn't in front.">
          <Icon name="bell" />
          Turn on desktop alerts
        </button>
      ) : permission === 'denied' ? (
        <button
          type="button"
          className="sidebar-btn"
          disabled
          title="The browser is blocking notifications for this site. Allow them from the padlock beside the address, then reload."
        >
          <Icon name="ban" />
          Desktop alerts blocked
        </button>
      ) : null}
    </div>
  );
}
