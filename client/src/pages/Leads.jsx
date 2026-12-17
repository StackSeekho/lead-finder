import { useContext, useEffect, useState } from 'react';
import { api, qs } from '../api.js';
import { AppCtx } from '../ctx.js';
import { go } from '../router.js';
import { fmtDate } from '../messaging.js';
import { Attribution, MessageButtons, SourceBadge, TemplatePicker, defaultTemplate, useGoogleDetails, useTemplates } from '../shared.jsx';

export default function Leads({ mode, query }) {
  const me = useContext(AppCtx);
  const isFollow = mode === 'followups';
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({ city: query.city || '', status: query.status || '', source_type: query.source_type || '', q: query.q || '' });
  const templates = useTemplates();
  const [waId, setWaId] = useState(0);
  const [emId, setEmId] = useState(0);

  const page = Number(query.page || 1);
  const listKey = JSON.stringify([mode, query.city, query.status, query.source_type, query.q, page]);

  const reload = () => {
    api.get('/leads' + qs({ mode: isFollow ? 'followups' : '', city: query.city, status: isFollow ? '' : query.status, source_type: isFollow ? '' : query.source_type, q: isFollow ? '' : query.q, page }))
      .then(setData)
      .catch((e) => setError(e.message));
  };

  useEffect(() => {
    setFilters({ city: query.city || '', status: query.status || '', source_type: query.source_type || '', q: query.q || '' });
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listKey]);

  useEffect(() => {
    if (templates.length) {
      setWaId(defaultTemplate(templates, 'whatsapp', isFollow));
      setEmId(defaultTemplate(templates, 'email', isFollow));
    }
  }, [templates, isFollow]);

  const leads = data?.leads || [];
  const googleIds = leads.filter((l) => l.source_type === 'google' || !l.source_type).map((l) => l.place_id);
  const google = useGoogleDetails(googleIds, me.settings.autoLoadDetails);

  const updateLead = (id, patch) => setData((d) => ({ ...d, leads: d.leads.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));

  const setStatus = async (lead, status) => {
    updateLead(lead.id, { status });
    try { await api.post(`/leads/${lead.id}/status`, { status }); } catch (e) { alert(e.message); reload(); }
  };

  const applyFilters = (e) => {
    e.preventDefault();
    go(isFollow ? '/followups' : '/leads', isFollow ? { city: filters.city } : filters);
  };

  const exportHref = '/api/export.csv' + qs({ city: query.city, status: query.status, source_type: query.source_type, q: query.q });
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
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

  return (
    <>
      <h1>{isFollow ? 'Follow-ups' : 'Leads'} {data && <span className="muted">({data.total})</span>}</h1>
      {isFollow && <p className="muted">Leads you messaged {me.settings.followupDays}+ days ago that are still marked Messaged. Change the status when someone replies.</p>}

      <form className="filters" onSubmit={applyFilters}>
        <select value={filters.city} onChange={setF('city')}>
          <option value="">All cities</option>
          {(data?.cities || []).map((c) => <option key={c}>{c}</option>)}
        </select>
        {!isFollow && (
          <>
            <select value={filters.status} onChange={setF('status')}>
              <option value="">All statuses</option>
              {me.statuses.map((s) => <option key={s}>{s}</option>)}
            </select>
            <select value={filters.source_type} onChange={setF('source_type')}>
              <option value="">All sources</option>
              <option value="google">Google Maps</option>
              <option value="indiamart">IndiaMART</option>
              <option value="tradeindia">TradeIndia</option>
              <option value="linkedin">LinkedIn</option>
              <option value="justdial">Justdial</option>
              <option value="sulekha">Sulekha</option>
              <option value="apollo">Apollo.io</option>
              <option value="manual">Manual</option>
            </select>
            <input value={filters.q} onChange={setF('q')} placeholder="Search notes, labels, areas" />
          </>
        )}
        <button className="btn">Filter</button>
        {!isFollow && (
          <>
            <a className="btn" href={exportHref}>Export CSV</a>
            <a className="btn" href="#/lead/new">Add lead by hand</a>
          </>
        )}
      </form>

      <div className="card tplbar">
        <TemplatePicker label="WhatsApp template" templates={templates} channel="whatsapp" value={waId} onChange={setWaId} />
        <TemplatePicker label="Email template" templates={templates} channel="email" value={emId} onChange={setEmId} />
        {!me.settings.autoLoadDetails && (
          <button className="btn" type="button" onClick={google.load} disabled={google.state === 'loading' || google.state === 'done'}>
            Load names and phones from Google
          </button>
        )}
        <span className="muted small">Each button opens one message for you to check and send yourself.</span>
      </div>

      {error && <div className="flash err">{error}</div>}
      {google.state === 'error' && <div className="flash err">Could not load details from Google: {google.error}</div>}

      {data && !leads.length && <p>{isFollow ? 'Nobody is waiting for a follow-up right now.' : 'No leads yet. Save some from Search.'}</p>}

      {leads.length > 0 && (
        <>
          <div className="tablewrap">
            <table>
              <thead><tr><th>Lead</th><th>Source</th><th>Where</th><th>Phone / email</th><th>Status</th><th>Shortlisted</th><th>Last contacted</th><th>Message</th></tr></thead>
              <tbody>
                {leads.map((l) => {
                  const g = google.details[l.place_id];
                  return (
                    <tr key={l.id}>
                      <td>
                        <a href={`#/lead/${l.id}`}><strong>{nameOf(l)}</strong></a>
                        {l.designation && <div className="muted small">{l.designation}</div>}
                        {(l.label || l.contact_name) && g?.name && <div className="muted small">{g.name}</div>}
                        {l.notes && <div className="small note">{l.notes.length > 90 ? l.notes.slice(0, 89) + '…' : l.notes}</div>}
                      </td>
                      <td><SourceBadge type={l.source_type} /></td>
                      <td>{[l.area, l.city].filter(Boolean).join(', ')}</td>
                      <td>
                        {l.phone || (g && (g.phone || g.phoneIntl) && <>{g.phone || g.phoneIntl} <span className="muted small">(Google)</span></>)}
                        {l.email && <div className="small">{l.email}</div>}
                      </td>
                      <td>
                        <select value={l.status} onChange={(e) => setStatus(l, e.target.value)}>
                          {me.statuses.map((s) => <option key={s}>{s}</option>)}
                        </select>
                      </td>
                      <td className="small nowrap">
                        <div>{fmtDate(l.created_at)}</div>
                        {l.fetched_at && l.fetched_at !== l.created_at && (
                          <div className="muted">Fetched {fmtDate(l.fetched_at)}</div>
                        )}
                      </td>
                      <td className="small nowrap">{l.last_contacted_at ? fmtDate(l.last_contacted_at) : <span className="muted">never</span>}</td>
                      <td className="nowrap">
                        <MessageButtons lead={l} google={g} templates={templates} waId={waId} emId={emId}
                          onContacted={(r) => updateLead(l.id, { status: r.status, last_contacted_at: r.last_contacted_at })} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Attribution />
          {pages > 1 && (
            <p className="pager">
              {Array.from({ length: pages }, (_, i) => i + 1).map((n) => (n === page
                ? <strong key={n}>{n}</strong>
                : <a key={n} href={'#' + (isFollow ? '/followups' : '/leads') + qs({ ...query, page: n })}>{n}</a>))}
            </p>
          )}
        </>
      )}
    </>
  );
}
