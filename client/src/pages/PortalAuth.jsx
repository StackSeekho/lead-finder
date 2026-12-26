import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { SearchSelect } from '../shared.jsx';
import PublicLayout from './public/PublicLayout.jsx';
import Home from './public/Home.jsx';
import Features from './public/Features.jsx';
import Solutions from './public/Solutions.jsx';
import Pricing from './public/Pricing.jsx';
import Integrations from './public/Integrations.jsx';
import HowItWorks from './public/HowItWorks.jsx';
import { Privacy, Refunds, Terms } from './public/Legal.jsx';

// Public pages by hash path: #/features, #/pricing, … Anything unknown shows Home.
const PAGES = {
  home: { title: '', Page: Home },
  features: { title: 'Features', Page: Features },
  solutions: { title: 'Solutions', Page: Solutions },
  pricing: { title: 'Pricing', Page: Pricing },
  integrations: { title: 'Integrations', Page: Integrations },
  'how-it-works': { title: 'How It Works', Page: HowItWorks },
  terms: { title: 'Terms of Service', Page: Terms },
  privacy: { title: 'Privacy Policy', Page: Privacy },
  refunds: { title: 'Refund Policy', Page: Refunds },
};
const SITE_TITLE = document.title;

const resetToken = () => (/^#\/reset\?token=([a-f0-9]{64})/.exec(window.location.hash) || [])[1] || '';

function getAuthView() {
  const h = window.location.hash || '';
  if (h.startsWith('#/reset?token=')) return 'reset';
  if (h.startsWith('#/login')) return 'login';
  if (h.startsWith('#/register') || h.startsWith('#/signup')) return 'register';
  if (h.startsWith('#/forgot')) return 'forgot';
  const name = h.replace(/^#\//, '').split('?')[0];
  return Object.hasOwn(PAGES, name) ? name : 'home';
}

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

  useEffect(() => {
    const t = PAGES[view]?.title;
    document.title = t ? `${t} | Lead Finder` : SITE_TITLE;
    return () => { document.title = SITE_TITLE; };
  }, [view]);

  const goView = (next) => {
    setError('');
    setNotice('');
    window.location.hash = next === 'home' ? '#/' : `#/${next}`;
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

  const Page = PAGES[view]?.Page;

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
    <PublicLayout view={view} goView={goView}>
      {Page && <Page me={me} goView={goView} />}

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
                I agree to the <a href="#/terms" target="_blank" rel="noopener">Terms of Service</a> and <a href="#/privacy" target="_blank" rel="noopener">Privacy Policy</a>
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
    </PublicLayout>
  );
}
