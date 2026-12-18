import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { fmtDate } from '../messaging.js';

export default function Admin() {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { api.get('/admin/overview').then(setD).catch((e) => setError(e.message)); }, []);
  if (error) return <div className="flash err">{error}</div>;
  if (!d) return <p className="muted">Loading…</p>;
  const t = d.totals;
  const list = d.tenants.filter((x) => !q || `${x.name} ${x.email} ${x.company_name}`.toLowerCase().includes(q.toLowerCase()));
  const usage = (u) => Object.entries(u).map(([k, v]) => `${k} ${v}/${d.limits[k] ?? '∞'}`).join(', ');
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Platform admin</h1>
          <p className="page-sub">Every workspace on this portal. Usage counts are today's calls on the shared platform keys.</p>
        </div>
      </div>
      <div className="stats-grid">
        <div className="stat-card"><div className="stat-label">Workspaces</div><div className="stat-value">{t.tenants}</div><div className="stat-foot">{t.new_30d} new in 30 days</div></div>
        <div className="stat-card"><div className="stat-label">Leads stored</div><div className="stat-value">{t.leads}</div></div>
        <div className="stat-card"><div className="stat-label">Messages sent</div><div className="stat-value">{t.sent_30d}</div><div className="stat-foot">last 30 days</div></div>
        <div className="stat-card"><div className="stat-label">Active</div><div className="stat-value">{d.tenants.filter((x) => x.last_active && Date.now() - new Date(x.last_active) < 7 * 86400000).length}</div><div className="stat-foot">used in the last 7 days</div></div>
      </div>
      <div className="card">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, company" style={{ marginBottom: 10 }} />
        <div className="tablewrap">
          <table>
            <thead><tr><th>Workspace</th><th>Joined</th><th>Leads (30d)</th><th>Sent 30d</th><th>Replies 30d</th><th>Setup</th><th>Shared-key use today</th><th>Last active</th></tr></thead>
            <tbody>
              {list.map((x) => (
                <tr key={x.id}>
                  <td><strong>{x.company_name || x.name}</strong><div className="muted small">{x.name} · {x.email}</div></td>
                  <td className="small nowrap">{fmtDate(x.created_at, true)}</td>
                  <td>{x.leads} <span className="muted small">({x.leads_30d})</span></td>
                  <td>{x.sent_30d}</td>
                  <td>{x.replies_30d}</td>
                  <td className="small">
                    {x.autopilot_on ? <span className="tag" style={{ marginLeft: 0 }}>Auto-Pilot</span> : null}
                    {x.outreach_on ? <span className="tag">Outreach</span> : null}
                    {x.wa_mode && x.wa_mode !== 'none' ? <span className="tag">WA {x.wa_mode}</span> : null}
                    {x.own_places_key ? <span className="tag">Own key</span> : null}
                  </td>
                  <td className="small">{usage(x.usage_today) || <span className="muted">—</span>}</td>
                  <td className="small nowrap">{x.last_active ? fmtDate(x.last_active) : <span className="muted">never</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
