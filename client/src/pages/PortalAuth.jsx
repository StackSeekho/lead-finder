import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { SearchSelect } from '../shared.jsx';

const resetToken = () => (/^#\/reset\?token=([a-f0-9]{64})/.exec(window.location.hash) || [])[1] || '';

function getAuthView() {
  const h = window.location.hash || '';
  if (h.startsWith('#/reset?token=')) return 'reset';
  if (h.startsWith('#/login')) return 'login';
  if (h.startsWith('#/register') || h.startsWith('#/signup')) return 'register';
  if (h.startsWith('#/forgot')) return 'forgot';
  return 'home';
}

const FEATURES = [
  {
    title: 'Multi-Source Lead Discovery',
    desc: 'Find business leads from Google Maps, IndiaMART, TradeIndia, Justdial and LinkedIn.',
    bg: '#f3e8ff',
    color: '#7c3aed',
    icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" /></svg>,
  },
  {
    title: 'Auto-Pilot Lead Generation',
    desc: 'Automate lead discovery, data enrichment and lead saving on a schedule.',
    bg: '#ede9fe',
    color: '#6d28d9',
    icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></svg>,
  },
  {
    title: 'WhatsApp & Email Outreach',
    desc: 'Send personalized messages, follow-ups and nurture leads automatically.',
    bg: '#dcfce7',
    color: '#16a34a',
    icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></svg>,
  },
  {
    title: 'Sales Pipeline & Follow-ups',
    desc: 'Manage leads in a visual pipeline and never miss a follow-up.',
    bg: '#f3e8ff',
    color: '#7c3aed',
    icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="5" height="18" rx="1" /><rect x="10" y="3" width="5" height="12" rx="1" /><rect x="17" y="3" width="4" height="8" rx="1" /></svg>,
  },
  {
    title: 'Analytics & Reports',
    desc: 'Track performance, reply rates and conversions to grow faster.',
    bg: '#dbeafe',
    color: '#2563eb',
    icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="20" x2="18" y2="10" /><line x1="12" y1="20" x2="12" y2="4" /><line x1="6" y1="20" x2="6" y2="14" /></svg>,
  },
  {
    title: 'Team & Workspace',
    desc: 'Work with your team, set roles and permissions, and manage access with ease.',
    bg: '#ede9fe',
    color: '#6d28d9',
    icon: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>,
  },
];

const STEPS = [
  { n: 1, title: 'Set Your Target', desc: 'Choose industry, city and lead sources.', icon: <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" /></svg> },
  { n: 2, title: 'Discover Leads', desc: 'Automatically find and enrich qualified leads.', icon: <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" /></svg> },
  { n: 3, title: 'Send Outreach', desc: 'Reach out via WhatsApp and email with templates.', icon: <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" /></svg> },
  { n: 4, title: 'Track & Convert', desc: 'Manage, follow up and turn leads into business.', icon: <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="20" x2="18" y2="10" /><line x1="12" y1="20" x2="12" y2="4" /><line x1="6" y1="20" x2="6" y2="14" /></svg> },
];

export default function PortalAuth({ me, onDone }) {
  const [view, setView] = useState(getAuthView);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [remember, setRemember] = useState(true);
  const [agree, setAgree] = useState(true);

  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [industry, setIndustry] = useState(me.industries?.[0]?.id || 'real-estate');
  const [businessType, setBusinessType] = useState(me.industries?.[0]?.defaultType || 'real estate agent');
  const [targetCity, setTargetCity] = useState(me.settings?.defaultCity || 'Gurgaon');
  const [newsEmail, setNewsEmail] = useState('');
  const [newsMsg, setNewsMsg] = useState('');

  useEffect(() => {
    const onHash = () => {
      setView(getAuthView());
      setError('');
      setNotice('');
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const goView = (next) => {
    setError('');
    setNotice('');
    window.location.hash = next === 'home' ? '#/' : `#/${next}`;
  };

  const scrollTo = (id) => (e) => {
    e.preventDefault();
    if (view !== 'home') {
      window.location.hash = '#/';
      setTimeout(() => {
        if (id === 'top') window.scrollTo({ top: 0, behavior: 'smooth' });
        else document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
      return;
    }
    if (id === 'top') window.scrollTo({ top: 0, behavior: 'smooth' });
    else document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  };

  const onIndustryChange = (id) => {
    setIndustry(id);
    const found = me.industries?.find((i) => i.id === id);
    if (found) setBusinessType(found.defaultType);
  };

  const selectedIndustry = me.industries?.find((i) => i.id === industry);
  const typeOptions = selectedIndustry?.types || me.businessTypes || [];
  const otherTypes = (me.businessTypes || []).filter((t) => !typeOptions.includes(t));
  const cityOptions = me.cities || [];

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (view === 'login') {
        await api.post('/login', { email, password });
      } else {
        await api.post('/signup', {
          name,
          email,
          phone,
          password,
          company_name: companyName,
          industry,
          business_type: businessType,
          target_city: targetCity,
        });
      }
      window.location.hash = '#/';
      onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const forgot = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api.post('/forgot', { email });
      setNotice(r.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const reset = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api.post('/reset', { token: resetToken(), password });
      window.history.replaceState(null, '', '#/login');
      setPassword('');
      setNotice(r.message);
      setView('login');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const eyeIcon = (
    <button type="button" className="lp-pw-eye" onClick={() => setShowPw((v) => !v)} aria-label={showPw ? 'Hide password' : 'Show password'}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {showPw ? (
          <>
            <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
            <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
            <line x1="1" y1="1" x2="23" y2="23" />
          </>
        ) : (
          <>
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
            <circle cx="12" cy="12" r="3" />
          </>
        )}
      </svg>
    </button>
  );

  return (
    <div className="lp-page">
      <header className="lp-nav">
        <div className="lp-nav-inner">
          <a href="#/" onClick={scrollTo('top')} className="brand-row" style={{ border: 0, padding: 0, margin: 0, textDecoration: 'none' }}>
            <div className="brand-mark" style={{ background: 'linear-gradient(135deg, #7c3aed, #5b21b6)' }}>LF</div>
            <div className="brand-text">
              <strong style={{ color: '#0f172a', fontSize: 16 }}>Lead Finder</strong>
            </div>
          </a>

          <nav className="lp-links" aria-label="Primary">
            <a href="#top" className={view === 'home' ? 'on' : ''} onClick={scrollTo('top')}>Home</a>
            <a href="#features" onClick={scrollTo('features')}>Features</a>
            <a href="#industries" onClick={scrollTo('industries')}>Solutions</a>
            <a href="#pricing" onClick={scrollTo('pricing')}>Pricing</a>
            <a href="#features" onClick={scrollTo('features')}>Integrations</a>
            <a href="#how-it-works" onClick={scrollTo('how-it-works')}>How It Works</a>
          </nav>

          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" className="btn small" onClick={() => goView('login')}>Sign in</button>
            <button type="button" className="btn small primary" style={{ background: 'linear-gradient(135deg, #7c3aed, #6d28d9)', borderColor: '#6d28d9' }} onClick={() => goView('register')}>Create Workspace</button>
          </div>
        </div>
      </header>

      {view === 'login' && (
        <section className="lp-auth-shell">
          <div className="lp-auth-head">
            <span className="lp-sec-pill">Welcome Back</span>
            <h1>Sign in to Lead Finder</h1>
            <p>Access your workspace and continue discovering and converting business leads.</p>
          </div>

          <div className="lp-auth-card">
            {error && <div className="flash err">{error}</div>}
            {notice && <div className="flash">{notice}</div>}
            <form onSubmit={submit}>
              <label>Work email
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="you@company.com" autoComplete="email" />
              </label>
              <label>Password
                <div className="lp-pw-wrap">
                  <input type={showPw ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} required placeholder="Enter your password" autoComplete="current-password" />
                  {eyeIcon}
                </div>
              </label>
              <div className="lp-auth-row">
                <label className="check" style={{ margin: 0 }}>
                  <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                  Remember me
                </label>
                <a href="#/forgot" onClick={(e) => { e.preventDefault(); goView('forgot'); }} style={{ fontWeight: 600 }}>Forgot password?</a>
              </div>
              <button className="btn primary" style={{ width: '100%', padding: '11px 18px', background: 'linear-gradient(135deg, #7c3aed, #6d28d9)', borderColor: '#6d28d9' }} disabled={busy}>
                {busy ? 'Signing in…' : 'Sign In →'}
              </button>
            </form>
            <div className="lp-auth-switch">
              Don't have an account? <a href="#/register" onClick={(e) => { e.preventDefault(); goView('register'); }}>Create Workspace</a>
            </div>
          </div>
        </section>
      )}

      {view === 'register' && (
        <section className="lp-auth-shell">
          <div className="lp-auth-head">
            <span className="lp-sec-pill">Get Started</span>
            <h1>Create Your Workspace</h1>
            <p>Set up your workspace in minutes and start finding qualified business leads.</p>
          </div>

          <div className="lp-auth-card">
            {error && <div className="flash err">{error}</div>}
            {notice && <div className="flash">{notice}</div>}
            <form onSubmit={submit}>
              <div className="two">
                <label>Full name
                  <input value={name} onChange={(e) => setName(e.target.value)} required placeholder="Enter your full name" />
                </label>
                <label>Company / Workspace name
                  <input value={companyName} onChange={(e) => setCompanyName(e.target.value)} placeholder="e.g. Acme Solutions" />
                </label>
              </div>
              <div className="two">
                <label>Work email
                  <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="you@company.com" autoComplete="email" />
                </label>
                <label>Phone number
                  <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required placeholder="+91 98765 43210" autoComplete="tel" />
                </label>
              </div>
              <label>Password
                <div className="lp-pw-wrap">
                  <input type={showPw ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} placeholder="Create a password (at least 8 characters)" autoComplete="new-password" />
                  {eyeIcon}
                </div>
              </label>
              <label>Your industry
                <SearchSelect
                  value={industry}
                  onChange={onIndustryChange}
                  options={(me.industries || []).map((ind) => ({ value: ind.id, label: ind.name }))}
                />
              </label>
              <div className="two">
                <label>Target business / buyer
                  <SearchSelect
                    value={businessType}
                    onChange={setBusinessType}
                    groups={[
                      { label: selectedIndustry?.name || 'Recommended', options: typeOptions },
                      { label: 'All industries', options: otherTypes },
                    ]}
                    allowCustom
                  />
                </label>
                <label>Target city
                  <SearchSelect value={targetCity} onChange={setTargetCity} options={cityOptions} allowCustom />
                </label>
              </div>
              <label className="check" style={{ margin: '6px 0 14px', fontSize: 12.5 }}>
                <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} required />
                I agree to the <a href="#footer" onClick={scrollTo('footer')}>Terms of Service</a> and <a href="#footer" onClick={scrollTo('footer')}>Privacy Policy</a>
              </label>
              <button className="btn primary" style={{ width: '100%', padding: '11px 18px', background: 'linear-gradient(135deg, #7c3aed, #6d28d9)', borderColor: '#6d28d9' }} disabled={busy || !agree}>
                {busy ? 'Creating workspace…' : 'Create Workspace →'}
              </button>
            </form>
            <div className="lp-auth-switch">
              Already have an account? <a href="#/login" onClick={(e) => { e.preventDefault(); goView('login'); }}>Sign In</a>
            </div>
          </div>
        </section>
      )}

      {view === 'forgot' && (
        <section className="lp-auth-shell">
          <div className="lp-auth-head">
            <span className="lp-sec-pill">Reset Password</span>
            <h1>Forgot your password?</h1>
            <p>Enter your account email and we'll send you a reset link.</p>
          </div>
          <div className="lp-auth-card">
            {error && <div className="flash err">{error}</div>}
            {notice && <div className="flash">{notice}</div>}
            <form onSubmit={forgot}>
              <label>Work email
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" placeholder="you@company.com" />
              </label>
              <button className="btn primary" style={{ width: '100%', marginTop: 6, background: 'linear-gradient(135deg, #7c3aed, #6d28d9)', borderColor: '#6d28d9' }} disabled={busy}>
                {busy ? 'Sending…' : 'Send Reset Link'}
              </button>
            </form>
            <div className="lp-auth-switch">
              <a href="#/login" onClick={(e) => { e.preventDefault(); goView('login'); }}>&larr; Back to Sign In</a>
            </div>
          </div>
        </section>
      )}

      {view === 'reset' && (
        <section className="lp-auth-shell">
          <div className="lp-auth-head">
            <span className="lp-sec-pill">Security</span>
            <h1>Set a new password</h1>
            <p>Choose a strong password of at least 8 characters for your account.</p>
          </div>
          <div className="lp-auth-card">
            {error && <div className="flash err">{error}</div>}
            {notice && <div className="flash">{notice}</div>}
            <form onSubmit={reset}>
              <label>New password
                <div className="lp-pw-wrap">
                  <input type={showPw ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} placeholder="At least 8 characters" autoComplete="new-password" />
                  {eyeIcon}
                </div>
              </label>
              <button className="btn primary" style={{ width: '100%', marginTop: 6, background: 'linear-gradient(135deg, #7c3aed, #6d28d9)', borderColor: '#6d28d9' }} disabled={busy}>
                {busy ? 'Saving…' : 'Set New Password'}
              </button>
            </form>
          </div>
        </section>
      )}

      {view === 'home' && (
        <>
          <section className="lp-hero" id="top">
            <div className="lp-hero-inner">
              <div>
                <span className="lp-eyebrow-dark">Multi-Source Lead Generation &amp; Outreach Platform</span>
                <h1>Discover, Connect and Convert More Business Leads Automatically</h1>
                <p className="lp-hero-sub">
                  Find qualified leads from Google Maps, IndiaMART, TradeIndia and LinkedIn, enrich contact details,
                  and automate WhatsApp &amp; email outreach – all in one place.
                </p>
                <div className="lp-hero-cta">
                  <button type="button" className="lp-btn-white" onClick={() => goView('register')}>Start Free Trial →</button>
                  <button type="button" className="lp-btn-ghost" onClick={scrollTo('pricing')}>View Pricing</button>
                </div>
                <div className="lp-trust">
                  <span>✓ No credit card required</span>
                  <span>✓ Setup in 2 minutes</span>
                  <span>✓ 7-day free trial</span>
                </div>
              </div>

              <div className="lp-mock-wrap" aria-hidden="true">
                <div className="lp-float-pill">
                  <span style={{ width: 28, height: 28, borderRadius: '50%', background: '#dcfce7', color: '#16a34a', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800 }}>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></svg>
                  </span>
                  <div>
                    <div style={{ fontWeight: 800 }}>Automated Outreach</div>
                    <div style={{ fontSize: 10, color: '#64748b' }}>WhatsApp &amp; Email</div>
                  </div>
                </div>

                <div className="lp-mock-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <strong style={{ fontSize: 13 }}>Overview Dashboard</strong>
                    <span style={{ fontSize: 10, color: '#7c3aed', fontWeight: 700, background: '#f3e8ff', padding: '2px 8px', borderRadius: 999 }}>Live Auto-Pilot</span>
                  </div>
                  <div className="lp-mock-grid">
                    <div className="lp-mock-kpi"><span>Leads Found</span><strong>1,248</strong><em>↑ +32%</em></div>
                    <div className="lp-mock-kpi"><span>Contacted</span><strong>986</strong><em>↑ +28%</em></div>
                    <div className="lp-mock-kpi"><span>Replied</span><strong>347</strong><em>↑ +41%</em></div>
                    <div className="lp-mock-kpi"><span>Won</span><strong>86</strong><em>↑ +37%</em></div>
                  </div>
                  <div style={{ background: '#faf5ff', border: '1px solid #ede9fe', borderRadius: 10, padding: 10, marginBottom: 10 }}>
                    <div style={{ fontSize: 10.5, fontWeight: 700, color: '#334155', marginBottom: 4 }}>Lead &amp; Outreach Trend</div>
                    <svg viewBox="0 0 360 72" style={{ width: '100%', height: 68, display: 'block' }}>
                      <defs>
                        <linearGradient id="lpGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#7c3aed" stopOpacity="0.28" />
                          <stop offset="100%" stopColor="#7c3aed" stopOpacity="0" />
                        </linearGradient>
                      </defs>
                      <path d="M 6,58 L 62,48 L 118,52 L 174,34 L 230,30 L 286,18 L 354,10 L 354,70 L 6,70 Z" fill="url(#lpGrad)" />
                      <path d="M 6,58 L 62,48 L 118,52 L 174,34 L 230,30 L 286,18 L 354,10" fill="none" stroke="#7c3aed" strokeWidth="2.5" strokeLinecap="round" />
                      <circle cx="354" cy="10" r="4" fill="#fff" stroke="#7c3aed" strokeWidth="2.5" />
                    </svg>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                    <svg width="74" height="74" viewBox="0 0 74 74">
                      <circle cx="37" cy="37" r="26" fill="none" stroke="#e2e8f0" strokeWidth="10" />
                      <circle cx="37" cy="37" r="26" fill="none" stroke="#7c3aed" strokeWidth="10" strokeDasharray="100 164" transform="rotate(-90 37 37)" />
                      <circle cx="37" cy="37" r="26" fill="none" stroke="#2563eb" strokeWidth="10" strokeDasharray="34 164" strokeDashoffset="-100" transform="rotate(-90 37 37)" />
                      <circle cx="37" cy="37" r="26" fill="none" stroke="#10b981" strokeWidth="10" strokeDasharray="20 164" strokeDashoffset="-134" transform="rotate(-90 37 37)" />
                      <text x="37" y="40" textAnchor="middle" fontSize="11" fontWeight="800" fill="#0f172a">1,248</text>
                    </svg>
                    <div style={{ flex: 1, display: 'grid', gap: 4, fontSize: 10.5 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}><span><b style={{ color: '#7c3aed' }}>●</b> Google Maps</span><strong>60%</strong></div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}><span><b style={{ color: '#2563eb' }}>●</b> IndiaMART</span><strong>18%</strong></div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}><span><b style={{ color: '#10b981' }}>●</b> TradeIndia</span><strong>10%</strong></div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}><span><b style={{ color: '#f59e0b' }}>●</b> Justdial</span><strong>7%</strong></div>
                    </div>
                  </div>
                </div>

                <div className="lp-float-list">
                  <div className="lp-float-row"><span className="lp-float-check">✓</span> Find Leads</div>
                  <div className="lp-float-row"><span className="lp-float-check">✓</span> Enrich Details</div>
                  <div className="lp-float-row"><span className="lp-float-check">✓</span> Send Outreach</div>
                  <div className="lp-float-row"><span className="lp-float-check">✓</span> Track &amp; Convert</div>
                </div>
              </div>
            </div>
          </section>

          <div className="lp-ind-strip" id="industries">
            <div className="lp-ind-inner">
              <span style={{ fontSize: 13, fontWeight: 700, color: '#64748b' }}>Trusted by growing businesses in India</span>
              <div className="lp-ind-items">
                <span className="lp-ind-item">🏠 Real Estate</span>
                <span className="lp-ind-item">⚙️ Manufacturing</span>
                <span className="lp-ind-item">💻 IT &amp; SaaS</span>
                <span className="lp-ind-item">🏥 Healthcare</span>
                <span className="lp-ind-item">🎓 Education</span>
                <span className="lp-ind-item">🏦 Finance</span>
              </div>
            </div>
          </div>

          <section className="lp-section" id="features">
            <div className="lp-sec-head">
              <span className="lp-sec-pill">Key Features</span>
              <h2>Everything you need to find and convert leads</h2>
              <p>A complete lead discovery and outreach platform for Indian businesses.</p>
            </div>
            <div className="lp-feat-grid">
              {FEATURES.map((f) => (
                <div key={f.title} className="lp-feat-card">
                  <span className="lp-feat-ico" style={{ background: f.bg, color: f.color }} aria-hidden="true">{f.icon}</span>
                  <h3>{f.title}</h3>
                  <p>{f.desc}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="lp-section" id="how-it-works">
            <div className="lp-sec-head">
              <span className="lp-sec-pill">How It Works</span>
              <h2>Get started in 4 simple steps</h2>
              <p>Go from setup to qualified leads in just a few minutes.</p>
            </div>
            <div className="lp-steps">
              {STEPS.map((s, idx) => (
                <>
                  <div key={s.n} className="lp-step">
                    <div className="lp-step-ico-wrap">
                      <span className="lp-step-num">{s.n}</span>
                      {s.icon}
                    </div>
                    <h3>{s.title}</h3>
                    <p>{s.desc}</p>
                  </div>
                  {idx < STEPS.length - 1 && <div key={`arr-${s.n}`} className="lp-step-arr" aria-hidden="true">→</div>}
                </>
              ))}
            </div>
          </section>

          <div className="lp-mid-cta">
            <div className="lp-mid-cta-inner">
              <div>
                <h3>Ready to grow your business with Lead Finder?</h3>
                <p>Create your free workspace and start finding quality leads today.</p>
              </div>
              <button type="button" className="lp-btn-white" onClick={() => goView('register')}>Create Free Workspace →</button>
            </div>
          </div>

          <section className="lp-section" id="pricing">
            <div className="lp-sec-head">
              <span className="lp-sec-pill">Simple &amp; Transparent Pricing</span>
              <h2>Choose a plan that fits your business</h2>
              <p>Start free, then scale as you grow. No hidden charges.</p>
            </div>
            <div className="lp-pricing-grid">
              <div className="lp-price-card">
                <h3>Starter</h3>
                <p className="lp-price-sub">Perfect for individual professionals</p>
                <div className="lp-price-amt">₹299<span>/month</span></div>
                <ul className="lp-price-list">
                  <li><span className="lp-price-check">✓</span> Up to 1,000 leads / month</li>
                  <li><span className="lp-price-check">✓</span> WhatsApp &amp; Email outreach</li>
                  <li><span className="lp-price-check">✓</span> Basic automation</li>
                </ul>
                <button type="button" className="btn" style={{ width: '100%' }} onClick={() => goView('register')}>Start Free Trial</button>
              </div>

              <div className="lp-price-card popular">
                <span className="lp-popular-pill">Most Popular</span>
                <h3>Growth</h3>
                <p className="lp-price-sub">Ideal for small teams &amp; growing businesses</p>
                <div className="lp-price-amt">₹499<span>/month</span></div>
                <ul className="lp-price-list">
                  <li><span className="lp-price-check">✓</span> Up to 5,000 leads / month</li>
                  <li><span className="lp-price-check">✓</span> Advanced automation &amp; follow-ups</li>
                  <li><span className="lp-price-check">✓</span> Sales pipeline &amp; analytics</li>
                </ul>
                <button type="button" className="btn primary" style={{ width: '100%', background: 'linear-gradient(135deg, #7c3aed, #6d28d9)', borderColor: '#6d28d9' }} onClick={() => goView('register')}>Start Free Trial</button>
              </div>

              <div className="lp-price-card">
                <h3>Professional</h3>
                <p className="lp-price-sub">For sales teams and agencies</p>
                <div className="lp-price-amt">₹999<span>/month</span></div>
                <ul className="lp-price-list">
                  <li><span className="lp-price-check">✓</span> Up to 15,000 leads / month</li>
                  <li><span className="lp-price-check">✓</span> Multi-source lead discovery</li>
                  <li><span className="lp-price-check">✓</span> Team, roles &amp; advanced reports</li>
                </ul>
                <button type="button" className="btn" style={{ width: '100%' }} onClick={() => goView('register')}>View All Plans →</button>
              </div>
            </div>
          </section>
        </>
      )}

      <footer className="lp-footer" id="footer" style={view !== 'home' ? { marginTop: 0 } : undefined}>
        <div className="lp-footer-inner">
          <div>
            <div className="brand-row" style={{ border: 0, padding: 0, margin: '0 0 12px' }}>
              <div className="brand-mark" style={{ background: 'linear-gradient(135deg, #7c3aed, #5b21b6)' }}>LF</div>
              <div className="brand-text">
                <strong style={{ color: '#fff', fontSize: 16 }}>Lead Finder</strong>
              </div>
            </div>
            <p style={{ fontSize: 12.5, color: 'rgba(226,232,240,0.72)', lineHeight: 1.55, margin: 0 }}>
              Multi-source lead generation &amp; outreach platform for Indian businesses.
            </p>
            <div className="lp-socials" aria-label="Social links">
              <a href="#footer" className="lp-social-ico" aria-label="YouTube">▶</a>
              <a href="#footer" className="lp-social-ico" aria-label="Instagram">IG</a>
              <a href="#footer" className="lp-social-ico" aria-label="LinkedIn">in</a>
              <a href="#footer" className="lp-social-ico" aria-label="X">𝕏</a>
              <a href="#footer" className="lp-social-ico" aria-label="Facebook">f</a>
            </div>
          </div>

          <div>
            <h4>Product</h4>
            <ul className="lp-footer-links">
              <li><a href="#features" onClick={scrollTo('features')}>Features</a></li>
              <li><a href="#pricing" onClick={scrollTo('pricing')}>Pricing</a></li>
              <li><a href="#features" onClick={scrollTo('features')}>Integrations</a></li>
              <li><a href="#how-it-works" onClick={scrollTo('how-it-works')}>Roadmap</a></li>
            </ul>
          </div>

          <div>
            <h4>Solutions</h4>
            <ul className="lp-footer-links">
              <li><a href="#industries" onClick={scrollTo('industries')}>Real Estate</a></li>
              <li><a href="#industries" onClick={scrollTo('industries')}>Manufacturing</a></li>
              <li><a href="#industries" onClick={scrollTo('industries')}>IT &amp; SaaS</a></li>
              <li><a href="#industries" onClick={scrollTo('industries')}>Healthcare</a></li>
              <li><a href="#industries" onClick={scrollTo('industries')}>More Industries</a></li>
            </ul>
          </div>

          <div>
            <h4>Resources</h4>
            <ul className="lp-footer-links">
              <li><a href="#how-it-works" onClick={scrollTo('how-it-works')}>How It Works</a></li>
              <li><a href="#features" onClick={scrollTo('features')}>Help Center</a></li>
              <li><a href="#features" onClick={scrollTo('features')}>Blogs</a></li>
              <li><a href="#industries" onClick={scrollTo('industries')}>Case Studies</a></li>
            </ul>
          </div>

          <div>
            <h4>Company</h4>
            <ul className="lp-footer-links">
              <li><a href="#footer" onClick={scrollTo('footer')}>About Us</a></li>
              <li><a href="#/register" onClick={(e) => { e.preventDefault(); goView('register'); }}>Contact Us</a></li>
            </ul>
          </div>

          <div>
            <h4>Stay Updated</h4>
            <p style={{ fontSize: 12.5, color: 'rgba(226,232,240,0.72)', margin: 0 }}>
              Get product updates, lead gen tips and new features.
            </p>
            <form
              className="lp-news-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (!newsEmail.trim()) return;
                setNewsMsg('Thanks! You are subscribed.');
                setNewsEmail('');
              }}
            >
              <input type="email" value={newsEmail} onChange={(e) => setNewsEmail(e.target.value)} placeholder="Enter your email" aria-label="Email address" />
              <button type="submit" className="lp-news-btn" aria-label="Subscribe">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" /></svg>
              </button>
            </form>
            {newsMsg && <div style={{ fontSize: 11.5, color: '#86efac', marginTop: 6 }}>{newsMsg}</div>}
          </div>
        </div>

        <div className="lp-footer-bottom">
          <span>© 2026 Lead Finder. All rights reserved.</span>
          <div className="lp-footer-legal">
            <a href="#footer" onClick={scrollTo('footer')}>Privacy Policy</a>
            <a href="#footer" onClick={scrollTo('footer')}>Terms of Service</a>
            <a href="#footer" onClick={scrollTo('footer')}>Refund Policy</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
