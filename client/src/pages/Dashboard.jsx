import { useContext, useEffect, useState } from 'react';
import { api } from '../api.js';
import { AppCtx } from '../ctx.js';
import { fmtDate } from '../messaging.js';
import { SourceBadge } from '../shared.jsx';

export default function Dashboard() {
  const me = useContext(AppCtx);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/dashboard').then(setData).catch((e) => setError(e.message));
  }, []);

  const industryName = me.industries?.find((i) => i.id === me.settings.industry)?.name || 'Multi-industry';
  const s = data?.summary || {};
  const sources = ['google', 'indiamart', 'tradeindia', 'linkedin', 'manual'];
  const sourceMap = Object.fromEntries((data?.bySource || []).map((r) => [r.source_type, Number(r.count)]));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Welcome back, {me.settings.myName}</h1>
          <p className="page-sub">
            {me.settings.companyName ? `${me.settings.companyName} · ` : ''}{industryName} · Targeting <strong>{me.settings.defaultBusinessType}</strong> in <strong>{me.settings.defaultCity}</strong>
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <a className="btn" href="#/settings">Targeting settings</a>
          <a className="btn primary" href="#/search">Find new leads</a>
        </div>
      </div>

      {error && <div className="flash err">{error}</div>}

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-label">Total saved leads</div>
          <div className="stat-value">{data ? Number(s.total || 0) : '—'}</div>
          <div className="stat-foot">{data ? `${Number(s.new_count || 0)} awaiting first outreach` : ''}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Messaged</div>
          <div className="stat-value">{data ? Number(s.messaged_count || 0) : '—'}</div>
          <div className="stat-foot">Active outreach conversations</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Follow-ups due</div>
          <div className="stat-value">{data ? Number(s.followups_due || 0) : '—'}</div>
          <div className="stat-foot"><a href="#/followups">Review due follow-ups →</a></div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Active / Won</div>
          <div className="stat-value">{data ? Number(s.active_count || 0) : '—'}</div>
          <div className="stat-foot">{data ? `${Number(s.won_count || 0)} marked Paid` : ''}</div>
        </div>
      </div>

      <div className="grid">
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h2 style={{ margin: 0 }}>Recent pipeline activity</h2>
            <a className="small" href="#/leads">View all leads</a>
          </div>
          {!data ? (
            <p className="muted">Loading…</p>
          ) : data.recent.length === 0 ? (
            <div style={{ padding: '14px 0' }}>
              <p className="muted">No leads saved yet. Start by searching Google Maps, IndiaMART, TradeIndia, or LinkedIn.</p>
              <a className="btn primary small" href="#/search">Discover leads</a>
            </div>
          ) : (
            <table>
              <thead>
                <tr><th>Lead</th><th>Source</th><th>Status</th><th>Updated</th></tr>
              </thead>
              <tbody>
                {data.recent.map((l) => (
                  <tr key={l.id}>
                    <td>
                      <a href={`#/lead/${l.id}`}><strong>{l.label || l.contact_name || `Lead #${l.id}`}</strong></a>
                      <div className="muted small">{[l.area, l.city].filter(Boolean).join(', ')}</div>
                    </td>
                    <td><SourceBadge type={l.source_type} /></td>
                    <td><span className="tag" style={{ marginLeft: 0 }}>{l.status}</span></td>
                    <td className="muted small nowrap">{fmtDate(l.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="card">
          <h2>Leads by source</h2>
          <div style={{ display: 'grid', gap: 10, marginBottom: 18 }}>
            {sources.map((src) => (
              <div key={src} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid #f1f3f6' }}>
                <SourceBadge type={src} />
                <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{sourceMap[src] || 0}</strong>
              </div>
            ))}
          </div>
          <h3>Quick launch search</h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <a className="btn small" href={`#/search?source=google&type=${encodeURIComponent(me.settings.defaultBusinessType)}&city=${encodeURIComponent(me.settings.defaultCity)}`}>Google Maps</a>
            <a className="btn small" href={`#/search?source=indiamart&type=${encodeURIComponent(me.settings.defaultBusinessType)}&city=${encodeURIComponent(me.settings.defaultCity)}`}>IndiaMART</a>
            <a className="btn small" href={`#/search?source=tradeindia&type=${encodeURIComponent(me.settings.defaultBusinessType)}&city=${encodeURIComponent(me.settings.defaultCity)}`}>TradeIndia</a>
            <a className="btn small" href={`#/search?source=linkedin&type=${encodeURIComponent(me.settings.defaultBusinessType)}&city=${encodeURIComponent(me.settings.defaultCity)}`}>LinkedIn</a>
          </div>
        </div>
      </div>
    </>
  );
}
