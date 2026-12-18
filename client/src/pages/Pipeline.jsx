import { useContext, useEffect, useState } from 'react';
import { api } from '../api.js';
import { AppCtx } from '../ctx.js';
import { fmtDate, mailLink, waLink } from '../messaging.js';
import { SourceBadge, useGoogleDetails } from '../shared.jsx';
import { ScorePill } from './Search.jsx';

const STAGE_META = {
  New: { sub: 'Newly discovered leads', color: '#7c3aed' },
  Messaged: { sub: 'First message sent', color: '#2563eb' },
  Replied: { sub: 'Leads who have responded', color: '#16a34a' },
  'Demo booked': { sub: 'Demo scheduled with lead', color: '#8b5cf6' },
  Trial: { sub: 'On trial / evaluation', color: '#6366f1' },
  Paid: { sub: 'Converted customers', color: '#10b981' },
  'Not interested': { sub: 'Closed / opted out', color: '#94a3b8' },
};

const BIZ_ICONS = [
  'M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  'M3 21h18M5 21V7l8-4v18m6 0V11l-6-4M9 9v.01M9 12v.01M9 15v.01',
  'M19 21V5a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5',
];

export default function Pipeline() {
  const me = useContext(AppCtx);
  const [columns, setColumns] = useState(null);
  const [over, setOver] = useState('');
  const [error, setError] = useState('');
  const [view, setView] = useState('kanban'); // 'kanban' | 'list'
  const [sourceFilter, setSourceFilter] = useState('');
  const [daysFilter, setDaysFilter] = useState('all');
  const [q, setQ] = useState('');

  const load = () => api.get('/pipeline').then((d) => setColumns(d.columns)).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const googleIds = (columns || [])
    .flatMap((c) => c.leads)
    .filter((l) => (l.source_type === 'google' || !l.source_type) && l.place_id && (!l.label || !l.phone))
    .map((l) => l.place_id);
  const google = useGoogleDetails(googleIds, me.settings.autoLoadDetails);

  const move = async (leadId, from, to) => {
    if (from === to) return;
    setColumns((cols) => {
      const card = cols.find((c) => c.status === from)?.leads.find((l) => l.id === leadId);
      if (!card) return cols;
      return cols.map((c) => {
        if (c.status === from) return { ...c, total: c.total - 1, leads: c.leads.filter((l) => l.id !== leadId) };
        if (c.status === to) return { ...c, total: c.total + 1, leads: [{ ...card, status: to }, ...c.leads] };
        return c;
      });
    });
    try {
      await api.post(`/leads/${leadId}/status`, { status: to });
    } catch (e) {
      setError(e.message);
      load();
    }
  };

  if (!columns) return <p className="muted">{error || 'Loading pipeline…'}</p>;

  const cutoffMs = daysFilter === 'all' ? 0 : Date.now() - Number(daysFilter) * 86400000;
  const term = q.trim().toLowerCase();

  const matches = (l, g) => {
    if (sourceFilter && (l.source_type || 'manual') !== sourceFilter) return false;
    if (cutoffMs && l.updated_at && new Date(l.updated_at).getTime() < cutoffMs) return false;
    if (term) {
      const hay = `${l.label || ''} ${l.contact_name || ''} ${g?.name || ''} ${l.phone || ''} ${g?.phone || ''} ${l.email || ''} ${l.city || ''} ${l.area || ''}`.toLowerCase();
      if (!hay.includes(term)) return false;
    }
    return true;
  };

  const totalLeads = columns.reduce((s, c) => s + c.total, 0);
  const wonLeads = columns.find((c) => c.status === 'Paid')?.total || 0;
  const notInterested = columns.find((c) => c.status === 'Not interested')?.total || 0;
  const inPipeline = Math.max(0, totalLeads - notInterested);
  const convRate = totalLeads > 0 ? Math.round((wonLeads / totalLeads) * 100) : 0;

  const flatLeads = columns.flatMap((c) =>
    c.leads
      .filter((l) => matches(l, l.place_id ? google.details[l.place_id] : null))
      .map((l) => ({ ...l, status: c.status }))
  );

  return (
    <>
      <div className="page-head" style={{ alignItems: 'center', marginBottom: 14 }}>
        <div>
          <h1 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2.2">
              <rect x="3" y="3" width="6" height="18" rx="1.5" />
              <rect x="10" y="3" width="6" height="12" rx="1.5" />
              <rect x="17" y="3" width="4" height="15" rx="1.5" />
            </svg>
            <span>Pipeline</span>
          </h1>
          <p className="page-sub">Track and move leads across your sales process.</p>
        </div>

        <div className="mini-kpis">
          <div className="mini-kpi">
            <div className="mini-kpi-ico kpi-ico purple">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" /></svg>
            </div>
            <div>
              <div className="mini-kpi-lbl">Total Leads</div>
              <div className="mini-kpi-val">{totalLeads}</div>
            </div>
          </div>
          <div className="mini-kpi">
            <div className="mini-kpi-ico kpi-ico blue">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" /></svg>
            </div>
            <div>
              <div className="mini-kpi-lbl">In Pipeline</div>
              <div className="mini-kpi-val">{inPipeline}</div>
            </div>
          </div>
          <div className="mini-kpi">
            <div className="mini-kpi-ico kpi-ico green">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 6L9 17l-5-5" /></svg>
            </div>
            <div>
              <div className="mini-kpi-lbl">Won / Converted</div>
              <div className="mini-kpi-val">{wonLeads}</div>
            </div>
          </div>
          <div className="mini-kpi">
            <div className="mini-kpi-ico kpi-ico amber">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18" /><polyline points="17 6 23 6 23 12" /></svg>
            </div>
            <div>
              <div className="mini-kpi-lbl">Conversion Rate</div>
              <div className="mini-kpi-val">{convRate}%</div>
            </div>
          </div>
        </div>
      </div>

      <div className="bulk-bar" style={{ marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div className="seg-tabs">
            <button type="button" className={view === 'kanban' ? 'on' : ''} onClick={() => setView('kanban')}>Kanban</button>
            <button type="button" className={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>List</button>
          </div>
          <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} style={{ width: 'auto', margin: 0, height: 34, padding: '4px 10px', fontSize: 13 }}>
            <option value="">All Sources</option>
            <option value="google">Google Maps</option>
            <option value="indiamart">IndiaMART</option>
            <option value="tradeindia">TradeIndia</option>
            <option value="linkedin">LinkedIn</option>
            <option value="justdial">Justdial</option>
            <option value="sulekha">Sulekha</option>
            <option value="apollo">Apollo.io</option>
            <option value="manual">Manual</option>
          </select>
          <select value={daysFilter} onChange={(e) => setDaysFilter(e.target.value)} style={{ width: 'auto', margin: 0, height: 34, padding: '4px 10px', fontSize: 13 }}>
            <option value="all">All Time</option>
            <option value="7">Last 7 Days</option>
            <option value="30">Last 30 Days</option>
            <option value="90">Last 90 Days</option>
          </select>
        </div>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search leads, phone, email…"
          style={{ width: 240, margin: 0, height: 34, padding: '5px 10px', fontSize: 13 }}
        />
      </div>

      {error && <div className="flash err">{error}</div>}

      {view === 'kanban' ? (
        <div className="board">
          {columns.map((col) => {
            const meta = STAGE_META[col.status] || { sub: '', color: '#64748b' };
            const visible = col.leads.filter((l) => matches(l, l.place_id ? google.details[l.place_id] : null));
            return (
              <div
                key={col.status}
                className={`board-col ${over === col.status ? 'over' : ''}`}
                style={{ '--col-accent': meta.color }}
                onDragOver={(e) => { e.preventDefault(); setOver(col.status); }}
                onDragLeave={() => setOver('')}
                onDrop={(e) => {
                  e.preventDefault();
                  setOver('');
                  const { id, from } = JSON.parse(e.dataTransfer.getData('text/plain') || '{}');
                  if (id) move(id, from, col.status);
                }}
              >
                <div className="board-col-head">
                  <strong>{col.status}</strong>
                  <span className="board-count">{visible.length}</span>
                </div>
                <div className="board-col-sub">{meta.sub}</div>

                {visible.map((l, idx) => {
                  const g = l.place_id ? google.details[l.place_id] : null;
                  const name = l.label || l.contact_name || g?.name || (google.state === 'loading' && l.place_id ? 'Loading…' : `Lead #${l.id}`);
                  const phone = l.phone || g?.phone || g?.phoneIntl || '';
                  const waHref = waLink(phone, '');
                  const iconPath = BIZ_ICONS[idx % BIZ_ICONS.length];
                  return (
                    <div
                      key={l.id}
                      className="board-card"
                      draggable
                      onDragStart={(e) => e.dataTransfer.setData('text/plain', JSON.stringify({ id: l.id, from: col.status }))}
                    >
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 9 }}>
                        <div className={`biz-ico c${idx % 5}`} style={{ width: 32, height: 32, borderRadius: 8 }}>
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" style={{ width: 15, height: 15 }}><path d={iconPath} /></svg>
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
                            <a href={`#/lead/${l.id}`} style={{ color: 'var(--ink)', lineHeight: 1.3 }}><strong>{name}</strong></a>
                            <ScorePill score={l.score || 0} />
                          </div>
                          {phone && <div className="muted" style={{ marginTop: 3 }}>{phone}</div>}
                          {(l.area || l.city) && (
                            <div className="muted" style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
                              <span>{[l.area, l.city].filter(Boolean).join(', ')}</span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 9, paddingTop: 8, borderTop: '1px solid #f1f5f9' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <SourceBadge type={l.source_type} />
                          {l.replied_at && <span className="tag" style={{ marginLeft: 0 }}>Replied</span>}
                        </div>
                        <div style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}>
                          {waHref && (
                            <a href={waHref} target="_blank" rel="noopener noreferrer" className="act-ico wa" style={{ width: 24, height: 24 }} title="Open WhatsApp">
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M12.031 2c-5.516 0-9.969 4.453-9.969 9.969 0 1.766.469 3.484 1.344 5L2 22l5.156-1.344c1.469.797 3.141 1.219 4.875 1.219 5.516 0 9.969-4.453 9.969-9.969S17.547 2 12.031 2zm5.813 14.125c-.25.703-1.438 1.344-2 1.422-.516.078-1.172.109-1.891-.125-.438-.141-1-.328-1.719-.641-3.031-1.313-5-4.375-5.156-4.578-.156-.203-1.234-1.641-1.234-3.125s.781-2.219 1.063-2.516c.281-.297.609-.375.813-.375.203 0 .406 0 .578.016.188.016.438-.078.688.516.25.609.859 2.094.938 2.25.078.156.125.344.016.547-.109.203-.156.344-.313.516-.156.172-.328.391-.469.516-.156.156-.313.328-.141.625.172.297.766 1.266 1.641 2.047 1.125 1 2.078 1.313 2.375 1.469.297.156.469.125.641-.078.172-.203.734-.859.938-1.156.203-.297.391-.25.656-.156.266.094 1.688.797 1.984.938.297.141.484.219.563.344.078.125.078.734-.172 1.438z" /></svg>
                            </a>
                          )}
                          {l.email && (
                            <a href={mailLink(l.email, '', '')} className="act-ico" style={{ width: 24, height: 24 }} title="Send Email">
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" /><polyline points="22,6 12,13 2,6" /></svg>
                            </a>
                          )}
                          <a href={`#/lead/${l.id}`} className="act-ico" style={{ width: 24, height: 24 }} title="Open lead">
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></svg>
                          </a>
                        </div>
                      </div>
                    </div>
                  );
                })}
                {col.total > col.leads.length && (
                  <a className="small" href={`#/leads?status=${encodeURIComponent(col.status)}`}>See all {col.total} →</a>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="tablewrap">
          <table>
            <thead>
              <tr><th>Lead</th><th>Phone</th><th>Location</th><th>Source</th><th>Stage</th><th>Updated</th></tr>
            </thead>
            <tbody>
              {flatLeads.map((l) => {
                const g = l.place_id ? google.details[l.place_id] : null;
                const name = l.label || l.contact_name || g?.name || `Lead #${l.id}`;
                const phone = l.phone || g?.phone || g?.phoneIntl || '';
                return (
                  <tr key={l.id}>
                    <td><a href={`#/lead/${l.id}`}><strong>{name}</strong></a></td>
                    <td className="small nowrap">{phone || '—'}</td>
                    <td className="small">{[l.area, l.city].filter(Boolean).join(', ') || '—'}</td>
                    <td><SourceBadge type={l.source_type} /></td>
                    <td>
                      <select value={l.status} onChange={(e) => move(l.id, l.status, e.target.value)} style={{ margin: 0, height: 32, padding: '4px 8px', fontSize: 12.5 }}>
                        {columns.map((c) => <option key={c.status}>{c.status}</option>)}
                      </select>
                    </td>
                    <td className="small muted nowrap">{fmtDate(l.updated_at)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
