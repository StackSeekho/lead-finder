import { useCallback, useEffect, useRef, useState } from 'react';
import { AppCtx } from './ctx.js';
import { api } from './api.js';
import { useRoute } from './router.js';
import PortalAuth from './pages/PortalAuth.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Search from './pages/Search.jsx';
import Leads from './pages/Leads.jsx';
import Followups from './pages/Followups.jsx';
import Lead from './pages/Lead.jsx';
import Templates from './pages/Templates.jsx';
import Automation from './pages/Automation.jsx';
import Outreach from './pages/Outreach.jsx';
import Inbox from './pages/Inbox.jsx';
import Pipeline from './pages/Pipeline.jsx';
import Analytics from './pages/Analytics.jsx';
import Import from './pages/Import.jsx';
import Admin from './pages/Admin.jsx';
import Teams from './pages/Teams.jsx';
import Settings from './pages/Settings.jsx';
import { Privacy, Refunds, Terms } from './pages/public/Legal.jsx';

const Icon = ({ d }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);

export default function App() {
  const [me, setMe] = useState(null);
  const [error, setError] = useState('');
  const [navOpen, setNavOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const profileRef = useRef(null);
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
    setProfileOpen(false);
  }, [route.path, route.query?.tab]);

  useEffect(() => {
    const t = me?.user?.theme || localStorage.getItem('lf_theme') || 'purple';
    document.documentElement.dataset.theme = t;
    if (me?.user?.theme) localStorage.setItem('lf_theme', me.user.theme);
  }, [me?.user?.theme]);

  useEffect(() => {
    if (!profileOpen) return;
    const onDoc = (e) => {
      if (profileRef.current && !profileRef.current.contains(e.target)) setProfileOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [profileOpen]);

  // Unread WhatsApp replies for the menu badge. The Inbox page reports changes itself through 'lf-unread'.
  const perm = me?.permissions || [];
  const seesInbox = Boolean(me?.loggedIn) && (perm.includes('*') || perm.includes('inbox'));
  useEffect(() => {
    if (!seesInbox) return undefined;
    const check = () => { if (!document.hidden) api.get('/inbox/unread').then((r) => setUnread(r.unread)).catch(() => {}); };
    const on = (e) => setUnread(e.detail);
    check();
    const t = setInterval(check, 30000);
    window.addEventListener('lf-unread', on);
    return () => { clearInterval(t); window.removeEventListener('lf-unread', on); };
  }, [seesInbox]);

  if (error) return <main><div className="flash err">Could not reach the server: {error}</div></main>;
  if (!me) return <main className="center muted">Loading workspace…</main>;
  if (!me.loggedIn) return <PortalAuth me={me} onDone={load} />;

  const logout = async () => {
    await api.post('/logout');
    load();
  };

  const perms = me.permissions || ['*'];
  const can = (mod) => perms.includes('*') || perms.includes(mod);
  const denied = (label) => (
    <div className="card" style={{ maxWidth: 460, margin: '40px auto', textAlign: 'center', padding: '32px 24px' }}>
      <h2 style={{ marginBottom: 8 }}>Access Restricted</h2>
      <p className="muted small" style={{ marginBottom: 16 }}>
        Your role (<strong>{me.roleName || 'Member'}</strong>) does not have permission to access <strong>{label}</strong>. Ask your workspace owner to update your role permissions.
      </p>
      <a className="btn primary small" href="#/">Back to Overview</a>
    </div>
  );

  const p = route.path;
  let page;
  if (p.startsWith('/lead/')) page = can('leads') ? <Lead id={p.slice(6)} key={p} /> : denied('Leads');
  else if (p === '/search') page = can('search') ? <Search query={route.query} /> : denied('Discover Leads');
  else if (p === '/leads') page = can('leads') ? <Leads mode="leads" query={route.query} /> : denied('Leads');
  else if (p === '/inbox') page = can('inbox') ? <Inbox query={route.query} /> : denied('Inbox');
  else if (p === '/followups') page = can('followups') ? <Followups query={route.query} /> : denied('Follow-ups');
  else if (p === '/templates') page = can('templates') ? <Templates query={route.query} /> : denied('Templates');
  else if (p === '/automation') page = can('automation') ? <Automation /> : denied('Automation');
  else if (p === '/outreach') page = can('outreach') ? <Outreach /> : denied('Outreach');
  else if (p === '/pipeline') page = can('pipeline') ? <Pipeline /> : denied('Pipeline');
  else if (p === '/analytics') page = can('analytics') ? <Analytics /> : denied('Analytics');
  else if (p === '/import') page = can('leads') ? <Import /> : denied('Import');
  else if (p === '/teams') page = can('teams') ? <Teams /> : denied('Teams & Permissions');
  else if (p === '/admin' && me.isAdmin) page = <Admin />;
  else if (p === '/settings') page = (route.query?.tab === 'profile' || can('settings')) ? <Settings query={route.query} onSaved={load} /> : denied('Settings');
  else if (p === '/terms') page = <Terms />;
  else if (p === '/privacy') page = <Privacy />;
  else if (p === '/refunds') page = <Refunds />;
  else page = can('overview') ? <Dashboard /> : denied('Overview');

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
            {can('overview') && (
              <a href="#/" className={`nav-item ${on(['/'])}`}>
                <Icon d="M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z" />
                <span>Overview</span>
              </a>
            )}
            {can('search') && (
              <a href="#/search" className={`nav-item ${on(['/search'])}`}>
                <Icon d="M21 21l-4.35-4.35M11 19a8 8 0 1 1 0-16 8 8 0 0 1 0 16z" />
                <span>Discover leads</span>
              </a>
            )}
            {can('leads') && (
              <a href="#/leads" className={`nav-item ${on(['/leads', '/lead'])}`}>
                <Icon d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm14 10v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
                <span>Leads</span>
                {me.counts?.leads > 0 && <span className="nav-badge">{me.counts.leads}</span>}
              </a>
            )}
            {can('inbox') && (
              <a href="#/inbox" className={`nav-item ${on(['/inbox'])}`}>
                <Icon d="M21 11.5a8.4 8.4 0 0 1-8.5 8.5 8.6 8.6 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8A8.5 8.5 0 0 1 12.5 3 8.4 8.4 0 0 1 21 11.5z" />
                <span>Inbox</span>
                {unread > 0 && <span className="nav-badge" aria-label={`${unread} unread`}>{unread}</span>}
              </a>
            )}
            {can('pipeline') && (
              <a href="#/pipeline" className={`nav-item ${on(['/pipeline'])}`}>
                <Icon d="M3 3h5v18H3zM10 3h5v12h-5zM17 3h4v8h-4z" />
                <span>Pipeline</span>
              </a>
            )}
            {can('followups') && (
              <a href="#/followups" className={`nav-item ${on(['/followups'])}`}>
                <Icon d="M12 8v4l3 3m6-3a9 9 0 1 1-18 0 9 9 0 0 1 18 0z" />
                <span>Follow-ups</span>
              </a>
            )}
            {can('templates') && (
              <a href="#/templates" className={`nav-item ${on(['/templates'])}`}>
                <Icon d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2zm18 2l-10 7L2 6" />
                <span>Templates</span>
              </a>
            )}
            {can('automation') && (
              <a href="#/automation" className={`nav-item ${on(['/automation'])}`}>
                <Icon d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
                <span>Automation</span>
              </a>
            )}
            {can('outreach') && (
              <a href="#/outreach" className={`nav-item ${on(['/outreach'])}`}>
                <Icon d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" />
                <span>Outreach</span>
              </a>
            )}
            {can('analytics') && (
              <a href="#/analytics" className={`nav-item ${on(['/analytics'])}`}>
                <Icon d="M3 3v18h18M7 15l4-4 3 3 5-6" />
                <span>Analytics</span>
              </a>
            )}
            {can('teams') && (
              <a href="#/teams" className={`nav-item ${on(['/teams'])}`}>
                <Icon d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8m13 10v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
                <span>Teams</span>
              </a>
            )}
            {me.isAdmin && (
              <a href="#/admin" className={`nav-item ${on(['/admin'])}`}>
                <Icon d="M12 2l8 4v6c0 5-3.5 9-8 10-4.5-1-8-5-8-10V6l8-4z" />
                <span>Admin</span>
              </a>
            )}
            {can('settings') && (
              <a href="#/settings" className={`nav-item ${on(['/settings'])}`}>
                <Icon d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm7.4-1.5a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                <span>Settings</span>
              </a>
            )}
          </nav>

          <div className="sidebar-foot">
            <div className="user-chip">
              <div className="avatar">
                {me.user?.avatar_url ? <img src={me.user.avatar_url} alt={me.user?.name || 'Profile'} /> : initials}
              </div>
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
          <div className="topbar">
            <div className="topbar-meta">
              <span className="topbar-pill">{me.industries?.find((i) => i.id === me.settings.industry)?.name || 'Workspace'}</span>
              <span>Target: <strong>{me.settings.defaultBusinessType}</strong> · {me.settings.defaultCity}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <a className="icon-btn" href="#/leads" title="Search leads">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" /></svg>
              </a>
              <a className="icon-btn" href="#/followups" title="Follow-ups due">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" /></svg>
                {me.counts?.followups > 0 && <span className="bell-dot">{me.counts.followups}</span>}
              </a>
              <a className="btn small primary" href="#/lead/new">+ Add Lead</a>
              <div className="profile-menu" ref={profileRef}>
                <button
                  type="button"
                  className="profile-trigger"
                  onClick={() => setProfileOpen((v) => !v)}
                  aria-expanded={profileOpen}
                  aria-haspopup="menu"
                  title={me.user?.name || 'Account'}
                >
                  <div className="avatar">
                    {me.user?.avatar_url ? <img src={me.user.avatar_url} alt={me.user?.name || 'Profile'} /> : initials}
                  </div>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </button>
                {profileOpen && (
                  <div className="profile-dropdown" role="menu">
                    <div className="profile-dd-head">
                      <div className="avatar">
                        {me.user?.avatar_url ? <img src={me.user.avatar_url} alt={me.user?.name || 'Profile'} /> : initials}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div className="profile-dd-name">{me.user?.name}</div>
                        <div className="profile-dd-email">{me.user?.email}</div>
                      </div>
                    </div>
                    <a href="#/settings?tab=profile" className="profile-dd-item" role="menuitem" onClick={() => setProfileOpen(false)}>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" />
                      </svg>
                      Profile
                    </a>
                    <a href="#/settings" className="profile-dd-item" role="menuitem" onClick={() => setProfileOpen(false)}>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <circle cx="12" cy="12" r="3" />
                        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.02 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                      </svg>
                      Settings
                    </a>
                    <div className="profile-dd-sep" />
                    <button type="button" className="profile-dd-item danger" role="menuitem" onClick={logout}>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" />
                      </svg>
                      Log out
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
          {me.demo && (
            <div className="demo">
              Lead search is off: <a href="#/settings?tab=keys">add your Google Maps, Serper, or Apollo API keys in Settings</a> to find real leads.
            </div>
          )}
          <main>{page}</main>
        </div>
      </div>
    </AppCtx.Provider>
  );
}
