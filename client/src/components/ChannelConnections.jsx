import { Fragment, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { fmtDate } from '../messaging.js';

const SMTP_PRESETS = {
  gmail: { label: 'Gmail / Google Workspace', smtp_host: 'smtp.gmail.com', smtp_port: 465, smtp_secure: true, imap_host: 'imap.gmail.com', imap_port: 993, imap_secure: true },
  zoho: { label: 'Zoho Mail (India)', smtp_host: 'smtp.zoho.in', smtp_port: 465, smtp_secure: true, imap_host: 'imap.zoho.in', imap_port: 993, imap_secure: true },
  outlook: { label: 'Outlook / Microsoft 365', smtp_host: 'smtp.office365.com', smtp_port: 587, smtp_secure: false, imap_host: 'outlook.office365.com', imap_port: 993, imap_secure: true },
  hostinger: { label: 'Hostinger', smtp_host: 'smtp.hostinger.com', smtp_port: 465, smtp_secure: true, imap_host: 'imap.hostinger.com', imap_port: 993, imap_secure: true },
};

function PersonalQrPanel({ conn, onUpdated, onMsg }) {
  const [st, setSt] = useState(conn.personal || { status: 'not_linked' });
  const [busy, setBusy] = useState(false);
  const timer = useRef(null);

  const poll = () => {
    clearTimeout(timer.current);
    api.get(`/outreach/connections/${conn.id}/status`).then((s) => {
      setSt(s);
      if (['qr', 'connecting'].includes(s.status)) timer.current = setTimeout(poll, 2500);
      else if (s.status === 'connected') onUpdated?.();
    }).catch(() => {});
  };

  useEffect(() => {
    setSt(conn.personal || { status: 'not_linked' });
    if (['qr', 'connecting'].includes(conn.personal?.status)) poll();
    return () => clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conn.id]);

  const connect = async () => {
    setBusy(true);
    try {
      setSt(await api.post(`/outreach/connections/${conn.id}/connect`));
      timer.current = setTimeout(poll, 1500);
    } catch (e) {
      onMsg('', e.message);
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    clearTimeout(timer.current);
    if (!window.confirm(`Unlink "${conn.label}" from Lead Finder?`)) return;
    setBusy(true);
    try {
      setSt(await api.post(`/outreach/connections/${conn.id}/logout`));
      onUpdated?.();
    } finally {
      setBusy(false);
    }
  };

  if (st.status === 'connected') {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span className="tag" style={{ marginLeft: 0, background: '#ecfdf5', color: '#047857' }}>Connected +{st.me || conn.phone_number}</span>
        <button type="button" className="btn small" disabled={busy} onClick={logout}>Unlink</button>
      </div>
    );
  }
  if (st.status === 'qr') {
    return (
      <div style={{ display: 'grid', gap: 6 }}>
        <p className="small" style={{ margin: 0 }}>Scan in <strong>WhatsApp → Linked devices → Link a device</strong>:</p>
        {st.qr ? (
          <img
            src={st.qr}
            alt="WhatsApp QR code"
            width="230"
            height="230"
            style={{ background: '#fff', padding: 6, borderRadius: 10, border: '1px solid var(--border)', imageRendering: 'pixelated' }}
          />
        ) : (
          <span className="muted small">Generating QR…</span>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button type="button" className="btn small" disabled={busy} onClick={connect}>Refresh QR</button>
          <span className="muted small">QR refreshes automatically</span>
        </div>
      </div>
    );
  }
  if (st.status === 'connecting') {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span className="muted small">Connecting…</span>
        <button type="button" className="btn small" disabled={busy} onClick={logout}>Cancel</button>
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <span className="muted small">{st.status === 'disconnected' ? 'Disconnected' : 'Not linked'}</span>
      <button type="button" className="btn small primary" disabled={busy} onClick={connect}>
        {st.status === 'disconnected' ? 'Reconnect' : 'Link QR'}
      </button>
      {st.error && <span className="small" style={{ color: 'var(--danger)' }}>{st.error}</span>}
    </div>
  );
}

function ConnectionForm({ initial, onSave, onCancel, busy }) {
  const isNew = !initial.id;
  const [f, setF] = useState({
    label: initial.label || '',
    mode: initial.mode || 'cloud',
    enabled: initial.enabled ?? true,
    is_default: initial.is_default ?? false,
    cities: initial.cities || '',
    industries: initial.industries || '',
    daily_limit: initial.daily_limit ?? (initial.mode === 'personal' ? 20 : 50),
    cloud_phone_id: initial.cloud_phone_id || '',
    cloud_token: '',
    cloud_app_secret: '',
    cloud_template: initial.cloud_template || '',
    cloud_followup_template: initial.cloud_followup_template || '',
    cloud_notify_template: initial.cloud_notify_template || '',
    cloud_lang: initial.cloud_lang || 'en',
    cloud_params: initial.cloud_params || 'name',
  });

  const set = (k) => (e) => {
    const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setF((x) => ({ ...x, [k]: v }));
  };

  const submit = (e) => {
    e.preventDefault();
    onSave(f);
  };

  return (
    <form onSubmit={submit} style={{ padding: 16, border: '1px solid var(--accent)', borderRadius: 10, background: '#fafcff', marginBottom: 16 }}>
      <h3 style={{ marginTop: 0 }}>{isNew ? `New ${f.mode === 'cloud' ? 'WhatsApp Cloud API' : 'Personal WhatsApp (QR)'} connection` : `Edit "${initial.label}"`}</h3>

      <div className="two">
        <label>Connection name / label
          <input value={f.label} onChange={set('label')} required placeholder={f.mode === 'cloud' ? 'e.g. Gurgaon Real Estate Cloud' : 'e.g. Sales Personal #1'} />
        </label>
        <label>Daily message limit <span className="muted">(max {f.mode === 'cloud' ? 1000 : 30})</span>
          <input type="number" min="1" max={f.mode === 'cloud' ? 1000 : 30} value={f.daily_limit} onChange={set('daily_limit')} />
        </label>
      </div>

      <div className="two">
        <label>Target locations / cities <span className="muted">(comma-separated, blank = all)</span>
          <input value={f.cities} onChange={set('cities')} placeholder="e.g. Gurgaon, Noida, Delhi" />
        </label>
        <label>Target industries / types <span className="muted">(comma-separated, blank = all)</span>
          <input value={f.industries} onChange={set('industries')} placeholder="e.g. real estate agent, builder" />
        </label>
      </div>

      <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginBottom: 12 }}>
        <label className="check" style={{ margin: 0 }}>
          <input type="checkbox" checked={!!f.enabled} onChange={set('enabled')} /> Active for automation
        </label>
        <label className="check" style={{ margin: 0 }}>
          <input type="checkbox" checked={!!f.is_default} onChange={set('is_default')} /> Default fallback number (if no location/industry matches)
        </label>
      </div>

      {f.mode === 'cloud' && (
        <>
          <div className="two">
            <label>Phone number ID
              <input value={f.cloud_phone_id} onChange={set('cloud_phone_id')} placeholder="from WhatsApp Manager → API setup" />
            </label>
            <label>Permanent access token {initial.cloud_token_preview && <span className="muted">({initial.cloud_token_preview})</span>}
              <input type="password" value={f.cloud_token} onChange={set('cloud_token')} placeholder={initial.cloud_token_preview ? 'Leave blank to keep' : 'Paste Meta token'} autoComplete="new-password" />
            </label>
          </div>
          <div className="two">
            <label>First message template name
              <input value={f.cloud_template} onChange={set('cloud_template')} placeholder="lead_intro" />
            </label>
            <label>Follow-up template name
              <input value={f.cloud_followup_template} onChange={set('cloud_followup_template')} placeholder="lead_followup" />
            </label>
          </div>
          <div className="two">
            <label>Template language
              <input value={f.cloud_lang} onChange={set('cloud_lang')} placeholder="en" />
            </label>
            <label>Template variables
              <input value={f.cloud_params} onChange={set('cloud_params')} placeholder="name,city,my_name" />
            </label>
          </div>
          <div className="two">
            <label>Notification template <span className="muted">(optional)</span>
              <input value={f.cloud_notify_template} onChange={set('cloud_notify_template')} placeholder="owner_alert" />
            </label>
            <label>App secret {initial.cloud_app_secret_set && <span className="muted">(saved)</span>}
              <input type="password" value={f.cloud_app_secret} onChange={set('cloud_app_secret')} placeholder={initial.cloud_app_secret_set ? 'Leave blank to keep' : 'Meta app secret'} autoComplete="new-password" />
            </label>
          </div>
          {initial.webhook_url && (
            <div className="two">
              <label>Webhook URL<input readOnly value={initial.webhook_url} onFocus={(e) => e.target.select()} /></label>
              <label>Verify token<input readOnly value={initial.cloud_verify_token || ''} onFocus={(e) => e.target.select()} /></label>
            </div>
          )}
        </>
      )}

      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <button className="btn primary small" disabled={busy}>{busy ? 'Saving…' : isNew ? 'Add connection' : 'Save changes'}</button>
        <button type="button" className="btn small" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function ConnectionsTable({ title, subtitle, mode, items, busy, onAdd, onEdit, onTest, onDelete, onUpdated, onMsg }) {
  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
        <div>
          <h2 style={{ margin: 0 }}>{title}</h2>
          <p className="muted small" style={{ margin: '2px 0 0' }}>{subtitle}</p>
        </div>
        <button type="button" className={`btn small ${mode === 'cloud' ? 'primary' : ''}`} onClick={onAdd}>
          {mode === 'cloud' ? '+ Add Cloud API number' : '+ Add Personal WhatsApp (QR)'}
        </button>
      </div>

      {items.length === 0 ? (
        <p className="muted small" style={{ margin: 0 }}>
          No {mode === 'cloud' ? 'Cloud API' : 'Personal QR'} connections added yet.
        </p>
      ) : (
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Label</th>
                <th>{mode === 'cloud' ? 'Phone ID & Template' : 'WhatsApp Link / QR'}</th>
                <th>Locations</th>
                <th>Industries</th>
                <th>Limit</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((c) => (
                <Fragment key={c.id}>
                  <tr>
                    <td>
                      <strong>{c.label}</strong>
                      {c.is_default && <span className="tag">Default</span>}
                    </td>
                    <td className="small">
                      {mode === 'cloud' ? (
                        <div>
                          <div>ID: <code>{c.cloud_phone_id || '—'}</code></div>
                          <div className="muted">Template: {c.cloud_template || '—'}</div>
                        </div>
                      ) : (
                        <PersonalQrPanel conn={c} onUpdated={onUpdated} onMsg={onMsg} />
                      )}
                    </td>
                    <td className="small">{c.cities || <span className="muted">All</span>}</td>
                    <td className="small">{c.industries || <span className="muted">All</span>}</td>
                    <td className="small nowrap">{c.daily_limit}/day</td>
                    <td className="small nowrap">
                      {!c.enabled
                        ? <span className="tag warn" style={{ marginLeft: 0 }}>Paused</span>
                        : c.ready
                          ? <span className="tag" style={{ marginLeft: 0, background: '#ecfdf5', color: '#047857' }}>Ready</span>
                          : <span className="tag" style={{ marginLeft: 0 }}>Pending setup</span>}
                    </td>
                    <td className="nowrap" style={{ textAlign: 'right' }}>
                      <button type="button" className="btn small" disabled={!!busy} onClick={() => onEdit(c)}>Edit</button>{' '}
                      <button type="button" className="btn small" disabled={!!busy || !c.ready} onClick={() => onTest(c)}>
                        {busy === `test-${c.id}` ? 'Testing…' : 'Test'}
                      </button>{' '}
                      <button type="button" className="btn small danger" disabled={!!busy} onClick={() => onDelete(c)}>Delete</button>
                    </td>
                  </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function ChannelConnections({ onMsg }) {
  const [d, setD] = useState(null);
  const [f, setF] = useState(null);
  const [connections, setConnections] = useState([]);
  const [secrets, setSecrets] = useState({ smtp_pass: '', imap_pass: '' });
  const [busy, setBusy] = useState('');
  const [editing, setEditing] = useState(null);

  const load = () => api.get('/outreach').then((x) => {
    setD(x);
    setF(x.settings);
    setConnections(x.connections || []);
  }).catch((e) => onMsg('', e.message));

  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  if (!f) return <p className="muted">Loading messaging connections…</p>;

  const set = (k) => (e) => {
    const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setF((x) => ({ ...x, [k]: v }));
  };

  const saveEmail = async (quiet) => {
    const body = { ...f };
    if (secrets.smtp_pass.trim()) body.smtp_pass = secrets.smtp_pass.trim();
    if (secrets.imap_pass.trim()) body.imap_pass = secrets.imap_pass.trim();
    await api.put('/outreach', body);
    setSecrets({ smtp_pass: '', imap_pass: '' });
    if (!quiet) onMsg('Email (SMTP & IMAP) settings saved.');
    await load();
  };

  const run = (label, fn) => async (e) => {
    e?.preventDefault?.();
    setBusy(label);
    onMsg('', '');
    try {
      await fn();
    } catch (x) {
      onMsg('', x.message);
    } finally {
      setBusy('');
    }
  };

  const testEmail = (path) => run(path, async () => {
    await saveEmail(true);
    const r = await api.post(path);
    onMsg(r.message, '');
  });

  const saveConnection = (payload) => run('conn-save', async () => {
    if (editing?.id) {
      await api.put(`/outreach/connections/${editing.id}`, payload);
      onMsg('WhatsApp connection updated.');
    } else {
      await api.post('/outreach/connections', payload);
      onMsg('WhatsApp connection added.');
    }
    setEditing(null);
    await load();
  })();

  const deleteConnection = (c) => run(`del-${c.id}`, async () => {
    if (!window.confirm(`Delete "${c.label}"?`)) return;
    await api.del(`/outreach/connections/${c.id}`);
    onMsg(`Deleted "${c.label}".`);
    await load();
  })();

  const testConnection = (c) => run(`test-${c.id}`, async () => {
    const r = await api.post(`/outreach/connections/${c.id}/test`);
    onMsg(r.message);
  })();

  const applyPreset = (id) => {
    const p = SMTP_PRESETS[id];
    if (!p) return;
    const { label, ...vals } = p;
    setF((x) => ({ ...x, ...vals, imap_user: x.imap_user || x.smtp_user }));
  };

  const cloudConns = connections.filter((c) => c.mode === 'cloud');
  const personalConns = connections.filter((c) => c.mode === 'personal');
  const readyCount = connections.filter((c) => c.ready).length;

  return (
    <>
      <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)', marginBottom: 16 }}>
        <div className="stat-card">
          <div className="stat-label">Cloud API Numbers</div>
          <div className="stat-value" style={{ fontSize: 18 }}>{cloudConns.filter((c) => c.ready).length} / {cloudConns.length} ready</div>
          <div className="stat-foot">Official Meta Business numbers</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Personal QR Numbers</div>
          <div className="stat-value" style={{ fontSize: 18 }}>{personalConns.filter((c) => c.ready).length} / {personalConns.length} linked</div>
          <div className="stat-foot">Linked WhatsApp Web sessions</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Email (SMTP)</div>
          <div className="stat-value" style={{ fontSize: 18 }}>{d.ready.email ? 'Connected' : 'Not connected'}</div>
          <div className="stat-foot">{f.smtp_host ? `${f.smtp_host}:${f.smtp_port}` : 'Configure SMTP below'}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Total WhatsApp Ready</div>
          <div className="stat-value" style={{ fontSize: 18 }}>{readyCount} active</div>
          <div className="stat-foot">Auto-routed by city &amp; industry</div>
        </div>
      </div>

      {editing && (
        <ConnectionForm
          initial={editing}
          busy={busy === 'conn-save'}
          onSave={saveConnection}
          onCancel={() => setEditing(null)}
        />
      )}

      <ConnectionsTable
        title="WhatsApp Cloud API Connections"
        subtitle="Connect one or more official Meta WhatsApp Cloud API numbers and assign each to specific locations or industries."
        mode="cloud"
        items={cloudConns}
        busy={busy}
        onAdd={() => setEditing({ mode: 'cloud' })}
        onEdit={setEditing}
        onTest={testConnection}
        onDelete={deleteConnection}
        onUpdated={load}
        onMsg={onMsg}
      />

      <ConnectionsTable
        title="Personal WhatsApp (QR) Connections"
        subtitle="Link one or more personal WhatsApp numbers via QR code and assign each to specific locations or industries."
        mode="personal"
        items={personalConns}
        busy={busy}
        onAdd={() => setEditing({ mode: 'personal' })}
        onEdit={setEditing}
        onTest={testConnection}
        onDelete={deleteConnection}
        onUpdated={load}
        onMsg={onMsg}
      />

      <form className="card" onSubmit={run('save-email', () => saveEmail(false))}>
        <h2>Email Connection (SMTP &amp; IMAP)</h2>
        <p className="muted small" style={{ marginBottom: 12 }}>
          Connect your email account once to send automated outreach and detect replies automatically.
        </p>

        <div className="two">
          <div>
            <label>Quick setup preset
              <select value="" onChange={(e) => applyPreset(e.target.value)}>
                <option value="">Choose your email provider…</option>
                {Object.entries(SMTP_PRESETS).map(([id, p]) => <option key={id} value={id}>{p.label}</option>)}
              </select>
            </label>
            <div className="two">
              <label>SMTP server<input value={f.smtp_host} onChange={set('smtp_host')} placeholder="smtp.gmail.com" /></label>
              <label>Port<input type="number" value={f.smtp_port} onChange={set('smtp_port')} /></label>
            </div>
            <label className="check"><input type="checkbox" checked={!!f.smtp_secure} onChange={set('smtp_secure')} /> Use SSL (port 465)</label>
            <div className="two">
              <label>SMTP username<input value={f.smtp_user} onChange={set('smtp_user')} autoComplete="off" /></label>
              <label>SMTP password {f.smtp_pass_set && <span className="muted">(saved)</span>}
                <input
                  type="password"
                  value={secrets.smtp_pass}
                  onChange={(e) => setSecrets((s) => ({ ...s, smtp_pass: e.target.value }))}
                  placeholder={f.smtp_pass_set ? '••••••••' : 'App password'}
                  autoComplete="new-password"
                />
              </label>
            </div>
            <div className="two">
              <label>From name<input value={f.from_name} onChange={set('from_name')} placeholder="Your name or company" /></label>
              <label>From email<input value={f.from_email} onChange={set('from_email')} placeholder="you@yourdomain.com" /></label>
            </div>
            <button type="button" className="btn small" disabled={!!busy} onClick={testEmail('/outreach/test-email')}>
              {busy === '/outreach/test-email' ? 'Testing…' : 'Save & send test email'}
            </button>
          </div>

          <div>
            <h3 style={{ marginTop: 0 }}>Reply detection (IMAP)</h3>
            <label className="check">
              <input type="checkbox" checked={!!f.imap_enabled} onChange={set('imap_enabled')} />
              Check my inbox every 5 minutes for replies
            </label>
            <div className="two">
              <label>IMAP server<input value={f.imap_host} onChange={set('imap_host')} placeholder="imap.gmail.com" /></label>
              <label>Port<input type="number" value={f.imap_port} onChange={set('imap_port')} /></label>
            </div>
            <div className="two">
              <label>IMAP username<input value={f.imap_user} onChange={set('imap_user')} autoComplete="off" /></label>
              <label>IMAP password {f.imap_pass_set && <span className="muted">(saved)</span>}
                <input
                  type="password"
                  value={secrets.imap_pass}
                  onChange={(e) => setSecrets((s) => ({ ...s, imap_pass: e.target.value }))}
                  placeholder={f.imap_pass_set ? '••••••••' : 'Usually the same app password'}
                  autoComplete="new-password"
                />
              </label>
            </div>
            {f.imap_checked_at && (
              <p className="muted small">
                Last checked {fmtDate(f.imap_checked_at)}
                {f.imap_error ? <> — <span style={{ color: 'var(--danger)' }}>{f.imap_error}</span></> : ''}
              </p>
            )}
            <button type="button" className="btn small" disabled={!!busy} onClick={testEmail('/outreach/test-imap')}>
              {busy === '/outreach/test-imap' ? 'Testing…' : 'Save & test IMAP'}
            </button>
          </div>
        </div>

        <div style={{ marginTop: 14 }}>
          <button className="btn primary small" disabled={!!busy}>{busy === 'save-email' ? 'Saving…' : 'Save email settings'}</button>
        </div>
      </form>
    </>
  );
}
