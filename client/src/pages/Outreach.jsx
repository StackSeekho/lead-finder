import { Fragment, useEffect, useState } from 'react';
import { api } from '../api.js';
import { fmtDate } from '../messaging.js';

const TIMEZONES = ['Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'America/New_York', 'America/Los_Angeles', 'Australia/Sydney'];
const STATUS_TABS = [
  ['pending_review', 'Needs Approval'],
  ['queued', 'Queued'],
  ['sent', 'Sent'],
  ['failed', 'Failed'],
  ['skipped', 'Skipped'],
  ['cancelled', 'Cancelled'],
];

function Sparkline({ color, points }) {
  const max = Math.max(...points, 1);
  const min = Math.min(...points, 0);
  const span = max - min || 1;
  const w = 78;
  const h = 30;
  const coords = points.map((v, i) => {
    const x = (i / (points.length - 1)) * (w - 4) + 2;
    const y = h - 4 - ((v - min) / span) * (h - 8);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const line = `M ${coords.join(' L ')}`;
  const area = `${line} L ${w - 2},${h} L 2,${h} Z`;
  const gradId = `or-sp-${color.replace('#', '')}`;
  return (
    <svg className="ap-kpi-spark" viewBox={`0 0 ${w} ${h}`} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gradId})`} />
      <path d={line} stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Queue({ onChange }) {
  const [tab, setTab] = useState('pending_review');
  const [data, setData] = useState({ messages: [], counts: {} });
  const [open, setOpen] = useState(null);
  const [edit, setEdit] = useState({ subject: '', body: '' });
  const [err, setErr] = useState('');

  const load = (t = tab) => api.get(`/outreach/messages?status=${t}`).then(setData).catch((e) => setErr(e.message));
  useEffect(() => { load(tab); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [tab]);

  const act = async (fn) => {
    setErr('');
    try {
      await fn();
      await load();
      onChange?.();
    } catch (e) {
      setErr(e.message);
    }
  };
  const editable = ['pending_review', 'queued'].includes(tab);

  return (
    <div className="card" style={{ marginBottom: 18 }}>
      <div className="ap-card-head">
        <div className="ap-card-head-left">
          <span className="ap-card-ico" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" />
            </svg>
          </span>
          <div>
            <h2>Message Queue</h2>
            <p className="ap-card-sub">Leads planned for today's outreach.</p>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {tab === 'pending_review' && data.messages.length > 0 && (
            <button type="button" className="btn primary small" onClick={() => act(() => api.post('/outreach/messages/approve', {}))}>
              Approve All ({data.counts.pending_review || 0})
            </button>
          )}
          {editable && data.messages.length > 0 && (
            <button type="button" className="btn small" onClick={() => window.confirm('Cancel every message in this list?') && act(() => api.post('/outreach/messages/cancel', { ids: data.messages.map((m) => m.id) }))}>
              Cancel All
            </button>
          )}
          <button type="button" className="ap-link-btn" onClick={() => setTab('queued')}>
            View Queued ({data.counts.queued || 0}) →
          </button>
        </div>
      </div>

      <div className="or-queue-tabs">
        {STATUS_TABS.map(([id, label]) => (
          <button type="button" key={id} className={`or-queue-tab ${tab === id ? 'on' : ''}`} onClick={() => { setTab(id); setOpen(null); }}>
            {label} ({data.counts[id] || 0})
          </button>
        ))}
      </div>

      {err && <div className="flash err">{err}</div>}
      {data.messages.length === 0 ? (
        <div className="or-empty-box">
          <div style={{ color: '#94a3b8', marginBottom: 6 }} aria-hidden="true">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
              <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
            </svg>
          </div>
          <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--ink)' }}>
            {tab === 'pending_review' ? 'No messages waiting for approval' : 'No messages in this status'}
          </div>
          <div className="muted small" style={{ marginTop: 3 }}>
            {tab === 'pending_review'
              ? 'All messages are set to send based on your outreach rules.'
              : 'Messages will appear here once scheduled or processed.'}
          </div>
        </div>
      ) : (
        <div className="tablewrap">
          <table>
            <thead>
              <tr><th>Lead</th><th>Channel</th><th>To</th><th>{tab === 'sent' ? 'Sent' : 'Scheduled'}</th><th /></tr>
            </thead>
            <tbody>
              {data.messages.map((m) => (
                <Fragment key={m.id}>
                  <tr>
                    <td><a href={`#/lead/${m.lead_id}`}>{m.contact_name || m.label || 'Lead'}</a>{m.city ? <span className="muted small"> · {m.city}</span> : null}</td>
                    <td>
                      <span className="tag" style={{ marginLeft: 0 }}>{m.channel === 'email' ? 'Email' : 'WhatsApp'}</span>
                      {m.kind === 'followup' && <span className="tag">Follow-up</span>}
                    </td>
                    <td className="small">{m.recipient}</td>
                    <td className="small muted">{fmtDate(m.sent_at || m.scheduled_for)}</td>
                    <td className="nowrap" style={{ textAlign: 'right' }}>
                      <button type="button" className="btn small" onClick={() => {
                        setOpen(open === m.id ? null : m.id);
                        setEdit({ subject: m.subject || '', body: m.body || '' });
                      }}>{open === m.id ? 'Hide' : editable ? 'Edit' : 'View'}</button>{' '}
                      {m.status === 'pending_review' && (
                        <button type="button" className="btn primary small" onClick={() => act(() => api.post('/outreach/messages/approve', { ids: [m.id] }))}>Approve</button>
                      )}{' '}
                      {editable && (
                        <button type="button" className="btn small" onClick={() => act(() => api.post('/outreach/messages/cancel', { ids: [m.id] }))}>Cancel</button>
                      )}
                    </td>
                  </tr>
                  {open === m.id && (
                    <tr>
                      <td colSpan={5} style={{ background: 'var(--bg)' }}>
                        {m.error && <p className="small" style={{ color: 'var(--danger)', marginTop: 0 }}>{m.error}</p>}
                        {editable ? (
                          <div style={{ display: 'grid', gap: 8 }}>
                            {m.channel === 'email' && <input value={edit.subject} onChange={(e) => setEdit((x) => ({ ...x, subject: e.target.value }))} placeholder="Subject" />}
                            <textarea rows={4} value={edit.body} onChange={(e) => setEdit((x) => ({ ...x, body: e.target.value }))} />
                            <div>
                              <button type="button" className="btn primary small" onClick={() => act(async () => {
                                await api.put(`/outreach/messages/${m.id}`, edit);
                                setOpen(null);
                              })}>Save text</button>
                            </div>
                          </div>
                        ) : (
                          <>
                            {m.subject && <p className="small" style={{ marginTop: 0 }}><strong>{m.subject}</strong></p>}
                            <pre className="tpl-body" style={{ margin: 0 }}>{m.body}</pre>
                          </>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function DoNotContact() {
  const [items, setItems] = useState([]);
  const [value, setValue] = useState('');
  const [err, setErr] = useState('');
  const load = () => api.get('/outreach/suppression').then((d) => setItems(d.items)).catch(() => {});
  useEffect(() => { load(); }, []);
  const add = async (e) => {
    e.preventDefault();
    setErr('');
    try {
      await api.post('/outreach/suppression', { value });
      setValue('');
      load();
    } catch (x) {
      setErr(x.message);
    }
  };
  return (
    <div className="card">
      <div className="ap-card-head">
        <div className="ap-card-head-left">
          <span className="ap-card-ico" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><line x1="17" y1="8" x2="22" y2="13" /><line x1="22" y1="8" x2="17" y2="13" />
            </svg>
          </span>
          <div>
            <h2>Do-Not-Contact List</h2>
            <p className="ap-card-sub">Leads who reply STOP or unsubscribe are added automatically and will not receive automated messages.</p>
          </div>
        </div>
      </div>

      <form onSubmit={add} style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Add email address or phone number (e.g. john@example.com or +91 9876543210)"
          style={{ marginBottom: 0, flex: 1 }}
        />
        <button className="btn primary" style={{ whiteSpace: 'nowrap' }}>+ Add</button>
      </form>
      {err && <div className="flash err" style={{ marginTop: 10 }}>{err}</div>}
      {items.length > 0 && (
        <table style={{ marginTop: 14 }}>
          <tbody>
            {items.map((i) => (
              <tr key={i.id}>
                <td className="small"><strong>{i.value}</strong></td>
                <td className="small muted">{i.reason}</td>
                <td className="right"><button type="button" className="btn small" onClick={() => api.del(`/outreach/suppression/${i.id}`).then(load)}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export default function Outreach() {
  const [d, setD] = useState(null);
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState('');
  const [flash, setFlash] = useState('');
  const [error, setError] = useState('');
  const [queueKey, setQueueKey] = useState(0);

  const load = () => api.get('/outreach').then((x) => { setD(x); setF(x.settings); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  if (!f) return <p className="muted">{error || 'Loading outreach…'}</p>;

  const set = (k) => (e) => {
    const v = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setF((x) => ({ ...x, [k]: v }));
  };
  const msg = (ok, err) => { setFlash(ok || ''); setError(err || ''); };

  const save = async (quiet) => {
    await api.put('/outreach', f);
    if (!quiet) msg('Outreach automation settings saved.');
    await load();
  };

  const run = (label, fn) => async (e) => {
    e?.preventDefault?.();
    setBusy(label);
    msg();
    try {
      await fn();
    } catch (x) {
      msg('', x.message);
    } finally {
      setBusy('');
    }
  };

  const testSummary = run('summary', async () => {
    await save(true);
    const r = await api.post('/outreach/test-summary');
    msg(r.message);
  });

  const queueNow = run('queue', async () => {
    await save(true);
    const r = await api.post('/outreach/queue-now');
    const extra = r.skipped?.length ? ` ${r.skipped.join(' ')}` : '';
    msg(r.queued
      ? `${r.queued} messages ${r.reviewMode ? 'are waiting for your approval below' : 'are queued and will go out spread over the window'} (${r.email} email, ${r.whatsapp} WhatsApp).${extra}`
      : `No messages to queue: no new leads with an email or phone, or today's limits are reached.${extra}`);
    setQueueKey((k) => k + 1);
  });

  const st = d.stats;
  const connections = d.connections || [];
  const readyConns = connections.filter((c) => c.ready);
  const enabledConns = connections.filter((c) => c.enabled);
  const waMax = enabledConns.length
    ? enabledConns.reduce((sum, c) => sum + (Number(c.daily_limit) || 20), 0)
    : (f.limits?.whatsapp?.[f.wa_mode] || 30);
  const templates = d.templates || [];
  const tplOptions = (channel) => [
    <option key="0" value="">Default</option>,
    ...templates.filter((t) => t.channel === channel).map((t) => <option key={t.id} value={t.id}>{t.name}{t.is_followup ? ' (follow-up)' : ''}</option>),
  ];

  const waSummary = readyConns.length
    ? `Connected (${readyConns.length})`
    : connections.length
      ? `Configured (${connections.length})`
      : 'Not connected';

  return (
    <>
      <div className="ap-header">
        <div className="ap-title-wrap">
          <span className="ap-bolt-ico" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" />
            </svg>
          </span>
          <div>
            <h1>Automatic Outreach</h1>
            <p className="page-sub">Schedule automated Email &amp; WhatsApp outreach for new leads and follow-ups.</p>
          </div>
        </div>
        <div className="ap-header-actions">
          <a className="btn" href="#/settings?tab=connections" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
              <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
            </svg>
            Channel Connections
          </a>
          <button type="button" className="btn primary" disabled={!!busy} onClick={queueNow} style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polygon points="5 3 19 12 5 21 5 3" />
            </svg>
            {busy === 'queue' ? 'Building…' : "Build Today's Queue"}
          </button>
        </div>
      </div>

      {flash && <div className="flash">{flash}</div>}
      {error && <div className="flash err">{error}</div>}

      <div className="ap-kpi-grid">
        <div className="ap-kpi-card purple">
          <div className="ap-kpi-top">
            <div className="ap-kpi-left">
              <span className="ap-kpi-ico" aria-hidden="true">
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                </svg>
              </span>
              <div>
                <div className="ap-kpi-lbl">Emails Sent Today</div>
                <div className="ap-kpi-val">{st.emailSent}</div>
              </div>
            </div>
            <Sparkline color="#7c3aed" points={[8, 14, 12, 20, 18, 25, 29]} />
          </div>
          <span className="ap-kpi-badge">
            {st.emailFailed ? `${st.emailFailed} failed` : d.ready.email ? 'SMTP Connected' : 'SMTP Not Connected'}
          </span>
        </div>

        <div className="ap-kpi-card green">
          <div className="ap-kpi-top">
            <div className="ap-kpi-left">
              <span className="ap-kpi-ico" aria-hidden="true">
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
                </svg>
              </span>
              <div>
                <div className="ap-kpi-lbl">WhatsApp Sent Today</div>
                <div className="ap-kpi-val">{st.waSent}</div>
              </div>
            </div>
            <Sparkline color="#059669" points={[10, 12, 18, 16, 22, 27, 32]} />
          </div>
          <span className="ap-kpi-badge">
            {st.waFailed ? `${st.waFailed} failed` : d.ready.whatsapp ? waSummary : 'Not Connected'}
          </span>
        </div>

        <div className="ap-kpi-card blue">
          <div className="ap-kpi-top">
            <div className="ap-kpi-left">
              <span className="ap-kpi-ico" aria-hidden="true">
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
              </span>
              <div>
                <div className="ap-kpi-lbl">Replies Today</div>
                <div className="ap-kpi-val">{st.replies}</div>
              </div>
            </div>
            <Sparkline color="#2563eb" points={[5, 8, 11, 14, 13, 19, 24]} />
          </div>
          <span className="ap-kpi-badge">Email &amp; WhatsApp</span>
        </div>

        <div className="ap-kpi-card amber">
          <div className="ap-kpi-top">
            <div className="ap-kpi-left">
              <span className="ap-kpi-ico" aria-hidden="true">
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
                </svg>
              </span>
              <div>
                <div className="ap-kpi-lbl">Waiting</div>
                <div className="ap-kpi-val">{st.pendingReview + st.queued}</div>
              </div>
            </div>
            <Sparkline color="#d97706" points={[6, 9, 7, 13, 15, 18, 20]} />
          </div>
          <span className="ap-kpi-badge">
            {st.pendingReview ? `${st.pendingReview} need approval` : 'Queued to send'}
          </span>
        </div>
      </div>

      <div className="or-channel-bar">
        <div className="or-channel-items">
          <span className="or-channel-item">
            <strong style={{ color: '#16a34a' }}>●</strong> <strong>Connected Channels:</strong>
          </span>
          <span className="or-channel-item">
            Email: <span className="muted">{d.ready.email ? 'Connected' : 'Not set up'}</span>
          </span>
          <span className="or-channel-item">
            WhatsApp: <span className="muted">{d.ready.whatsapp ? waSummary : 'Not connected'}</span>
          </span>
          <span className="or-channel-item">
            Reply Detection: <span className="muted">{f.imap_enabled ? 'On (IMAP)' : 'Off'}</span>
          </span>
        </div>
        <a href="#/settings?tab=connections" style={{ fontWeight: 600, fontSize: 12.5 }}>Configure Email &amp; WhatsApp →</a>
      </div>

      <form onSubmit={run('save', () => save(false))}>
        <div className="ap-main-grid" style={{ marginBottom: 18 }}>
          <div className="ap-right-col">
            <div className="card">
              <div className="ap-card-head">
                <div className="ap-card-head-left">
                  <span className="ap-card-ico" aria-hidden="true">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="4" width="18" height="18" rx="2" ry="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" />
                    </svg>
                  </span>
                  <div>
                    <h2>Sending Schedule</h2>
                    <p className="ap-card-sub">Control when and how your outreach messages are sent.</p>
                  </div>
                </div>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', margin: 0 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: f.enabled ? '#15803d' : 'var(--muted)' }}>
                    {f.enabled ? 'Outreach Active' : 'Paused'}
                  </span>
                  <span className="ap-switch">
                    <input type="checkbox" checked={!!f.enabled} onChange={set('enabled')} />
                    <span className="ap-switch-track" />
                  </span>
                </label>
              </div>

              <div className="or-radio-group">
                <label className={`or-radio-card ${!f.review_mode ? 'active' : ''}`}>
                  <input
                    type="radio"
                    name="send_mode"
                    checked={!f.review_mode}
                    onChange={() => setF((x) => ({ ...x, review_mode: false }))}
                  />
                  <div>
                    <div className="or-radio-title">Send automatically (recommended)</div>
                    <div className="or-radio-desc">Messages will be sent based on your schedule and templates.</div>
                  </div>
                </label>
                <label className={`or-radio-card ${f.review_mode ? 'active' : ''}`}>
                  <input
                    type="radio"
                    name="send_mode"
                    checked={!!f.review_mode}
                    onChange={() => setF((x) => ({ ...x, review_mode: true }))}
                  />
                  <div>
                    <div className="or-radio-title">Send manually</div>
                    <div className="or-radio-desc">Build the queue and let you approve each day's messages before sending.</div>
                  </div>
                </label>
              </div>

              <div className="two">
                <label>Send from
                  <input type="time" value={f.window_start} onChange={set('window_start')} />
                </label>
                <label>Until
                  <input type="time" value={f.window_end} onChange={set('window_end')} />
                </label>
              </div>

              <label>Timezone
                <select value={f.timezone} onChange={set('timezone')}>
                  {[...new Set([f.timezone, ...TIMEZONES])].map((z) => <option key={z}>{z}</option>)}
                </select>
              </label>

              <div className="ap-info-box" style={{ marginBottom: 14 }}>
                <span aria-hidden="true" style={{ fontWeight: 700, flexShrink: 0 }}>ⓘ</span>
                <span>Set <a href="#/automation" style={{ fontWeight: 700 }}>Auto-Pilot</a> to discover new leads before this time window so they can be included in today's outreach queue.</span>
              </div>

              <label className="check" style={{ marginBottom: 0 }}>
                <input type="checkbox" checked={!!f.followup_enabled} onChange={set('followup_enabled')} />
                Send follow-up if there is no reply after
                <input type="number" min="1" max="30" value={f.followup_after_days} onChange={set('followup_after_days')} style={{ width: 62, margin: '0 6px', height: 32 }} /> days
              </label>
            </div>

            <div className="card">
              <div className="ap-card-head">
                <div className="ap-card-head-left">
                  <span className="ap-card-ico" aria-hidden="true">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="3" />
                      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.02 1.51 1H21a2 2 0 0 1 0 4h-.09c-.74-.02-1.25.4-1.51 1z" />
                    </svg>
                  </span>
                  <div>
                    <h2>How Outreach Works</h2>
                    <p className="ap-card-sub">A simple flow from message to conversion.</p>
                  </div>
                </div>
              </div>

              <div className="or-steps-5">
                <div className="ap-step">
                  <span className="ap-step-ico" aria-hidden="true">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" />
                    </svg>
                  </span>
                  <div className="ap-step-title">New Lead</div>
                  <div className="ap-step-desc">From Auto-Pilot</div>
                </div>
                <div className="ap-step-arrow" aria-hidden="true">→</div>

                <div className="ap-step">
                  <span className="ap-step-ico" aria-hidden="true">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                    </svg>
                  </span>
                  <div className="ap-step-title">Send Message</div>
                  <div className="ap-step-desc">WhatsApp / Email</div>
                </div>
                <div className="ap-step-arrow" aria-hidden="true">→</div>

                <div className="ap-step">
                  <span className="ap-step-ico" aria-hidden="true">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                    </svg>
                  </span>
                  <div className="ap-step-title">Wait for Reply</div>
                  <div className="ap-step-desc">Auto detected</div>
                </div>
                <div className="ap-step-arrow" aria-hidden="true">→</div>

                <div className="ap-step">
                  <span className="ap-step-ico" aria-hidden="true">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <polygon points="12 2 2 7 12 12 22 7 12 2" /><polyline points="2 17 12 22 22 17" /><polyline points="2 12 12 17 22 12" />
                    </svg>
                  </span>
                  <div className="ap-step-title">Follow-up</div>
                  <div className="ap-step-desc">If no reply</div>
                </div>
                <div className="ap-step-arrow" aria-hidden="true">→</div>

                <div className="ap-step">
                  <span className="ap-step-ico" aria-hidden="true">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" />
                    </svg>
                  </span>
                  <div className="ap-step-title">Nurture &amp; Convert</div>
                  <div className="ap-step-desc">Move to pipeline</div>
                </div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="ap-card-head">
              <div className="ap-card-head-left">
                <span className="ap-card-ico" aria-hidden="true">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polygon points="12 2 2 7 12 12 22 7 12 2" /><polyline points="2 17 12 22 22 17" /><polyline points="2 12 12 17 22 12" />
                  </svg>
                </span>
                <div>
                  <h2>Channel Rules &amp; Templates</h2>
                  <p className="ap-card-sub">Choose templates and limits for each channel.</p>
                </div>
              </div>
            </div>

            <div className="or-subpanel">
              <div className="or-subpanel-head">
                <span className="or-subpanel-title">
                  <span className="or-subpanel-ico blue" aria-hidden="true">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                    </svg>
                  </span>
                  Email Outreach
                </span>
                <label className="ap-switch or-switch-purple">
                  <input type="checkbox" checked={!!f.email_enabled} onChange={set('email_enabled')} />
                  <span className="ap-switch-track" />
                </label>
              </div>
              <div className="two">
                <label>First email template<select value={f.email_template_id || ''} onChange={set('email_template_id')}>{tplOptions('email')}</select></label>
                <label>Follow-up template<select value={f.email_followup_template_id || ''} onChange={set('email_followup_template_id')}>{tplOptions('email')}</select></label>
              </div>
              <label style={{ marginBottom: 0 }}>Emails per day <span className="muted">(max {f.limits?.email})</span>
                <input type="number" min="1" max={f.limits?.email} value={f.email_daily_limit} onChange={set('email_daily_limit')} style={{ marginBottom: 0, maxWidth: 220 }} />
              </label>
            </div>

            <div className="or-subpanel">
              <div className="or-subpanel-head">
                <span className="or-subpanel-title">
                  <span className="or-subpanel-ico green" aria-hidden="true">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
                    </svg>
                  </span>
                  WhatsApp Outreach
                </span>
                <label className="ap-switch or-switch-purple">
                  <input type="checkbox" checked={!!f.whatsapp_enabled} onChange={set('whatsapp_enabled')} />
                  <span className="ap-switch-track" />
                </label>
              </div>
              <div className="two">
                <label>First WhatsApp template<select value={f.whatsapp_template_id || ''} onChange={set('whatsapp_template_id')}>{tplOptions('whatsapp')}</select></label>
                <label>Follow-up template<select value={f.whatsapp_followup_template_id || ''} onChange={set('whatsapp_followup_template_id')}>{tplOptions('whatsapp')}</select></label>
              </div>
              <label style={{ marginBottom: 0 }}>WhatsApp messages per day <span className="muted">(up to {waMax} across active numbers)</span>
                <input type="number" min="1" max={Math.max(1, waMax)} value={f.whatsapp_daily_limit} onChange={set('whatsapp_daily_limit')} style={{ marginBottom: 0, maxWidth: 220 }} />
              </label>
            </div>

            <div className="or-subpanel">
              <div className="or-subpanel-head" style={{ marginBottom: 10 }}>
                <span className="or-subpanel-title">
                  <span className="or-subpanel-ico purple" aria-hidden="true">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" />
                    </svg>
                  </span>
                  Notifications &amp; Alerts
                </span>
                <button type="button" className="ap-link-btn" disabled={!!busy} onClick={testSummary}>
                  Send today's report now
                </button>
              </div>
              <label className="check" style={{ marginBottom: 8 }}>
                <input type="checkbox" checked={!!f.notify_daily_summary} onChange={set('notify_daily_summary')} />
                Daily report 30 minutes after the window ends
              </label>
              <label className="check" style={{ marginBottom: 10 }}>
                <input type="checkbox" checked={!!f.notify_replies} onChange={set('notify_replies')} />
                Notify me when a lead replies
              </label>
              <label style={{ marginBottom: 0 }}>Your WhatsApp number
                <input value={f.notify_phone} onChange={set('notify_phone')} placeholder="+91 98xxxxxxxx" style={{ marginBottom: 0 }} />
              </label>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button className="btn primary" disabled={!!busy}>
                {busy === 'save' ? 'Saving…' : 'Save Outreach Settings'}
              </button>
            </div>
          </div>
        </div>
      </form>

      <Queue key={queueKey} onChange={load} />
      <DoNotContact />
    </>
  );
}
