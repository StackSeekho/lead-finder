import { useContext, useEffect, useState } from 'react';
import { api } from '../api.js';
import { AppCtx } from '../ctx.js';
import { go } from '../router.js';
import { SearchSelect } from '../shared.jsx';
import ChannelConnections from '../components/ChannelConnections.jsx';

function TabIcon({ id }) {
  if (id === 'profile') {
    return (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" />
      </svg>
    );
  }
  if (id === 'general') {
    return (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" />
      </svg>
    );
  }
  if (id === 'connections') {
    return (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </svg>
    );
  }
  if (id === 'keys') {
    return (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m21 2-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0 3 3L22 7l-3-3m-3.5 3.5L19 4" />
      </svg>
    );
  }
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </svg>
  );
}

const TABS = [
  ['general', 'General & Targeting'],
  ['profile', 'Profile'],
  ['connections', 'WhatsApp & Email (SMTP)'],
  ['keys', 'API Keys'],
  ['security', 'Security & Webhooks'],
];

const THEMES = [
  { id: 'purple', name: 'Royal Purple', desc: 'Default SaaS violet', swatch: 'linear-gradient(135deg, #7c3aed, #1a1040)' },
  { id: 'blue', name: 'Ocean Blue', desc: 'Clean corporate blue', swatch: 'linear-gradient(135deg, #2563eb, #0f1f44)' },
  { id: 'emerald', name: 'Emerald Green', desc: 'Fresh growth green', swatch: 'linear-gradient(135deg, #059669, #0a2e25)' },
  { id: 'orange', name: 'Sunset Orange', desc: 'Warm energetic amber', swatch: 'linear-gradient(135deg, #ea580c, #2d160b)' },
  { id: 'slate', name: 'Midnight Slate', desc: 'Minimal slate & indigo', swatch: 'linear-gradient(135deg, #4f46e5, #0f172a)' },
  { id: 'dark', name: 'Dark Mode', desc: 'Low-light dark surface', swatch: 'linear-gradient(135deg, #1e293b, #090d1a)' },
];

function resizeImageToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Selected file is not a valid image.'));
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export default function Settings({ query = {}, onSaved }) {
  const me = useContext(AppCtx);
  const u = me.user || {};
  const allTypes = me.businessTypes || [];
  const allCities = me.cities || [];
  const activeTab = TABS.some(([id]) => id === query.tab) ? query.tab : 'general';

  const makeInitialForm = () => ({
    name: u.name || '',
    company_name: u.company_name || '',
    industry: u.industry || 'real-estate',
    business_type: u.business_type || 'real estate agent',
    target_city: u.target_city || 'Gurgaon',
    target_area: u.target_area || '',
    followup_days: u.followup_days ?? 2,
    auto_load_details: Boolean(u.auto_load_details ?? true),
    page_size: u.page_size ?? 25,
    theme: u.theme || 'purple',
  });

  const [form, setForm] = useState(makeInitialForm);
  const [profile, setProfile] = useState({
    name: u.name || '',
    company_name: u.company_name || '',
    avatar_url: u.avatar_url || '',
  });
  const [profileBusy, setProfileBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState('');
  const [error, setError] = useState('');
  const [keys, setKeys] = useState({ places: '', serper: '', apollo: '', hunter: '', anthropic: '' });
  const [extras, setExtras] = useState(null);
  const [pw, setPw] = useState({ current: '', password: '' });
  const [keyBusy, setKeyBusy] = useState(false);
  const [testing, setTesting] = useState('');

  useEffect(() => { api.get('/settings/extras').then(setExtras).catch(() => {}); }, []);

  const showMsg = (ok, err) => {
    setFlash(ok || '');
    setError(err || '');
  };

  const runAction = (fn) => async (e) => {
    e?.preventDefault?.();
    showMsg();
    try {
      const msg = await fn();
      if (msg) setFlash(msg);
    } catch (err) {
      setError(err.message);
    }
  };

  const saveExtras = runAction(async () => {
    await api.put('/settings/extras', extras);
    setExtras(await api.get('/settings/extras'));
    onSaved?.();
    return 'Saved.';
  });

  const testWebhook = runAction(async () => {
    await api.put('/settings/extras', extras);
    setExtras(await api.get('/settings/extras'));
    return (await api.post('/settings/webhook/test')).message;
  });

  const changePassword = runAction(async () => {
    const r = await api.post('/settings/password', pw);
    setPw({ current: '', password: '' });
    return r.message;
  });

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const selectedIndustry = me.industries?.find((i) => i.id === form.industry);

  const onIndustryChange = (id) => {
    const found = me.industries?.find((i) => i.id === id);
    setForm((f) => ({
      ...f,
      industry: id,
      business_type: found ? found.defaultType : f.business_type,
    }));
  };

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    showMsg();
    try {
      await api.put('/settings', form);
      setFlash('Workspace settings saved.');
      onSaved?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const selectTheme = async (themeId) => {
    setForm((f) => ({ ...f, theme: themeId }));
    document.documentElement.dataset.theme = themeId;
    localStorage.setItem('lf_theme', themeId);
    showMsg();
    try {
      await api.put('/settings/theme', { theme: themeId });
      setFlash(`Theme changed to ${THEMES.find((t) => t.id === themeId)?.name || themeId}.`);
      onSaved?.();
    } catch (err) {
      setError(err.message);
    }
  };

  const onAvatarFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    showMsg();
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      setProfile((p) => ({ ...p, avatar_url: dataUrl }));
    } catch (err) {
      setError(err.message);
    } finally {
      e.target.value = '';
    }
  };

  const saveProfile = async (e) => {
    e.preventDefault();
    setProfileBusy(true);
    showMsg();
    try {
      await api.put('/settings/profile', profile);
      setFlash('Profile updated.');
      onSaved?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setProfileBusy(false);
    }
  };

  const profileInitials = (profile.name || u.name || 'LF')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  const saveKeys = async (e) => {
    e.preventDefault();
    setKeyBusy(true);
    showMsg();
    try {
      const payload = {};
      for (const k of ['places', 'serper', 'apollo', 'hunter', 'anthropic']) {
        if (keys[k].trim()) payload[k] = keys[k].trim();
      }
      await api.put('/settings/integrations', payload);
      setKeys({ places: '', serper: '', apollo: '', hunter: '', anthropic: '' });
      setFlash('API keys saved and encrypted.');
      onSaved?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setKeyBusy(false);
    }
  };

  const clearKey = async (provider) => {
    setKeyBusy(true);
    showMsg();
    try {
      await api.put('/settings/integrations', { [provider]: '' });
      setFlash(`Cleared ${provider} API key.`);
      onSaved?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setKeyBusy(false);
    }
  };

  const testKey = async (provider) => {
    setTesting(provider);
    showMsg();
    try {
      const res = await api.post('/settings/integrations/test', { provider, key: keys[provider].trim() });
      setFlash(res.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setTesting('');
    }
  };

  const integrations = me.integrations || {};
  const providers = [
    { id: 'places', label: 'Google Places API Key', hint: 'Powers Google Maps business search & live phone/website details.' },
    { id: 'serper', label: 'Serper.dev API Key', hint: 'Powers IndiaMART, TradeIndia, LinkedIn, Justdial, and Sulekha discovery.' },
    { id: 'apollo', label: 'Apollo.io API Key', hint: 'Powers B2B decision-maker search with job titles and work emails.' },
    { id: 'hunter', label: 'Hunter.io API Key', hint: 'Optional: enriches leads with verified corporate emails from their domain.' },
    { id: 'anthropic', label: 'Anthropic API Key', hint: 'Optional: writes a personal opening line for each lead with Claude, from their website.' },
  ];

  const switchTab = (id) => {
    showMsg();
    go('/settings', id === 'general' ? {} : { tab: id });
  };

  return (
    <>
      <div className="ap-header">
        <div className="ap-title-wrap">
          <span className="ap-bolt-ico" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.02 1.51 1H21a2 2 0 0 1 0 4h-.09c-.74-.02-1.25.4-1.51 1z" />
            </svg>
          </span>
          <div>
            <h1>Settings</h1>
            <p className="page-sub">Manage your targeting, communication channels, integrations and account security.</p>
          </div>
        </div>
      </div>

      <div className="st-top-tabs" role="tablist" aria-label="Settings sections">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            className={`st-top-tab ${activeTab === id ? 'on' : ''}`}
            onClick={() => switchTab(id)}
          >
            <TabIcon id={id} />
            {label}
          </button>
        ))}
      </div>

      {flash && <div className="flash">{flash}</div>}
      {error && <div className="flash err">{error}</div>}

      <div>
        {activeTab === 'general' && (
            <form className="st-stack" onSubmit={save}>
              <div className="card">
                <div className="ap-card-head">
                  <div className="ap-card-head-left">
                    <span className="ap-card-ico" aria-hidden="true">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" />
                      </svg>
                    </span>
                    <div>
                      <h2>Profile &amp; Workspace</h2>
                      <p className="ap-card-sub">Your basic profile and workspace details used across the platform.</p>
                    </div>
                  </div>
                </div>
                <div className="two">
                  <label style={{ marginBottom: 0 }}>Your name <span className="muted">(used as {'{my_name}'} in templates)</span>
                    <input value={form.name} onChange={set('name')} required style={{ marginBottom: 0 }} />
                  </label>
                  <label style={{ marginBottom: 0 }}>Company / Workspace name
                    <input value={form.company_name} onChange={set('company_name')} placeholder="e.g. Growth Web Tech" style={{ marginBottom: 0 }} />
                  </label>
                </div>
              </div>

              <div className="card">
                <div className="ap-card-head">
                  <div className="ap-card-head-left">
                    <span className="ap-card-ico" aria-hidden="true">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" />
                      </svg>
                    </span>
                    <div>
                      <h2>Industry &amp; Lead Targeting</h2>
                      <p className="ap-card-sub">Set your default industry and targeting preferences for lead discovery.</p>
                    </div>
                  </div>
                </div>

                <label>Industry
                  <SearchSelect
                    value={form.industry}
                    onChange={onIndustryChange}
                    options={(me.industries || []).map((ind) => ({ value: ind.id, label: ind.name }))}
                  />
                </label>

                <div className="two">
                  <label>Default business / buyer type
                    <SearchSelect
                      value={form.business_type}
                      onChange={(v) => setForm((f) => ({ ...f, business_type: v }))}
                      groups={[
                        { label: selectedIndustry?.name || 'Recommended', options: selectedIndustry?.types || [] },
                        { label: 'All industries', options: allTypes.filter((t) => !(selectedIndustry?.types || []).includes(t)) },
                      ]}
                      allowCustom
                    />
                  </label>
                  <label>Default target city
                    <SearchSelect
                      value={form.target_city}
                      onChange={(v) => setForm((f) => ({ ...f, target_city: v }))}
                      options={allCities}
                      allowCustom
                    />
                  </label>
                </div>

                <label style={{ marginBottom: 0 }}>Default area or locality <span className="muted">(optional)</span>
                  <input value={form.target_area} onChange={set('target_area')} placeholder="e.g. Sector 82, MIDC, Whitefield" style={{ marginBottom: 0 }} />
                </label>
              </div>

              <div className="card">
                <div className="ap-card-head">
                  <div className="ap-card-head-left">
                    <span className="ap-card-ico" aria-hidden="true">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" />
                      </svg>
                    </span>
                    <div>
                      <h2>Outreach &amp; Display</h2>
                      <p className="ap-card-sub">Control follow-ups, pagination and how lead details are loaded.</p>
                    </div>
                  </div>
                </div>

                <div className="two">
                  <label>Follow-up reminder after (days)
                    <input type="number" min="0" max="90" value={form.followup_days} onChange={set('followup_days')} />
                  </label>
                  <label>Leads per page
                    <input type="number" min="5" max="100" value={form.page_size} onChange={set('page_size')} />
                  </label>
                </div>

                <label className="check" style={{ marginBottom: 0 }}>
                  <input type="checkbox" checked={form.auto_load_details} onChange={(e) => setForm((f) => ({ ...f, auto_load_details: e.target.checked }))} />
                  Automatically load live Google Maps details on the Leads and Pipeline pages
                </label>
              </div>

              <div className="card">
                <div className="ap-card-head">
                  <div className="ap-card-head-left">
                    <span className="ap-card-ico" aria-hidden="true">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="13.5" cy="6.5" r=".5" /><circle cx="17.5" cy="10.5" r=".5" /><circle cx="8.5" cy="7.5" r=".5" /><circle cx="6.5" cy="12.5" r=".5" />
                        <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" />
                      </svg>
                    </span>
                    <div>
                      <h2>Appearance &amp; Theme</h2>
                      <p className="ap-card-sub">Choose a color theme for your workspace. Changes apply immediately.</p>
                    </div>
                  </div>
                </div>
                <div className="theme-grid">
                  {THEMES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className={`theme-card ${form.theme === t.id ? 'active' : ''}`}
                      onClick={() => selectTheme(t.id)}
                    >
                      <span className="theme-swatch" style={{ background: t.swatch }} />
                      <div>
                        <div className="theme-card-name">{t.name}</div>
                        <div className="theme-card-desc">{t.desc}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save Settings'}</button>
                <button type="button" className="btn" onClick={() => { setForm(makeInitialForm()); showMsg(); }}>Reset to Default</button>
              </div>
            </form>
          )}

        {activeTab === 'profile' && (
          <form className="card" onSubmit={saveProfile}>
            <div className="ap-card-head">
              <div className="ap-card-head-left">
                <span className="ap-card-ico" aria-hidden="true">
                  <TabIcon id="profile" />
                </span>
                <div>
                  <h2>My Profile</h2>
                  <p className="ap-card-sub">Update your display name, workspace name, and profile picture.</p>
                </div>
              </div>
            </div>

            <div className="profile-avatar-row">
              <div className="profile-avatar-lg">
                {profile.avatar_url ? <img src={profile.avatar_url} alt={profile.name || 'Profile'} /> : profileInitials}
              </div>
              <div style={{ display: 'grid', gap: 8 }}>
                <div style={{ fontWeight: 700, fontSize: 14 }}>Profile Picture</div>
                <div className="muted small">Upload a square PNG, JPG, or WebP photo. It is automatically resized for fast loading.</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <label className="btn small primary" style={{ margin: 0, cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}>
                    Upload Photo
                    <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={onAvatarFile} style={{ display: 'none' }} />
                  </label>
                  {profile.avatar_url && (
                    <button type="button" className="btn small danger" onClick={() => setProfile((p) => ({ ...p, avatar_url: '' }))}>
                      Remove Photo
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="two">
              <label>Full Name
                <input value={profile.name} onChange={(e) => setProfile((p) => ({ ...p, name: e.target.value }))} required />
              </label>
              <label>Company / Workspace Name
                <input value={profile.company_name} onChange={(e) => setProfile((p) => ({ ...p, company_name: e.target.value }))} placeholder="e.g. Growth Web Tech" />
              </label>
            </div>

            <label>Email Address <span className="muted">(login email)</span>
              <input value={u.email || ''} disabled readOnly style={{ opacity: 0.7 }} />
            </label>

            <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 6 }}>
              <button className="btn primary" disabled={profileBusy}>{profileBusy ? 'Saving…' : 'Save Profile'}</button>
            </div>
          </form>
        )}

          {activeTab === 'connections' && (
            <ChannelConnections onMsg={showMsg} />
          )}

          {activeTab === 'keys' && (
            <form className="card" onSubmit={saveKeys}>
              <div className="ap-card-head">
                <div className="ap-card-head-left">
                  <span className="ap-card-ico" aria-hidden="true">
                    <TabIcon id="keys" />
                  </span>
                  <div>
                    <h2>API Keys &amp; Integrations</h2>
                    <p className="ap-card-sub">Keys are encrypted at rest and used only for your workspace. Leave blank to keep your existing key.</p>
                  </div>
                </div>
              </div>

              {providers.map((p) => {
                const info = integrations[p.id] || {};
                return (
                  <div key={p.id} className="st-key-item">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                      <strong style={{ fontSize: 13.5 }}>{p.label}</strong>
                      <span className={`ap-run-status ${info.set ? 'ok' : info.platform ? 'partial' : ''}`} style={!info.set && !info.platform ? { background: '#f1f5f9', color: '#64748b' } : undefined}>
                        {info.set ? `Saved (${info.preview})` : info.platform ? 'Workspace Default' : 'Not Configured'}
                      </span>
                    </div>
                    <div className="muted small" style={{ marginBottom: 8 }}>{p.hint}</div>
                    <div className="inline">
                      <input
                        type="password"
                        value={keys[p.id]}
                        onChange={(e) => setKeys((k) => ({ ...k, [p.id]: e.target.value }))}
                        placeholder={info.set ? 'Enter new key to replace…' : 'Paste API key…'}
                        autoComplete="off"
                      />
                      <button
                        type="button"
                        className="btn small"
                        disabled={testing === p.id || (!keys[p.id].trim() && !info.set)}
                        onClick={() => testKey(p.id)}
                      >
                        {testing === p.id ? 'Testing…' : 'Test'}
                      </button>
                      {info.set && (
                        <button type="button" className="btn small danger" disabled={keyBusy} onClick={() => clearKey(p.id)}>
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              <button className="btn primary" disabled={keyBusy}>{keyBusy ? 'Saving…' : 'Save API Keys'}</button>
            </form>
          )}

          {activeTab === 'security' && (
            <div className="st-stack">
              {extras && (
                <form className="card" onSubmit={saveExtras}>
                  <div className="ap-card-head">
                    <div className="ap-card-head-left">
                      <span className="ap-card-ico" aria-hidden="true">
                        <TabIcon id="security" />
                      </span>
                      <div>
                        <h2>Messages &amp; Webhooks</h2>
                        <p className="ap-card-sub">Configure template links, AI pitch context, and CRM webhooks.</p>
                      </div>
                    </div>
                  </div>
                  <label>Booking link <span className="muted">(used as {'{booking_link}'} in templates)</span>
                    <input value={extras.booking_link} onChange={(e) => setExtras((x) => ({ ...x, booking_link: e.target.value }))} placeholder="https://cal.com/yourname/15min" />
                  </label>
                  <label>What you sell <span className="muted">(helps the AI write relevant personal lines)</span>
                    <textarea rows={3} value={extras.ai_pitch} onChange={(e) => setExtras((x) => ({ ...x, ai_pitch: e.target.value }))}
                      placeholder="e.g. We build fast websites and run Google Ads for real estate agents, starting at ₹15,000." />
                  </label>
                  <label>Webhook URL <span className="muted">(optional: send new leads and replies to Zapier, Make, n8n or your CRM)</span>
                    <input value={extras.webhook_url} onChange={(e) => setExtras((x) => ({ ...x, webhook_url: e.target.value }))} placeholder="https://hooks.zapier.com/…" />
                  </label>
                  {extras.webhook_secret && (
                    <p className="muted small">
                      Events: lead.created, lead.replied, lead.opted_out, lead.status_changed. Each POST is signed: header <code>X-LF-Signature</code> = sha256 HMAC of the body with secret <code>{extras.webhook_secret}</code>.
                    </p>
                  )}
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className="btn primary">Save</button>
                    {extras.webhook_url && <button type="button" className="btn" onClick={testWebhook}>Send test event</button>}
                  </div>
                </form>
              )}

              <form className="card" onSubmit={changePassword}>
                <div className="ap-card-head">
                  <div className="ap-card-head-left">
                    <span className="ap-card-ico" aria-hidden="true">
                      <TabIcon id="keys" />
                    </span>
                    <div>
                      <h2>Change Password</h2>
                      <p className="ap-card-sub">Update your account password to keep your workspace secure.</p>
                    </div>
                  </div>
                </div>
                <div className="two">
                  <label>Current password<input type="password" value={pw.current} onChange={(e) => setPw((x) => ({ ...x, current: e.target.value }))} autoComplete="current-password" required /></label>
                  <label>New password<input type="password" value={pw.password} onChange={(e) => setPw((x) => ({ ...x, password: e.target.value }))} autoComplete="new-password" minLength={8} required placeholder="At least 8 characters" /></label>
                </div>
                <button className="btn primary">Change Password</button>
              </form>
          </div>
        )}
      </div>
    </>
  );
}
