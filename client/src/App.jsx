import { useCallback, useEffect, useState } from 'react';
import { AppCtx } from './ctx.js';
import { api } from './api.js';
import { useRoute } from './router.js';
import PortalAuth from './pages/PortalAuth.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Search from './pages/Search.jsx';
import Leads from './pages/Leads.jsx';
import Lead from './pages/Lead.jsx';
import Templates from './pages/Templates.jsx';
import Automation from './pages/Automation.jsx';
import Settings from './pages/Settings.jsx';

const Icon = ({ d }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);

export default function App() {
  const [me, setMe] = useState(null);
  const [error, setError] = useState('');
  const [navOpen, setNavOpen] = useState(false);
  const route = useRoute();

  const load = useCallback(() => {
    api.get('/me').then(setMe).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    load();
    const out = () => setMe((m) => (m ? { ...m, loggedIn: false, user: null } : m));
    window.addEventListener('lf-logged-out', out);
    return () => window.removeEventListener('lf-logged-out', out);
  }, [load]);

  useEffect(() => {
    setNavOpen(false);
  }, [route.path]);

  if (error) return <main><div className="flash err">Could not reach the server: {error}</div></main>;
  if (!me) return <main className="center muted">Loading workspace…</main>;
  if (!me.loggedIn) return <PortalAuth me={me} onDone={load} />;

  const logout = async () => {
    await api.post('/logout');
    load();
  };

  const p = route.path;
  let page;
  if (p.startsWith('/lead/')) page = <Lead id={p.slice(6)} key={p} />;
  else if (p === '/search') page = <Search query={route.query} />;
  else if (p === '/leads') page = <Leads mode="leads" query={route.query} />;
  else if (p === '/followups') page = <Leads mode="followups" query={route.query} />;
  else if (p === '/templates') page = <Templates query={route.query} />;
  else if (p === '/automation') page = <Automation />;
  else if (p === '/settings') page = <Settings onSaved={load} />;
  else page = <Dashboard />;

  const on = (paths) => (paths.some((x) => p === x || (x !== '/' && p.startsWith(x + '/'))) ? 'on' : '');
  const initials = (me.user?.name || 'LF')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  return (
    <AppCtx.Provider value={me}>
      <div className="shell">
        <aside className={`sidebar ${navOpen ? 'open' : ''}`}>
          <div className="brand-row">
            <div className="brand-mark">LF</div>
            <div className="brand-text">
              <strong>Lead Finder</strong>
              <span>{me.settings.companyName || me.user?.email}</span>
            </div>
          </div>

          <nav className="nav-list">
            <a href="#/" className={`nav-item ${on(['/'])}`}>
              <Icon d="M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z" />
              <span>Overview</span>
            </a>
            <a href="#/search" className={`nav-item ${on(['/search'])}`}>
              <Icon d="M21 21l-4.35-4.35M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16z" />
              <span>Discover leads</span>
            </a>
            <a href="#/leads" className={`nav-item ${on(['/leads', '/lead'])}`}>
              <Icon d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm14 10v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
              <span>Leads</span>
            </a>
            <a href="#/followups" className={`nav-item ${on(['/followups'])}`}>
              <Icon d="M12 8v4l3 3m6-3a9 9 0 1 1-18 0 9 9 0 0 1 18 0z" />
              <span>Follow-ups</span>
            </a>
            <a href="#/templates" className={`nav-item ${on(['/templates'])}`}>
              <Icon d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2zm18 2l-10 7L2 6" />
              <span>Templates</span>
            </a>
            <a href="#/automation" className={`nav-item ${on(['/automation'])}`}>
              <Icon d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
              <span>Automation</span>
            </a>
            <a href="#/settings" className={`nav-item ${on(['/settings'])}`}>
              <Icon d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm7.4-1.5a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
              <span>Settings</span>
            </a>
          </nav>

          <div className="sidebar-foot">
            <div className="user-chip">
              <div className="avatar">{initials}</div>
              <div className="user-meta">
                <strong>{me.user?.name}</strong>
                <span>{me.user?.email}</span>
              </div>
            </div>
            <button type="button" className="btn small" style={{ width: '100%' }} onClick={logout}>Log out</button>
          </div>
        </aside>

        <div className="content-col">
          <div className="mobile-bar">
            <strong>Lead Finder</strong>
            <button type="button" className="btn small" onClick={() => setNavOpen((v) => !v)}>
              {navOpen ? 'Close' : 'Menu'}
            </button>
          </div>
          {me.demo && (
            <div className="demo">
              Demo mode active: <a href="#/settings">add your Google Maps, Serper, or Apollo API keys in Settings</a> for live results.
            </div>
          )}
          <main>{page}</main>
        </div>
      </div>
    </AppCtx.Provider>
  );
}
