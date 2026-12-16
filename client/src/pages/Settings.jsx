import { useContext, useState } from 'react';
import { api } from '../api.js';
import { AppCtx } from '../ctx.js';
import { SearchSelect } from '../shared.jsx';

export default function Settings({ onSaved }) {
  const me = useContext(AppCtx);
  const u = me.user || {};
  const allTypes = me.businessTypes || [];
  const allCities = me.cities || [];

  const [form, setForm] = useState({
    name: u.name || '',
    company_name: u.company_name || '',
    industry: u.industry || 'real-estate',
    business_type: u.business_type || 'real estate agent',
    target_city: u.target_city || 'Gurgaon',
    target_area: u.target_area || '',
    followup_days: u.followup_days ?? 2,
    auto_load_details: Boolean(u.auto_load_details ?? true),
    page_size: u.page_size ?? 25,
  });
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState('');
  const [error, setError] = useState('');
  const [keys, setKeys] = useState({ places: '', serper: '', apollo: '', hunter: '' });
  const [keyBusy, setKeyBusy] = useState(false);
  const [testing, setTesting] = useState('');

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
    setFlash('');
    setError('');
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

  const saveKeys = async (e) => {
    e.preventDefault();
    setKeyBusy(true);
    setFlash('');
    setError('');
    try {
      const payload = {};
      for (const k of ['places', 'serper', 'apollo', 'hunter']) {
        if (keys[k].trim()) payload[k] = keys[k].trim();
      }
      await api.put('/settings/integrations', payload);
      setKeys({ places: '', serper: '', apollo: '', hunter: '' });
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
    setFlash('');
    setError('');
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
    setFlash('');
    setError('');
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
  ];

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Workspace &amp; Targeting Settings</h1>
          <p className="page-sub">Configure your industry, default search criteria, API keys, and outreach preferences.</p>
        </div>
      </div>

      {flash && <div className="flash">{flash}</div>}
      {error && <div className="flash err">{error}</div>}

      <div className="grid">
        <form className="card" onSubmit={save}>
        <h2>Profile &amp; Workspace</h2>
        <div className="two">
          <label>Your name <span className="muted">(used as {'{my_name}'} in templates)</span>
            <input value={form.name} onChange={set('name')} required />
          </label>
          <label>Company / Workspace name
            <input value={form.company_name} onChange={set('company_name')} placeholder="e.g. Apex Growth" />
          </label>
        </div>

        <h2 style={{ marginTop: 12 }}>Industry &amp; Lead Targeting</h2>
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

        <label>Default area or locality <span className="muted">(optional)</span>
          <input value={form.target_area} onChange={set('target_area')} placeholder="e.g. Sector 82, MIDC, Whitefield" />
        </label>

        <h2 style={{ marginTop: 12 }}>Outreach &amp; Display</h2>
        <div className="two">
          <label>Follow-up reminder after (days)
            <input type="number" min="0" max="90" value={form.followup_days} onChange={set('followup_days')} />
          </label>
          <label>Leads per page
            <input type="number" min="5" max="100" value={form.page_size} onChange={set('page_size')} />
          </label>
        </div>

        <label className="check" style={{ marginBottom: 16 }}>
          <input type="checkbox" checked={form.auto_load_details} onChange={(e) => setForm((f) => ({ ...f, auto_load_details: e.target.checked }))} />
          Automatically load live Google Maps details on the Leads page
        </label>

        <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button>
      </form>

      <form className="card" onSubmit={saveKeys}>
        <h2>API Keys &amp; Integrations</h2>
        <p className="muted small" style={{ marginBottom: 14 }}>
          Keys are encrypted at rest and used only for your workspace. Leave blank to keep your existing key.
        </p>

        {providers.map((p) => {
          const info = integrations[p.id] || {};
          return (
            <div key={p.id} style={{ marginBottom: 14, paddingBottom: 14, borderBottom: '1px solid #eef0f4' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <strong style={{ fontSize: 13 }}>{p.label}</strong>
                <span className="small muted">
                  {info.set ? `Saved (${info.preview})` : info.platform ? 'Using workspace default' : 'Not configured (Demo)'}
                </span>
              </div>
              <div className="muted small" style={{ marginBottom: 6 }}>{p.hint}</div>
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

        <button className="btn primary" disabled={keyBusy}>{keyBusy ? 'Saving…' : 'Save API keys'}</button>
      </form>
      </div>
    </>
  );
}
