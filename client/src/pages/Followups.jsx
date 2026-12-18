import { useContext, useEffect, useState } from 'react';
import { api, qs } from '../api.js';
import { AppCtx } from '../ctx.js';
import { go } from '../router.js';
import { fillTemplate, fmtDate, mailLink, waLink } from '../messaging.js';
import { ScorePill } from './Search.jsx';
import { SourceBadge, TemplatePicker, defaultTemplate, useGoogleDetails, useTemplates } from '../shared.jsx';

const TABS = [
  ['all', 'All Follow-ups'],
  ['today', 'Today'],
  ['overdue', 'Overdue'],
  ['upcoming', 'Upcoming'],
  ['completed', 'Completed'],
];

const BIZ_ICONS = [
  'M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  'M3 21h18M5 21V7l8-4v18m6 0V11l-6-4M9 9v.01M9 12v.01M9 15v.01',
  'M19 21V5a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5',
];

const FILTER_KEYS = ['city', 'area', 'status', 'source_type', 'lead_id', 'has_phone', 'has_email', 'q'];

export default function Followups({ query }) {
  const me = useContext(AppCtx);
  const tab = TABS.some(([id]) => id === query.tab) ? query.tab : 'all';
  const page = Number(query.page || 1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [filters, setFilters] = useState(() => Object.fromEntries(FILTER_KEYS.map((k) => [k, query[k] || ''])));
  const [selected, setSelected] = useState({});
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState(null);
  const [sendModal, setSendModal] = useState(null);
  const [connections, setConnections] = useState([]);
  const [chosenConnId, setChosenConnId] = useState('');

  const templates = useTemplates();
  const [waId, setWaId] = useState(0);
  const [emId, setEmId] = useState(0);

  const activeParams = Object.fromEntries(FILTER_KEYS.map((k) => [k, query[k] || '']));
  const listKey = JSON.stringify([tab, activeParams, page]);

  const reload = () => {
    api.get('/followups' + qs({ tab, ...activeParams, page }))
      .then((r) => { setData(r); setSelected({}); })
      .catch((e) => setError(e.message));
  };

  useEffect(() => {
    setFilters(Object.fromEntries(FILTER_KEYS.map((k) => [k, query[k] || ''])));
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listKey]);

  useEffect(() => {
    if (templates.length) {
      setWaId(defaultTemplate(templates, 'whatsapp', true));
      setEmId(defaultTemplate(templates, 'email', true));
    }
  }, [templates]);

  useEffect(() => {
    api.get('/outreach/connections').then((d) => setConnections(d.connections || [])).catch(() => {});
  }, []);

  const leads = data?.leads || [];
  const googleIds = leads.filter((l) => l.source_type === 'google' || !l.source_type).map((l) => l.place_id);
  const google = useGoogleDetails(googleIds, me.settings.autoLoadDetails);

  const setF = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }));
  const applyFilters = (e) => {
    e?.preventDefault();
    setDrawerOpen(false);
    go('/followups', { tab, ...filters });
  };
  const resetFilters = () => {
    setDrawerOpen(false);
    go('/followups', { tab });
  };

  const selectedIds = Object.keys(selected).filter((id) => selected[id]).map(Number);
  const activeCount = FILTER_KEYS.filter((k) => Boolean(activeParams[k])).length;

  const markDone = async (ids) => {
    if (!ids.length) return;
    setBusy(true);
    try {
      await Promise.all(ids.map((id) => api.post(`/leads/${id}/followup`, { date: '', note: '' })));
      setFlash(`Marked ${ids.length} follow-up(s) completed.`);
      reload();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const openReschedule = (ids, existingLead = null) => {
    const dt = existingLead?.next_followup_at ? new Date(existingLead.next_followup_at) : new Date(Date.now() + 86400000);
    const pad = (n) => String(n).padStart(2, '0');
    setModal({
      ids,
      date: `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`,
      time: existingLead?.next_followup_at ? `${pad(dt.getHours())}:${pad(dt.getMinutes())}` : '10:00',
      note: existingLead?.followup_note || '',
    });
  };

  const saveReschedule = async (e) => {
    e.preventDefault();
    setBusy(true);
    const iso = new Date(`${modal.date}T${modal.time || '10:00'}`).toISOString();
    try {
      await Promise.all(modal.ids.map((id) => api.post(`/leads/${id}/followup`, { date: iso, note: modal.note })));
      setFlash(`Scheduled follow-up for ${modal.ids.length} lead(s) on ${fmtDate(iso)}.`);
      setModal(null);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const bulkSend = async (e) => {
    e.preventDefault();
    if (!selectedIds.length || !sendModal?.channels?.length) return;
    setBusy(true);
    try {
      const r = await api.post('/leads/bulk-send', {
        leadIds: selectedIds,
        channels: sendModal.channels,
        waTemplateId: waId,
        emTemplateId: emId,
        connectionId: chosenConnId ? Number(chosenConnId) : undefined,
      });
      setFlash(`Sent ${r.sent}${r.skipped ? `, ${r.skipped} skipped` : ''}${r.failed ? `, ${r.failed} failed` : ''}.`);
      if (r.error) setError(r.error);
      setSendModal(null);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const sendRow = async (lead, g, channel) => {
    if (channel === 'whatsapp') {
      const t = templates.find((x) => x.id === waId);
      const phone = lead.phone || g?.phoneIntl || g?.phone;
      const link = waLink(phone, fillTemplate(t?.body || 'Hi {name}, just following up!', lead, g, me.settings.myName));
      if (!link) return alert('No phone number for this lead.');
      window.open(link, '_blank', 'noopener');
      await api.post(`/leads/${lead.id}/contact`, { channel: 'whatsapp', template_id: t?.id }).catch(() => {});
    } else {
      const t = templates.find((x) => x.id === emId);
      if (!lead.email) return alert('No email address on this lead.');
      window.location.href = mailLink(
        lead.email,
        fillTemplate(t?.subject || 'Following up', lead, g, me.settings.myName),
        fillTemplate(t?.body || 'Hi {name}, just following up.', lead, g, me.settings.myName)
      );
      await api.post(`/leads/${lead.id}/contact`, { channel: 'email', template_id: t?.id }).catch(() => {});
    }
  };

  const nameOf = (l) => {
    const g = google.details[l.place_id];
    return l.label || l.contact_name || g?.name || (google.state === 'loading' && l.place_id ? 'Loading…' : `Lead #${l.id}`);
  };

  const cnt = data?.counts || { all: 0, today: 0, overdue: 0, upcoming: 0, completed: 0 };
  const pageSize = data?.pageSize || me.settings.pageSize || 25;
  const pages = data ? Math.max(1, Math.ceil(data.total / pageSize)) : 1;
  const todayStr = new Date().toISOString().slice(0, 10);

  return (
    <>
      <div className="page-head" style={{ alignItems: 'center', marginBottom: 14 }}>
        <div>
          <h1 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2.2">
              <rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" />
            </svg>
            <span>Follow-ups</span>
          </h1>
          <p className="page-sub">Never miss a conversation. Manage and track all your lead follow-ups in one place.</p>
        </div>

        <div className="mini-kpis">
          <div className="mini-kpi">
            <div className="mini-kpi-ico kpi-ico purple">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /></svg>
            </div>
            <div><div className="mini-kpi-lbl">Total Follow-ups</div><div className="mini-kpi-val">{cnt.all}</div></div>
          </div>
          <div className="mini-kpi">
            <div className="mini-kpi-ico kpi-ico blue">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 3" /></svg>
            </div>
            <div><div className="mini-kpi-lbl">Due Today</div><div className="mini-kpi-val">{cnt.today}</div></div>
          </div>
          <div className="mini-kpi">
            <div className="mini-kpi-ico kpi-ico" style={{ background: '#fef2f2', color: '#dc2626' }}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg>
            </div>
            <div><div className="mini-kpi-lbl">Overdue</div><div className="mini-kpi-val" style={{ color: '#dc2626' }}>{cnt.overdue}</div></div>
          </div>
          <div className="mini-kpi">
            <div className="mini-kpi-ico kpi-ico green">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 6L9 17l-5-5" /></svg>
            </div>
            <div><div className="mini-kpi-lbl">Upcoming</div><div className="mini-kpi-val" style={{ color: '#16a34a' }}>{cnt.upcoming}</div></div>
          </div>
        </div>
      </div>

      <div className="source-tabs" style={{ marginBottom: 10 }}>
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`source-tab ${tab === id ? 'on' : ''}`}
            onClick={() => go('/followups', { ...activeParams, tab: id })}
          >
            <span>{label} ({cnt[id] ?? 0})</span>
          </button>
        ))}
      </div>

      <div className="bulk-bar" style={{ marginBottom: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className={`btn small ${activeCount > 0 ? 'primary' : ''}`} onClick={() => setDrawerOpen(true)}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" /></svg>
            <span>Filters</span>
            {activeCount > 0 && <span className="badge" style={{ background: 'rgba(255,255,255,0.22)', color: '#fff', padding: '0 6px' }}>{activeCount}</span>}
          </button>
          <select value={filters.status} onChange={(e) => go('/followups', { tab, ...activeParams, status: e.target.value })} style={{ width: 'auto', margin: 0, height: 34, padding: '4px 10px', fontSize: 13 }}>
            <option value="">All Status</option>
            {me.statuses.map((s) => <option key={s}>{s}</option>)}
          </select>
          <select value={filters.source_type} onChange={(e) => go('/followups', { tab, ...activeParams, source_type: e.target.value })} style={{ width: 'auto', margin: 0, height: 34, padding: '4px 10px', fontSize: 13 }}>
            <option value="">All Sources</option>
            <option value="google">Google Maps</option>
            <option value="indiamart">IndiaMART</option>
            <option value="tradeindia">TradeIndia</option>
            <option value="linkedin">LinkedIn</option>
            <option value="justdial">Justdial</option>
            <option value="sulekha">Sulekha</option>
            <option value="apollo">Apollo.io</option>
          </select>
          {activeCount > 0 && <button type="button" className="btn small" onClick={resetFilters}>Reset</button>}
        </div>

        {selectedIds.length > 0 && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <span className="small muted" style={{ alignSelf: 'center', fontWeight: 600 }}>{selectedIds.length} selected:</span>
            <button type="button" className="btn small wa" disabled={busy} onClick={() => setSendModal({ channels: ['whatsapp'] })}>Send WhatsApp</button>
            <button type="button" className="btn small" disabled={busy} onClick={() => setSendModal({ channels: ['email'] })}>Send Email</button>
            <button type="button" className="btn small primary" disabled={busy} onClick={() => markDone(selectedIds)}>Mark Done</button>
            <button type="button" className="btn small" disabled={busy} onClick={() => openReschedule(selectedIds)}>Reschedule</button>
          </div>
        )}
      </div>

      {(cnt.today > 0 || cnt.overdue > 0) && (
        <div className="flash" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <span>
            <strong>{cnt.today}</strong> follow-up(s) due today
            {cnt.overdue > 0 ? <>, including <strong style={{ color: '#dc2626' }}>{cnt.overdue} overdue</strong></> : null}.
          </span>
        </div>
      )}

      {flash && <div className="flash">{flash}</div>}
      {error && <div className="flash err">{error}</div>}

      {data && !leads.length ? (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            No follow-ups in this view. Schedule one from <a href="#/leads">Leads</a> using the calendar button on any lead.
          </p>
        </div>
      ) : leads.length > 0 && (
        <>
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th style={{ width: 32 }}>
                    <input
                      type="checkbox"
                      style={{ width: 'auto', margin: 0 }}
                      checked={leads.length > 0 && leads.every((l) => selected[l.id])}
                      onChange={(e) => {
                        const next = {};
                        for (const l of leads) next[l.id] = e.target.checked;
                        setSelected(next);
                      }}
                    />
                  </th>
                  <th>Actions</th>
                  <th>#</th>
                  <th>Lead / Business</th>
                  <th>Source</th>
                  <th>Phone / Email</th>
                  <th>Follow-up Note</th>
                  <th>Due Date &amp; Time</th>
                </tr>
              </thead>
              <tbody>
                {leads.map((l, idx) => {
                  const g = google.details[l.place_id];
                  const phone = l.phone || g?.phone || g?.phoneIntl || '';
                  const dueIso = l.next_followup_at || l.last_contacted_at || '';
                  const isOver = l.next_followup_at ? l.next_followup_at.slice(0, 10) < todayStr : (l.last_contacted_at && l.last_contacted_at.slice(0, 10) < todayStr);
                  return (
                    <tr key={l.id}>
                      <td>
                        <input
                          type="checkbox"
                          style={{ width: 'auto', margin: 0 }}
                          checked={Boolean(selected[l.id])}
                          onChange={(e) => setSelected((s) => ({ ...s, [l.id]: e.target.checked }))}
                        />
                      </td>
                      <td className="nowrap">
                        <div style={{ display: 'inline-flex', gap: 5 }}>
                          <button type="button" className="act-ico wa" title="Send WhatsApp" onClick={() => sendRow(l, g, 'whatsapp')}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M12.031 2c-5.516 0-9.969 4.453-9.969 9.969 0 1.766.469 3.484 1.344 5L2 22l5.156-1.344c1.469.797 3.141 1.219 4.875 1.219 5.516 0 9.969-4.453 9.969-9.969S17.547 2 12.031 2zm5.813 14.125c-.25.703-1.438 1.344-2 1.422-.516.078-1.172.109-1.891-.125-.438-.141-1-.328-1.719-.641-3.031-1.313-5-4.375-5.156-4.578-.156-.203-1.234-1.641-1.234-3.125s.781-2.219 1.063-2.516c.281-.297.609-.375.813-.375.203 0 .406 0 .578.016.188.016.438-.078.688.516.25.609.859 2.094.938 2.25.078.156.125.344.016.547-.109.203-.156.344-.313.516-.156.172-.328.391-.469.516-.156.156-.313.328-.141.625.172.297.766 1.266 1.641 2.047 1.125 1 2.078 1.313 2.375 1.469.297.156.469.125.641-.078.172-.203.734-.859.938-1.156.203-.297.391-.25.656-.156.266.094 1.688.797 1.984.938.297.141.484.219.563.344.078.125.078.734-.172 1.438z" /></svg>
                          </button>
                          <button type="button" className="act-ico" title={l.email ? 'Send Email' : 'No email address on this lead'} disabled={!l.email} onClick={() => sendRow(l, g, 'email')}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" /><polyline points="22,6 12,13 2,6" /></svg>
                          </button>
                          {l.next_followup_at && (
                            <button type="button" className="act-ico" title="Mark follow-up done" onClick={() => markDone([l.id])}>✓</button>
                          )}
                          <button type="button" className="act-ico" title="Reschedule" onClick={() => openReschedule([l.id], l)}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></svg>
                          </button>
                          <a href={`#/lead/${l.id}`} className="act-ico" title="Lead details">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></svg>
                          </a>
                        </div>
                      </td>
                      <td className="muted small nowrap">{(page - 1) * pageSize + idx + 1}</td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                          <div className={`biz-ico c${idx % 5}`}>
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d={BIZ_ICONS[idx % BIZ_ICONS.length]} /></svg>
                          </div>
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <a href={`#/lead/${l.id}`}><strong>{nameOf(l)}</strong></a>
                              <ScorePill score={l.score || 0} />
                            </div>
                            <div className="muted small">{[l.area, l.city].filter(Boolean).join(', ')}</div>
                          </div>
                        </div>
                      </td>
                      <td><SourceBadge type={l.source_type} /></td>
                      <td className="small">
                        {phone ? <div>{phone}</div> : <span className="muted">—</span>}
                        {l.email && <div><a href={`mailto:${l.email}`}>{l.email}</a></div>}
                      </td>
                      <td className="small">
                        {l.followup_note || <span className="muted">Auto reminder (messaged {me.settings.followupDays}+ days ago)</span>}
                      </td>
                      <td className="small nowrap">
                        <div>{dueIso ? fmtDate(dueIso) : '—'}</div>
                        {tab !== 'completed' && isOver && <span className="tag warn" style={{ marginLeft: 0 }}>Overdue</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="pager-bar">
            <span className="small muted">Showing {(page - 1) * pageSize + 1} – {Math.min(page * pageSize, data.total)} of {data.total} follow-ups</span>
            {pages > 1 && (
              <div className="pager-btns">
                <button type="button" disabled={page <= 1} onClick={() => go('/followups', { ...query, page: page - 1 })}>‹</button>
                {Array.from({ length: pages }, (_, i) => i + 1).map((n) => (
                  <button key={n} type="button" className={page === n ? 'on' : ''} onClick={() => go('/followups', { ...query, page: n })}>{n}</button>
                ))}
                <button type="button" disabled={page >= pages} onClick={() => go('/followups', { ...query, page: page + 1 })}>›</button>
              </div>
            )}
          </div>
        </>
      )}

      {modal && (
        <div className="drawer-backdrop" style={{ justifyContent: 'center', alignItems: 'center', padding: 16 }} onClick={() => setModal(null)}>
          <form className="card" style={{ width: 420, maxWidth: '100%', margin: 0 }} onClick={(e) => e.stopPropagation()} onSubmit={saveReschedule}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h2 style={{ margin: 0 }}>Reschedule Follow-up ({modal.ids.length})</h2>
              <button type="button" className="icon-btn" onClick={() => setModal(null)}>✕</button>
            </div>
            <div className="two">
              <label>Date<input type="date" required value={modal.date} onChange={(e) => setModal((m) => ({ ...m, date: e.target.value }))} /></label>
              <label>Time<input type="time" required value={modal.time} onChange={(e) => setModal((m) => ({ ...m, time: e.target.value }))} /></label>
            </div>
            <label>Note<input value={modal.note} onChange={(e) => setModal((m) => ({ ...m, note: e.target.value }))} placeholder="e.g. Call after 2 PM" /></label>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
              <button type="button" className="btn" onClick={() => setModal(null)}>Cancel</button>
              <button className="btn primary" disabled={busy}>Save</button>
            </div>
          </form>
        </div>
      )}

      {sendModal && (
        <div className="drawer-backdrop" style={{ justifyContent: 'center', alignItems: 'center', padding: 16 }} onClick={() => setSendModal(null)}>
          <form className="card" style={{ width: 480, maxWidth: '100%', margin: 0 }} onClick={(e) => e.stopPropagation()} onSubmit={bulkSend}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h2 style={{ margin: 0 }}>Send to {selectedIds.length} lead(s)</h2>
              <button type="button" className="icon-btn" onClick={() => setSendModal(null)}>✕</button>
            </div>
            {sendModal.channels.includes('whatsapp') && (
              <>
                <label>WhatsApp Connection
                  <select value={chosenConnId} onChange={(e) => setChosenConnId(e.target.value)}>
                    <option value="">Auto (route by city &amp; industry)</option>
                    {connections.filter((c) => c.ready).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                  </select>
                </label>
                <TemplatePicker label="WhatsApp Template" templates={templates} channel="whatsapp" value={waId} onChange={setWaId} />
              </>
            )}
            {sendModal.channels.includes('email') && (
              <TemplatePicker label="Email Template" templates={templates} channel="email" value={emId} onChange={setEmId} />
            )}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
              <button type="button" className="btn" onClick={() => setSendModal(null)}>Cancel</button>
              <button className="btn primary" disabled={busy}>{busy ? 'Sending…' : 'Send now'}</button>
            </div>
          </form>
        </div>
      )}

      {drawerOpen && (
        <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)}>
          <form className="filter-drawer" onSubmit={applyFilters} onClick={(e) => e.stopPropagation()}>
            <div className="drawer-head">
              <h2>Filters</h2>
              <button type="button" className="icon-btn" onClick={() => setDrawerOpen(false)}>✕</button>
            </div>
            <div className="drawer-body">
              <div style={{ marginBottom: 14 }}>
                <div className="small muted" style={{ fontWeight: 600, marginBottom: 6 }}>Quick Filters</div>
                <div className="chip-row" style={{ marginBottom: 0 }}>
                  {[['today', 'Due Today'], ['overdue', 'Overdue'], ['upcoming', 'Upcoming'], ['completed', 'Completed']].map(([id, lbl]) => (
                    <button key={id} type="button" className={`chip ${tab === id ? 'on' : ''}`} onClick={() => { setDrawerOpen(false); go('/followups', { ...activeParams, tab: id }); }}>
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div className="drawer-grid">
                <label>Lead ID<input value={filters.lead_id} onChange={setF('lead_id')} placeholder="e.g. LD20" /></label>
                <label>Search Term<input value={filters.q} onChange={setF('q')} placeholder="Name, phone, email, notes…" /></label>
                <label>Status
                  <select value={filters.status} onChange={setF('status')}>
                    <option value="">All Status</option>
                    {me.statuses.map((s) => <option key={s}>{s}</option>)}
                  </select>
                </label>
                <label>Source
                  <select value={filters.source_type} onChange={setF('source_type')}>
                    <option value="">Select Source</option>
                    <option value="google">Google Maps</option>
                    <option value="indiamart">IndiaMART</option>
                    <option value="tradeindia">TradeIndia</option>
                    <option value="linkedin">LinkedIn</option>
                    <option value="justdial">Justdial</option>
                    <option value="sulekha">Sulekha</option>
                    <option value="apollo">Apollo.io</option>
                  </select>
                </label>
                <label>City
                  <select value={filters.city} onChange={setF('city')}>
                    <option value="">Select City</option>
                    {(data?.cities || []).map((c) => <option key={c}>{c}</option>)}
                  </select>
                </label>
                <label>Area / Locality<input value={filters.area} onChange={setF('area')} placeholder="e.g. Sector 82" /></label>
                <label>Has Phone
                  <select value={filters.has_phone} onChange={setF('has_phone')}>
                    <option value="">Any</option>
                    <option value="yes">Has phone</option>
                  </select>
                </label>
                <label>Has Email
                  <select value={filters.has_email} onChange={setF('has_email')}>
                    <option value="">Any</option>
                    <option value="yes">Has email</option>
                  </select>
                </label>
              </div>
            </div>
            <div className="drawer-foot">
              <button className="btn primary" style={{ width: '100%' }}>Apply Filters</button>
              <button type="button" className="btn" style={{ width: '100%' }} onClick={resetFilters}>Reset Filters</button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
