import { useState } from 'react';
import { api } from '../api.js';
import { SearchSelect } from '../shared.jsx';

const resetToken = () => (/^#\/reset\?token=([a-f0-9]{64})/.exec(window.location.hash) || [])[1] || '';

export default function PortalAuth({ me, onDone }) {
  const [mode, setMode] = useState(resetToken() ? 'reset' : 'signup'); // 'login' | 'signup' | 'forgot' | 'reset'
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [industry, setIndustry] = useState(me.industries?.[0]?.id || 'real-estate');
  const [businessType, setBusinessType] = useState(me.industries?.[0]?.defaultType || 'real estate agent');
  const [targetCity, setTargetCity] = useState(me.settings?.defaultCity || 'Gurgaon');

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
      if (mode === 'login') {
        await api.post('/login', { email, password });
      } else {
        await api.post('/signup', {
          name,
          email,
          password,
          company_name: companyName,
          industry,
          business_type: businessType,
          target_city: targetCity,
        });
      }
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
      window.history.replaceState(null, '', '#/');
      setPassword('');
      setNotice(r.message);
      setMode('login');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="portal-wrap">
      <header className="portal-nav">
        <div className="brand-row" style={{ border: 0, padding: 0, margin: 0 }}>
          <div className="brand-mark">LF</div>
          <div className="brand-text">
            <strong>Lead Finder</strong>
            <span>Multi-industry B2B Lead Portal</span>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn small" onClick={() => { setMode('login'); setError(''); }}>Sign in</button>
          <button type="button" className="btn small primary" onClick={() => { setMode('signup'); setError(''); }}>Create workspace</button>
        </div>
      </header>

      <section className="portal-hero">
        <div className="portal-copy">
          <span className="eyebrow">Built for Indian B2B &amp; Local Teams</span>
          <h1>Discover qualified leads across industries, without the spreadsheet chaos.</h1>
          <p className="lead">
            Set your industry and target city once. Search prospects across Google Maps, IndiaMART, TradeIndia, and LinkedIn,
            save the right contacts to your private workspace, and follow up via WhatsApp or email.
          </p>

          <ul className="feature-list">
            <li>
              <span className="feature-dot">1</span>
              <div><strong>Four discovery channels in one place</strong> — Search Google Maps, IndiaMART, TradeIndia, and LinkedIn from a single workspace.</div>
            </li>
            <li>
              <span className="feature-dot">2</span>
              <div><strong>Tailored to your industry</strong> — Works for Real Estate, Manufacturing, IT &amp; SaaS, Healthcare, Education, Finance, and more.</div>
            </li>
            <li>
              <span className="feature-dot">3</span>
              <div><strong>Built-in pipeline &amp; follow-up reminders</strong> — Track status, log notes, send templated WhatsApp/email outreach, and export CSV anytime.</div>
            </li>
          </ul>

          <div className="source-strip">
            <span>Supported sources:</span>
            <span className="badge src-google">Google Maps</span>
            <span className="badge src-indiamart">IndiaMART</span>
            <span className="badge src-tradeindia">TradeIndia</span>
            <span className="badge src-linkedin">LinkedIn</span>
          </div>
        </div>

        <div className="auth-card">
          <div className="auth-tabs">
            <button type="button" className={mode === 'signup' ? 'on' : ''} onClick={() => { setMode('signup'); setError(''); }}>
              Create account
            </button>
            <button type="button" className={mode === 'login' ? 'on' : ''} onClick={() => { setMode('login'); setError(''); }}>
              Sign in
            </button>
          </div>

          {error && <div className="flash err">{error}</div>}
          {notice && <div className="flash">{notice}</div>}

          {mode === 'forgot' && (
            <form onSubmit={forgot}>
              <p className="muted small">Enter your account email and we'll send a link to choose a new password.</p>
              <label>Work email
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
              </label>
              <button className="btn primary" style={{ width: '100%', marginTop: 6 }} disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
              <p className="small"><a href="#/" onClick={(e) => { e.preventDefault(); setMode('login'); setNotice(''); }}>&larr; Back to sign in</a></p>
            </form>
          )}

          {mode === 'reset' && (
            <form onSubmit={reset}>
              <label>New password
                <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} placeholder="At least 8 characters" autoComplete="new-password" />
              </label>
              <button className="btn primary" style={{ width: '100%', marginTop: 6 }} disabled={busy}>{busy ? 'Saving…' : 'Set new password'}</button>
            </form>
          )}

          {(mode === 'login' || mode === 'signup') && (
          <form onSubmit={submit}>
            {mode === 'signup' && (
              <>
                <div className="two">
                  <label>Full name
                    <input value={name} onChange={(e) => setName(e.target.value)} required placeholder="Anil Singh" />
                  </label>
                  <label>Company / Workspace
                    <input value={companyName} onChange={(e) => setCompanyName(e.target.value)} placeholder="Acme Solutions" />
                  </label>
                </div>
              </>
            )}

            <label>Work email
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="you@company.com" autoComplete="email" />
            </label>

            <label>Password
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={mode === 'signup' ? 8 : 1}
                placeholder={mode === 'signup' ? 'At least 8 characters' : 'Your password'}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              />
            </label>

            {mode === 'signup' && (
              <>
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
                    <SearchSelect
                      value={targetCity}
                      onChange={setTargetCity}
                      options={cityOptions}
                      allowCustom
                    />
                  </label>
                </div>
              </>
            )}

            <button className="btn primary" style={{ width: '100%', marginTop: 6 }} disabled={busy}>
              {busy ? 'Please wait…' : mode === 'signup' ? 'Create workspace & start finding leads' : 'Sign in to workspace'}
            </button>
            {mode === 'login' && (
              <p className="small" style={{ textAlign: 'center' }}>
                <a href="#/" onClick={(e) => { e.preventDefault(); setMode('forgot'); setError(''); setNotice(''); }}>Forgot password?</a>
              </p>
            )}
          </form>
          )}
        </div>
      </section>
    </div>
  );
}
