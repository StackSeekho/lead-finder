import { useContext, useEffect, useState } from 'react';
import { api, qs } from '../api.js';
import { AppCtx } from '../ctx.js';
import { go } from '../router.js';
import { fillTemplate, fmtDate, mailLink, waLink } from '../messaging.js';
import { ScorePill } from './Search.jsx';
import { Attribution, SourceBadge, TemplatePicker, defaultTemplate, useGoogleDetails, useTemplates } from '../shared.jsx';

const FILTER_KEYS = [
  'per_page', 'q', 'lead_id', 'status', 'source_type', 'city', 'area',
  'flag', 'has_phone', 'has_email', 'replied', 'sort',
  'last_contacted', 'shortlisted', 'date_field', 'date_from', 'date_to',
];

const FILTER_LABELS = {
  per_page: 'Per page',
  city: 'City',
  area: 'Area',
  status: 'Status',
  source_type: 'Source',
  lead_id: 'Lead ID',
  last_contacted: 'Last Contacted',
  shortlisted: 'Shortlisted',
  has_phone: 'Has Phone',
  has_email: 'Has Email',
  replied: 'Replied',
  flag: 'Quality',
  sort: 'Sort',
  q: 'Search',
  date_field: 'Date Field',
  date_from: 'From',
  date_to: 'To',
};

const BIZ_ICONS = [
  'M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  'M3 21h18M5 21V7l8-4v18m6 0V11l-6-4M9 9v.01M9 12v.01M9 15v.01',
  'M19 21V5a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5',
];

export default function Leads({ mode, query }) {
  const me = useContext(AppCtx);
  const isFollow = mode === 'followups';
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const blankFilters = () => Object.fromEntries(FILTER_KEYS.map((k) => [k, query[k] || '']));
  const [filters, setFilters] = useState(blankFilters);
  const [quickQ, setQuickQ] = useState(query.q || '');
  const [aiBusy, setAiBusy] = useState(false);
  const [flash, setFlash] = useState('');
  const templates = useTemplates();
  const [waId, setWaId] = useState(0);
  const [emId, setEmId] = useState(0);
  const [selected, setSelected] = useState({});
  const [bulkBusy, setBulkBusy] = useState(false);
  const [sendModal, setSendModal] = useState(null); // null | { channels: string[] }
  const [followupModal, setFollowupModal] = useState(null); // null | { ids: number[], date: string, note: string, hasExisting: boolean }
  const [connections, setConnections] = useState([]);
  const [chosenConnId, setChosenConnId] = useState('');

  const page = Number(query.page || 1);
  const activeParams = Object.fromEntries(FILTER_KEYS.map((k) => [k, isFollow && k !== 'city' ? '' : (query[k] || '')]));
  const listKey = JSON.stringify([mode, activeParams, page]);

  const reload = () => {
    api.get('/leads' + qs({ mode: isFollow ? 'followups' : '', ...activeParams, page }))
      .then((r) => { setData(r); setSelected({}); })
      .catch((e) => setError(e.message));
  };

  useEffect(() => {
    setFilters(blankFilters());
    setQuickQ(query.q || '');
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listKey]);

  useEffect(() => {
    if (templates.length) {
      setWaId(defaultTemplate(templates, 'whatsapp', isFollow));
      setEmId(defaultTemplate(templates, 'email', isFollow));
    }
  }, [templates, isFollow]);

  useEffect(() => {
    api.get('/outreach/connections').then((d) => setConnections(d.connections || [])).catch(() => {});
  }, []);

  const leads = data?.leads || [];
  const googleIds = leads.filter((l) => l.source_type === 'google' || !l.source_type).map((l) => l.place_id);
  const google = useGoogleDetails(googleIds, me.settings.autoLoadDetails);

  const updateLead = (id, patch) => setData((d) => ({ ...d, leads: d.leads.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));

  const setStatus = async (lead, status) => {
    updateLead(lead.id, { status });
    try { await api.post(`/leads/${lead.id}/status`, { status }); } catch (e) { alert(e.message); reload(); }
  };

  const applyFilters = (e) => {
    e?.preventDefault();
    setDrawerOpen(false);
    go(isFollow ? '/followups' : '/leads', isFollow ? { city: filters.city } : filters);
  };

  const applyQuickSearch = (e) => {
    e.preventDefault();
    go(isFollow ? '/followups' : '/leads', { ...activeParams, q: quickQ.trim() });
  };

  const resetFilters = () => {
    setDrawerOpen(false);
    go(isFollow ? '/followups' : '/leads');
  };

  const removeFilter = (key) => {
    const next = { ...activeParams, [key]: '' };
    go(isFollow ? '/followups' : '/leads', next);
  };

  const exportHref = '/api/export.csv' + qs(activeParams);
  const activeEntries = FILTER_KEYS.filter((k) => k !== 'per_page' && Boolean(activeParams[k]));

  const writeAiLines = async () => {
    setAiBusy(true);
    setFlash('');
    setError('');
    try {
      const r = await api.post('/leads/ai-lines', { limit: 10 });
      if (r.error) setError(`${r.done} done, then: ${r.error}`);
      else setFlash(r.message);
      reload();
    } catch (e) {
      setError(e.message);
    } finally {
      setAiBusy(false);
    }
  };

  const selectedIds = Object.keys(selected).filter((id) => selected[id]).map(Number);

  const bulkSend = async (e) => {
    e?.preventDefault();
    if (!selectedIds.length || !sendModal?.channels?.length) return;
    const channels = sendModal.channels;
    const label = channels.length === 2 ? 'WhatsApp & Email' : channels[0] === 'whatsapp' ? 'WhatsApp' : 'Email';
    setBulkBusy(true);
    setFlash('');
    setError('');
    try {
      const r = await api.post('/leads/bulk-send', {
        leadIds: selectedIds,
        channels,
        waTemplateId: waId,
        emTemplateId: emId,
        connectionId: chosenConnId ? Number(chosenConnId) : undefined,
      });
      const parts = [`${r.sent} sent`];
      if (r.skipped) parts.push(`${r.skipped} skipped (missing phone/email or opted out)`);
      if (r.failed) parts.push(`${r.failed} failed`);
      setFlash(`Bulk ${label}: ${parts.join(', ')}.`);
      if (r.error) setError(r.error);
      setSendModal(null);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBulkBusy(false);
    }
  };

  const bulkStatus = async (status) => {
    if (!status || !selectedIds.length) return;
    setBulkBusy(true);
    try {
      await Promise.all(selectedIds.map((id) => api.post(`/leads/${id}/status`, { status })));
      setFlash(`Updated ${selectedIds.length} lead(s) to ${status}.`);
      reload();
    } catch (e) {
      setError(e.message);
    } finally {
      setBulkBusy(false);
    }
  };

  const bulkDelete = async () => {
    if (!selectedIds.length || !window.confirm(`Delete ${selectedIds.length} selected lead(s)?`)) return;
    setBulkBusy(true);
    try {
      await Promise.all(selectedIds.map((id) => api.del(`/leads/${id}`)));
      setFlash(`Deleted ${selectedIds.length} lead(s).`);
      reload();
    } catch (e) {
      setError(e.message);
    } finally {
      setBulkBusy(false);
    }
  };

  const openFollowupModal = (ids, existingLead = null) => {
    const dt = existingLead?.next_followup_at ? new Date(existingLead.next_followup_at) : new Date(Date.now() + 86400000);
    const pad = (n) => String(n).padStart(2, '0');
    const localDate = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
    const localTime = existingLead?.next_followup_at ? `${pad(dt.getHours())}:${pad(dt.getMinutes())}` : '10:00';
    setFollowupModal({
      ids,
      date: localDate,
      time: localTime,
      note: existingLead?.followup_note || '',
      hasExisting: Boolean(existingLead?.next_followup_at),
    });
  };

  const saveFollowup = async (e, clear = false) => {
    e?.preventDefault();
    if (!followupModal?.ids?.length) return;
    setBulkBusy(true);
    setError('');
    const iso = clear ? '' : new Date(`${followupModal.date}T${followupModal.time || '10:00'}`).toISOString();
    try {
      await Promise.all(
        followupModal.ids.map((id) =>
          api.post(`/leads/${id}/followup`, {
            date: iso,
            note: clear ? '' : followupModal.note,
          })
        )
      );
      setFlash(
        clear
          ? `Cleared follow-up for ${followupModal.ids.length} lead(s).`
          : `Scheduled follow-up for ${followupModal.ids.length} lead(s) on ${fmtDate(iso)}.`
      );
      setFollowupModal(null);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBulkBusy(false);
    }
  };

  const sendChannel = async (lead, g, channel) => {
    if (channel === 'whatsapp') {
      const t = templates.find((x) => x.id === waId);
      if (!t) return alert('Add a WhatsApp template first.');
      const phone = lead.phone || g?.phoneIntl || g?.phone;
      const link = waLink(phone, fillTemplate(t.body, lead, g, me.settings.myName));
      if (!link) return alert('No phone number for this lead.');
      window.open(link, '_blank', 'noopener');
      try {
        const r = await api.post(`/leads/${lead.id}/contact`, { channel: 'whatsapp', template_id: t.id });
        updateLead(lead.id, { status: r.status, last_contacted_at: r.last_contacted_at });
      } catch (e) {
        alert(e.message);
      }
    } else {
      const t = templates.find((x) => x.id === emId);
      if (!t) return alert('Add an email template first.');
      if (!lead.email) return alert('Add an email address on the lead page first.');
      window.location.href = mailLink(lead.email, fillTemplate(t.subject, lead, g, me.settings.myName), fillTemplate(t.body, lead, g, me.settings.myName));
      try {
        const r = await api.post(`/leads/${lead.id}/contact`, { channel: 'email', template_id: t.id });
        updateLead(lead.id, { status: r.status, last_contacted_at: r.last_contacted_at });
      } catch (e) {
        alert(e.message);
      }
    }
  };

  const pageSize = data?.pageSize || me.settings.pageSize || 25;
  const pages = data ? Math.max(1, Math.ceil(data.total / pageSize)) : 1;
  const setF = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }));

  const nameOf = (l) => {
    const g = google.details[l.place_id];
    if (l.label) return l.label;
    if (l.contact_name) return l.contact_name;
    if (!l.place_id) return 'Unnamed';
    if (g) return g.name || 'Unnamed';
    if (google.state === 'loading') return 'Loading…';
    if (google.state === 'done') return 'Not found on Google';
    return 'Name not loaded';
  };

  const st = data?.stats || {};

  return (
    <>
      <div className="page-head" style={{ alignItems: 'center', marginBottom: 14 }}>
        <div>
          <h1 style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span>{isFollow ? 'Follow-ups' : 'Leads'}</span>
            {data && <span className="muted" style={{ fontWeight: 500 }}>({data.total})</span>}
          </h1>
          <p className="page-sub">
            {isFollow
              ? `Leads you messaged ${me.settings.followupDays}+ days ago that are still marked Messaged.`
              : 'Manage, filter and take action on your discovered leads.'}
          </p>
        </div>

        {!isFollow && (
          <div className="mini-kpis">
            <div className="mini-kpi">
              <div className="mini-kpi-ico kpi-ico purple">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" /></svg>
              </div>
              <div>
                <div className="mini-kpi-lbl">Total Leads</div>
                <div className="mini-kpi-val">{Number(st.total || 0)}</div>
              </div>
            </div>
            <div className="mini-kpi">
              <div className="mini-kpi-ico kpi-ico blue">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" /></svg>
              </div>
              <div>
                <div className="mini-kpi-lbl">Contacted</div>
                <div className="mini-kpi-val" style={{ color: '#2563eb' }}>{Number(st.contacted || 0)}</div>
              </div>
            </div>
            <div className="mini-kpi">
              <div className="mini-kpi-ico kpi-ico green">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
              </div>
              <div>
                <div className="mini-kpi-lbl">Replied</div>
                <div className="mini-kpi-val" style={{ color: '#16a34a' }}>{Number(st.replied || 0)}</div>
              </div>
            </div>
            <div className="mini-kpi">
              <div className="mini-kpi-ico kpi-ico amber">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" /></svg>
              </div>
              <div>
                <div className="mini-kpi-lbl">New</div>
                <div className="mini-kpi-val" style={{ color: '#d97706' }}>{Number(st.new_count || 0)}</div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Compact Search + Filter Drawer Trigger + Export/Import */}
      <div className="bulk-bar" style={{ marginBottom: 10 }}>
        <form onSubmit={applyQuickSearch} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', flex: 1 }}>
          <button
            type="button"
            className={`btn small ${activeEntries.length > 0 ? 'primary' : ''}`}
            onClick={() => setDrawerOpen(true)}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" /></svg>
            <span>Filters</span>
            {activeEntries.length > 0 && (
              <span className="badge" style={{ background: 'rgba(255,255,255,0.22)', color: '#fff', padding: '0 6px' }}>{activeEntries.length}</span>
            )}
          </button>
          <input
            value={quickQ}
            onChange={(e) => setQuickQ(e.target.value)}
            placeholder="Quick search name, phone, email, LD20…"
            style={{ width: 260, margin: 0, height: 34, padding: '5px 10px', fontSize: 13 }}
          />
          <button className="btn small" style={{ height: 34 }}>Search</button>
          {activeEntries.length > 0 && (
            <button type="button" className="btn small" style={{ height: 34 }} onClick={resetFilters}>Reset</button>
          )}
        </form>
        {!isFollow && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <a className="btn small" href={exportHref}>Export CSV</a>
            <a className="btn small" href="#/import">Import CSV</a>
            <a className="btn small primary" href="#/lead/new">+ Add lead</a>
          </div>
        )}
      </div>

      {activeEntries.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
          <span className="small muted" style={{ fontWeight: 600 }}>Active Filters:</span>
          {activeEntries.map((k) => (
            <span key={k} className="active-chip">
              <span>{FILTER_LABELS[k] || k}: {activeParams[k]}</span>
              <button type="button" onClick={() => removeFilter(k)}>×</button>
            </span>
          ))}
        </div>
      )}

      {!isFollow && (
        <div className="bulk-bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="small muted" style={{ fontWeight: 600 }}>{selectedIds.length} selected</span>
            <button type="button" className="btn small wa" disabled={!selectedIds.length || bulkBusy} onClick={() => setSendModal({ channels: ['whatsapp'] })}>
              Send WhatsApp
            </button>
            <button type="button" className="btn small" disabled={!selectedIds.length || bulkBusy} onClick={() => setSendModal({ channels: ['email'] })}>
              Send Email
            </button>
            <button type="button" className="btn small primary" disabled={!selectedIds.length || bulkBusy} onClick={() => setSendModal({ channels: ['whatsapp', 'email'] })}>
              Send Both
            </button>
            <button type="button" className="btn small" disabled={!selectedIds.length || bulkBusy} onClick={() => openFollowupModal(selectedIds)}>
              Schedule Follow-up
            </button>
            <select
              value=""
              disabled={!selectedIds.length || bulkBusy}
              onChange={(e) => bulkStatus(e.target.value)}
              style={{ width: 'auto', margin: 0, height: 32, padding: '4px 10px', fontSize: 12.5 }}
            >
              <option value="">Change Status…</option>
              {me.statuses.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <button type="button" className="btn small danger" disabled={!selectedIds.length || bulkBusy} onClick={bulkDelete}>
              Delete
            </button>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {!me.settings.autoLoadDetails && (
              <button className="btn small" type="button" onClick={google.load} disabled={google.state === 'loading' || google.state === 'done'}>
                Load Google details
              </button>
            )}
            <button type="button" className="btn small" disabled={aiBusy} onClick={writeAiLines} title="Writes a personal opening line for up to 10 new leads with Claude">
              {aiBusy ? 'Writing…' : 'AI personal lines'}
            </button>
          </div>
        </div>
      )}

      {flash && <div className="flash">{flash}</div>}
      {error && <div className="flash err">{error}</div>}
      {google.state === 'error' && <div className="flash err">Could not load details from Google: {google.error}</div>}

      {data && !leads.length && (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>{isFollow ? 'Nobody is waiting for a follow-up right now.' : 'No leads match these filters.'}</p>
        </div>
      )}

      {leads.length > 0 && (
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
                  <th>Lead ID</th>
                  <th>Lead / Business</th>
                  <th>Source</th>
                  <th>Location</th>
                  <th>Phone / Email</th>
                  <th>Status</th>
                  <th>Follow-up</th>
                  <th>Shortlisted</th>
                  <th>Last Contacted</th>
                </tr>
              </thead>
              <tbody>
                {leads.map((l, idx) => {
                  const g = google.details[l.place_id];
                  const sr = (page - 1) * pageSize + idx + 1;
                  const phone = l.phone || g?.phone || g?.phoneIntl || '';
                  const iconPath = BIZ_ICONS[idx % BIZ_ICONS.length];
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
                        <div style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}>
                          <button type="button" className="act-ico wa" title="Open WhatsApp" onClick={() => sendChannel(l, g, 'whatsapp')}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M12.031 2c-5.516 0-9.969 4.453-9.969 9.969 0 1.766.469 3.484 1.344 5L2 22l5.156-1.344c1.469.797 3.141 1.219 4.875 1.219 5.516 0 9.969-4.453 9.969-9.969S17.547 2 12.031 2zm5.813 14.125c-.25.703-1.438 1.344-2 1.422-.516.078-1.172.109-1.891-.125-.438-.141-1-.328-1.719-.641-3.031-1.313-5-4.375-5.156-4.578-.156-.203-1.234-1.641-1.234-3.125s.781-2.219 1.063-2.516c.281-.297.609-.375.813-.375.203 0 .406 0 .578.016.188.016.438-.078.688.516.25.609.859 2.094.938 2.25.078.156.125.344.016.547-.109.203-.156.344-.313.516-.156.172-.328.391-.469.516-.156.156-.313.328-.141.625.172.297.766 1.266 1.641 2.047 1.125 1 2.078 1.313 2.375 1.469.297.156.469.125.641-.078.172-.203.734-.859.938-1.156.203-.297.391-.25.656-.156.266.094 1.688.797 1.984.938.297.141.484.219.563.344.078.125.078.734-.172 1.438z" /></svg>
                          </button>
                          <button type="button" className="act-ico" title={l.email ? 'Open Email' : 'No email'} disabled={!l.email} onClick={() => sendChannel(l, g, 'email')}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" /><polyline points="22,6 12,13 2,6" /></svg>
                          </button>
                          <button
                            type="button"
                            className="act-ico"
                            title={l.next_followup_at ? `Follow-up: ${fmtDate(l.next_followup_at)}` : 'Schedule follow-up'}
                            style={l.next_followup_at ? { color: 'var(--accent)', borderColor: '#ddd6fe', background: '#f5f3ff' } : undefined}
                            onClick={() => openFollowupModal([l.id], l)}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></svg>
                          </button>
                          <a href={`#/lead/${l.id}`} className="act-ico" title="Lead details">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></svg>
                          </a>
                        </div>
                      </td>
                      <td className="muted small nowrap">{sr}</td>
                      <td className="small nowrap">
                        <a className="ld-badge" href={`#/lead/${l.id}`}>LD{l.id}</a>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                          <div className={`biz-ico c${idx % 5}`}>
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d={iconPath} /></svg>
                          </div>
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <a href={`#/lead/${l.id}`}><strong>{nameOf(l)}</strong></a>
                              <ScorePill score={l.score || 0} />
                              {l.replied_at && <span className="tag" style={{ marginLeft: 0 }}>Replied</span>}
                              {l.email_status === 'invalid' && <span className="tag warn" style={{ marginLeft: 0 }}>Bad email</span>}
                            </div>
                            {l.designation && <div className="muted small">{l.designation}</div>}
                            {(l.label || l.contact_name) && g?.name && <div className="muted small">{g.name}</div>}
                            {l.notes && <div className="small note">{l.notes.length > 70 ? l.notes.slice(0, 69) + '…' : l.notes}</div>}
                          </div>
                        </div>
                      </td>
                      <td><SourceBadge type={l.source_type} /></td>
                      <td className="small">{[l.area, l.city].filter(Boolean).join(', ') || <span className="muted">—</span>}</td>
                      <td className="small">
                        {phone ? (
                          <div className="nowrap" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--muted)" strokeWidth="2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" /></svg>
                            <span>{phone}</span>
                          </div>
                        ) : <span className="muted">—</span>}
                        {l.email && <div className="small"><a href={`mailto:${l.email}`}>{l.email}</a></div>}
                      </td>
                      <td>
                        <select value={l.status} onChange={(e) => setStatus(l, e.target.value)} style={{ margin: 0, height: 32, padding: '4px 8px', fontSize: 12.5 }}>
                          {me.statuses.map((s) => <option key={s}>{s}</option>)}
                        </select>
                      </td>
                      <td className="small">
                        {l.next_followup_at ? (
                          <div>
                            <div className="nowrap" style={{ color: '#6d28d9', fontWeight: 600 }}>{fmtDate(l.next_followup_at)}</div>
                            {l.followup_note && <div className="muted">{l.followup_note}</div>}
                          </div>
                        ) : (
                          <button type="button" className="btn small" style={{ padding: '2px 8px', fontSize: 11.5 }} onClick={() => openFollowupModal([l.id], l)}>
                            + Schedule
                          </button>
                        )}
                      </td>
                      <td className="small nowrap">
                        <div>{fmtDate(l.created_at)}</div>
                        {l.fetched_at && l.fetched_at !== l.created_at && (
                          <div className="muted">Fetched {fmtDate(l.fetched_at)}</div>
                        )}
                      </td>
                      <td className="small nowrap">{l.last_contacted_at ? fmtDate(l.last_contacted_at) : <span className="muted">never</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="pager-bar">
            <span className="small muted">
              Showing {(page - 1) * pageSize + 1} – {Math.min(page * pageSize, data.total)} of {data.total} leads
            </span>
            {pages > 1 && (
              <div className="pager-btns">
                <button type="button" disabled={page <= 1} onClick={() => go(isFollow ? '/followups' : '/leads', { ...query, page: page - 1 })}>‹</button>
                {Array.from({ length: pages }, (_, i) => i + 1).map((n) => (
                  <button key={n} type="button" className={page === n ? 'on' : ''} onClick={() => go(isFollow ? '/followups' : '/leads', { ...query, page: n })}>
                    {n}
                  </button>
                ))}
                <button type="button" disabled={page >= pages} onClick={() => go(isFollow ? '/followups' : '/leads', { ...query, page: page + 1 })}>›</button>
              </div>
            )}
          </div>
          <Attribution />
        </>
      )}

      {/* Schedule Follow-up Modal */}
      {followupModal && (
        <div className="drawer-backdrop" style={{ justifyContent: 'center', alignItems: 'center', padding: 16 }} onClick={() => setFollowupModal(null)}>
          <form
            className="card"
            style={{ width: 420, maxWidth: '100%', margin: 0, boxShadow: 'var(--shadow-md)' }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => saveFollowup(e, false)}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h2 style={{ margin: 0 }}>Schedule Follow-up ({followupModal.ids.length} lead{followupModal.ids.length > 1 ? 's' : ''})</h2>
              <button type="button" className="icon-btn" onClick={() => setFollowupModal(null)}>✕</button>
            </div>
            <div className="two">
              <label>Follow-up Date
                <input
                  type="date"
                  required
                  value={followupModal.date}
                  onChange={(e) => setFollowupModal((m) => ({ ...m, date: e.target.value }))}
                />
              </label>
              <label>Time
                <input
                  type="time"
                  required
                  value={followupModal.time}
                  onChange={(e) => setFollowupModal((m) => ({ ...m, time: e.target.value }))}
                />
              </label>
            </div>
            <label>Reminder Note <span className="muted">(optional)</span>
              <input
                value={followupModal.note}
                onChange={(e) => setFollowupModal((m) => ({ ...m, note: e.target.value }))}
                placeholder="e.g. Call after 2 PM, share pricing"
              />
            </label>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 8 }}>
              {followupModal.hasExisting && (
                <button type="button" className="btn danger" style={{ marginRight: 'auto' }} disabled={bulkBusy} onClick={() => saveFollowup(null, true)}>
                  Clear
                </button>
              )}
              <button type="button" className="btn" onClick={() => setFollowupModal(null)}>Cancel</button>
              <button className="btn primary" disabled={bulkBusy}>{bulkBusy ? 'Saving…' : 'Save Follow-up'}</button>
            </div>
          </form>
        </div>
      )}

      {/* Bulk Send Modal: choose WhatsApp number & templates */}
      {sendModal && (
        <div className="drawer-backdrop" style={{ justifyContent: 'center', alignItems: 'center', padding: 16 }} onClick={() => setSendModal(null)}>
          <form
            className="card"
            style={{ width: 520, maxWidth: '100%', margin: 0, boxShadow: 'var(--shadow-md)' }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={bulkSend}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h2 style={{ margin: 0 }}>
                Send {sendModal.channels.length === 2 ? 'WhatsApp & Email' : sendModal.channels[0] === 'whatsapp' ? 'WhatsApp' : 'Email'} to {selectedIds.length} lead(s)
              </h2>
              <button type="button" className="icon-btn" onClick={() => setSendModal(null)}>✕</button>
            </div>

            {sendModal.channels.includes('whatsapp') && (
              <div style={{ marginBottom: 14, padding: 12, background: 'var(--surface-muted)', border: '1px solid var(--border)', borderRadius: 8 }}>
                <label>WhatsApp Number / Connection
                  <button type="button" className="btn small" disabled={!selectedIds.length || bulkBusy} onClick={() => openFollowupModal(selectedIds)}>
              Schedule Follow-up
            </button>
            <select value={chosenConnId} onChange={(e) => setChosenConnId(e.target.value)}>
                    <option value="">Auto (route by lead city &amp; industry)</option>
                    {connections.filter((c) => c.ready).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label} ({c.mode === 'cloud' ? 'Cloud API' : `Personal +${c.phone_number || 'QR'}`})
                      </option>
                    ))}
                  </select>
                </label>
                {connections.filter((c) => c.ready).length === 0 && (
                  <p className="small muted" style={{ marginTop: -6, marginBottom: 8 }}>
                    No ready WhatsApp connection found — <a href="#/settings?tab=connections">connect one in Settings</a>.
                  </p>
                )}
                <TemplatePicker label="WhatsApp Template" templates={templates} channel="whatsapp" value={waId} onChange={setWaId} />
                {templates.find((t) => t.id === waId)?.body && (
                  <pre className="tpl-body" style={{ fontSize: 12, maxHeight: 110, overflowY: 'auto' }}>
                    {templates.find((t) => t.id === waId).body}
                  </pre>
                )}
              </div>
            )}

            {sendModal.channels.includes('email') && (
              <div style={{ marginBottom: 14, padding: 12, background: 'var(--surface-muted)', border: '1px solid var(--border)', borderRadius: 8 }}>
                <TemplatePicker label="Email Template" templates={templates} channel="email" value={emId} onChange={setEmId} />
                {templates.find((t) => t.id === emId) && (
                  <div className="small muted" style={{ marginTop: 6 }}>
                    <strong>Subject:</strong> {templates.find((t) => t.id === emId).subject}
                  </div>
                )}
              </div>
            )}

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={() => setSendModal(null)}>Cancel</button>
              <button className="btn primary" disabled={bulkBusy}>
                {bulkBusy ? 'Sending…' : `Send now (${selectedIds.length})`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Right-side Slide-Over Filter Drawer */}
      {drawerOpen && (
        <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)}>
          <form className="filter-drawer" onSubmit={applyFilters} onClick={(e) => e.stopPropagation()}>
            <div className="drawer-head">
              <h2>Filters</h2>
              <button type="button" className="icon-btn" onClick={() => setDrawerOpen(false)} aria-label="Close filters">✕</button>
            </div>
            <div className="drawer-body">
              <div className="drawer-grid">
                <label>Per page
                  <button type="button" className="btn small" disabled={!selectedIds.length || bulkBusy} onClick={() => openFollowupModal(selectedIds)}>
              Schedule Follow-up
            </button>
            <select value={filters.per_page || String(pageSize)} onChange={setF('per_page')}>
                    <option value="25">25</option>
                    <option value="50">50</option>
                    <option value="100">100</option>
                  </select>
                </label>
                <label>Search Term
                  <input value={filters.q} onChange={setF('q')} placeholder="Name, phone, email, notes…" />
                </label>
                <label>Lead ID
                  <input value={filters.lead_id} onChange={setF('lead_id')} placeholder="e.g. LD20" />
                </label>
                <label>Status
                  <button type="button" className="btn small" disabled={!selectedIds.length || bulkBusy} onClick={() => openFollowupModal(selectedIds)}>
              Schedule Follow-up
            </button>
            <select value={filters.status} onChange={setF('status')}>
                    <option value="">Select Status</option>
                    {me.statuses.map((s) => <option key={s}>{s}</option>)}
                  </select>
                </label>
                <label>Source
                  <button type="button" className="btn small" disabled={!selectedIds.length || bulkBusy} onClick={() => openFollowupModal(selectedIds)}>
              Schedule Follow-up
            </button>
            <select value={filters.source_type} onChange={setF('source_type')}>
                    <option value="">Select Source</option>
                    <option value="google">Google Maps</option>
                    <option value="indiamart">IndiaMART</option>
                    <option value="tradeindia">TradeIndia</option>
                    <option value="linkedin">LinkedIn</option>
                    <option value="justdial">Justdial</option>
                    <option value="sulekha">Sulekha</option>
                    <option value="apollo">Apollo.io</option>
                    <option value="manual">Manual</option>
                  </select>
                </label>
                <label>City
                  <button type="button" className="btn small" disabled={!selectedIds.length || bulkBusy} onClick={() => openFollowupModal(selectedIds)}>
              Schedule Follow-up
            </button>
            <select value={filters.city} onChange={setF('city')}>
                    <option value="">Select City</option>
                    {(data?.cities || []).map((c) => <option key={c}>{c}</option>)}
                  </select>
                </label>
                <label>Area / Locality
                  <input value={filters.area} onChange={setF('area')} placeholder="e.g. Sector 82" />
                </label>
                <label>Quality
                  <button type="button" className="btn small" disabled={!selectedIds.length || bulkBusy} onClick={() => openFollowupModal(selectedIds)}>
              Schedule Follow-up
            </button>
            <select value={filters.flag} onChange={setF('flag')}>
                    <option value="">Any Quality</option>
                    {Object.entries(me.flagLabels || {}).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                  </select>
                </label>
                <label>Has Phone
                  <button type="button" className="btn small" disabled={!selectedIds.length || bulkBusy} onClick={() => openFollowupModal(selectedIds)}>
              Schedule Follow-up
            </button>
            <select value={filters.has_phone} onChange={setF('has_phone')}>
                    <option value="">Any</option>
                    <option value="yes">Has phone</option>
                    <option value="no">No phone</option>
                  </select>
                </label>
                <label>Has Email
                  <button type="button" className="btn small" disabled={!selectedIds.length || bulkBusy} onClick={() => openFollowupModal(selectedIds)}>
              Schedule Follow-up
            </button>
            <select value={filters.has_email} onChange={setF('has_email')}>
                    <option value="">Any</option>
                    <option value="yes">Has email</option>
                    <option value="no">No email</option>
                  </select>
                </label>
                <label>Reply Status
                  <button type="button" className="btn small" disabled={!selectedIds.length || bulkBusy} onClick={() => openFollowupModal(selectedIds)}>
              Schedule Follow-up
            </button>
            <select value={filters.replied} onChange={setF('replied')}>
                    <option value="">Any</option>
                    <option value="yes">Replied</option>
                    <option value="no">Not replied</option>
                  </select>
                </label>
                <label>Sort By
                  <button type="button" className="btn small" disabled={!selectedIds.length || bulkBusy} onClick={() => openFollowupModal(selectedIds)}>
              Schedule Follow-up
            </button>
            <select value={filters.sort} onChange={setF('sort')}>
                    <option value="">Recently updated</option>
                    <option value="score">Best score first</option>
                    <option value="newest">Lead ID: Newest</option>
                    <option value="oldest">Lead ID: Oldest</option>
                    <option value="contacted_desc">Last contacted: Newest</option>
                    <option value="contacted_asc">Last contacted: Oldest</option>
                  </select>
                </label>
                <label>Last Contacted
                  <button type="button" className="btn small" disabled={!selectedIds.length || bulkBusy} onClick={() => openFollowupModal(selectedIds)}>
              Schedule Follow-up
            </button>
            <select value={filters.last_contacted} onChange={setF('last_contacted')}>
                    <option value="">Any time</option>
                    <option value="never">Never contacted</option>
                    <option value="today">Last 24 hours</option>
                    <option value="7d">Last 7 days</option>
                    <option value="30d">Last 30 days</option>
                    <option value="gt7d">7+ days ago</option>
                    <option value="gt30d">30+ days ago</option>
                  </select>
                </label>
                <label>Shortlisted
                  <button type="button" className="btn small" disabled={!selectedIds.length || bulkBusy} onClick={() => openFollowupModal(selectedIds)}>
              Schedule Follow-up
            </button>
            <select value={filters.shortlisted} onChange={setF('shortlisted')}>
                    <option value="">Any</option>
                    <option value="today">Last 24 hours</option>
                    <option value="7d">Last 7 days</option>
                    <option value="30d">Last 30 days</option>
                  </select>
                </label>
                <label>Date Field
                  <button type="button" className="btn small" disabled={!selectedIds.length || bulkBusy} onClick={() => openFollowupModal(selectedIds)}>
              Schedule Follow-up
            </button>
            <select value={filters.date_field || 'created'} onChange={setF('date_field')}>
                    <option value="created">Shortlisted Date</option>
                    <option value="contacted">Last Contacted Date</option>
                    <option value="updated">Updated Date</option>
                  </select>
                </label>
                <div />
                <label>From Date
                  <input type="date" value={filters.date_from} onChange={setF('date_from')} />
                </label>
                <label>To Date
                  <input type="date" value={filters.date_to} onChange={setF('date_to')} />
                </label>
              </div>
            </div>
            <div className="drawer-foot">
              <button className="btn primary" style={{ width: '100%' }}>Filter</button>
              <button type="button" className="btn" style={{ width: '100%' }} onClick={resetFilters}>Reset Filters</button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
