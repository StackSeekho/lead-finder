import { useContext, useEffect, useState } from 'react';
import { api } from '../api.js';
import { AppCtx } from '../ctx.js';
import { fmtDate, waLink } from '../messaging.js';
import { SourceBadge, useGoogleDetails } from '../shared.jsx';

const SOURCE_COLORS = {
  google: '#6366f1',
  indiamart: '#0ea5e9',
  tradeindia: '#10b981',
  linkedin: '#f59e0b',
  justdial: '#eab308',
  sulekha: '#ec4899',
  apollo: '#8b5cf6',
  manual: '#94a3b8',
};

const SOURCE_NAMES = {
  google: 'Google',
  indiamart: 'IndiaMART',
  tradeindia: 'TradeIndia',
  linkedin: 'LinkedIn',
  justdial: 'Justdial',
  sulekha: 'Sulekha',
  apollo: 'Apollo.io',
  manual: 'Manual',
};

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

function smoothPath(coords) {
  if (!coords.length) return '';
  if (coords.length === 1) return `M${coords[0].x.toFixed(1)},${coords[0].y.toFixed(1)}`;
  let d = `M${coords[0].x.toFixed(1)},${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[i];
    const p1 = coords[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C${cx},${p0.y.toFixed(1)} ${cx},${p1.y.toFixed(1)} ${p1.x.toFixed(1)},${p1.y.toFixed(1)}`;
  }
  return d;
}

function Sparkline({ values, color, id }) {
  const list = values.length > 1 ? values : [0, 0];
  const max = Math.max(1, ...list);
  const w = 78;
  const h = 32;
  const coords = list.map((v, i) => ({
    x: (i / (list.length - 1)) * w,
    y: h - 4 - (v / max) * (h - 8),
  }));
  const line = smoothPath(coords);
  const area = `${line} L${w},${h} L0,${h} Z`;
  const gid = `sp_${id}`;
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ flexShrink: 0 }}>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gid})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

function TrendChart({ trend, metric }) {
  const [hoverIdx, setHoverIdx] = useState(null);
  const vals = trend.map((t) => t[metric] || 0);
  const max = Math.max(10, ...vals);
  const W = 560;
  const H = 195;
  const padL = 34;
  const padR = 16;
  const padT = 28;
  const padB = 28;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const coords = trend.map((t, i) => {
    const x = padL + (trend.length > 1 ? (i / (trend.length - 1)) * innerW : innerW / 2);
    const y = padT + innerH - ((t[metric] || 0) / max) * innerH;
    return { x, y, ...t, val: t[metric] || 0 };
  });

  const linePath = smoothPath(coords);
  const areaPath = coords.length
    ? `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${padT + innerH} L${coords[0].x.toFixed(1)},${padT + innerH} Z`
    : '';

  const peakIdx = coords.reduce((best, c, i) => (c.val > coords[best].val ? i : best), 0);
  const activeIdx = hoverIdx != null ? hoverIdx : (coords[peakIdx]?.val > 0 ? peakIdx : null);
  const active = activeIdx != null ? coords[activeIdx] : null;
  const tickStep = Math.max(1, Math.floor(coords.length / 6));

  return (
    <div style={{ position: 'relative' }}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }} onMouseLeave={() => setHoverIdx(null)}>
        <defs>
          <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#7c3aed" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#7c3aed" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((f, idx) => {
          const y = padT + innerH * (1 - f);
          const v = Math.round(max * f);
          return (
            <g key={idx}>
              <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#eef0f6" strokeWidth="1" />
              <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="10.5" fill="#94a3b8">{v}</text>
            </g>
          );
        })}

        {areaPath && <path d={areaPath} fill="url(#trendFill)" />}
        {linePath && <path d={linePath} fill="none" stroke="#7c3aed" strokeWidth="2.4" strokeLinecap="round" />}

        {coords.map((c, i) => (
          <g key={c.date}>
            {(i % tickStep === 0 || i === coords.length - 1) && (
              <text x={c.x} y={H - 6} textAnchor="middle" fontSize="10.5" fill="#94a3b8">{c.label}</text>
            )}
            <circle
              cx={c.x}
              cy={c.y}
              r={activeIdx === i ? 5 : 2.5}
              fill={activeIdx === i ? '#7c3aed' : '#fff'}
              stroke="#7c3aed"
              strokeWidth="2"
              opacity={activeIdx === i || i % 3 === 0 ? 1 : 0}
              style={{ cursor: 'pointer' }}
              onMouseEnter={() => setHoverIdx(i)}
            />
          </g>
        ))}

        {active && (
          <g transform={`translate(${Math.min(W - 110, Math.max(padL + 6, active.x - 46))}, ${Math.max(2, active.y - 36)})`}>
            <rect width="92" height="28" rx="7" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1" />
            <text x="46" y="13" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#0f172a">
              {active.val} {metric === 'leads' ? 'Leads' : metric === 'replied' ? 'Replied' : 'Won'}
            </text>
            <text x="46" y="23" textAnchor="middle" fontSize="9.5" fill="#64748b">{active.label}</text>
          </g>
        )}
      </svg>
    </div>
  );
}

function DonutChart({ sources, total }) {
  const size = 128;
  const r = 46;
  const circ = 2 * Math.PI * r;
  let offset = 0;

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ flexShrink: 0 }}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#eef0f4" strokeWidth="18" />
      {total > 0 && sources.map((s) => {
        const frac = s.count / total;
        const dash = frac * circ;
        const el = (
          <circle
            key={s.source_type}
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={SOURCE_COLORS[s.source_type] || '#64748b'}
            strokeWidth="18"
            strokeDasharray={`${dash} ${circ - dash}`}
            strokeDashoffset={-offset}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        );
        offset += dash;
        return el;
      })}
      <text x="50%" y="48%" textAnchor="middle" fontSize="19" fontWeight="700" fill="#0f172a">{total}</text>
      <text x="50%" y="63%" textAnchor="middle" fontSize="10" fill="#64748b">Total Leads</text>
    </svg>
  );
}

export default function Dashboard() {
  const me = useContext(AppCtx);
  const [days, setDays] = useState('30');
  const [metric, setMetric] = useState('leads');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [toggling, setToggling] = useState(false);

  const load = (d = days) => {
    api.get(`/dashboard?days=${d}`).then(setData).catch((e) => setError(e.message));
  };

  useEffect(() => { load(days); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [days]);

  const toggleAutomation = async () => {
    if (!data || toggling) return;
    setToggling(true);
    try {
      const next = !data.automation?.active;
      await api.post('/dashboard/automation-toggle', { active: next });
      setData((prev) => ({ ...prev, automation: { ...prev.automation, active: next } }));
    } catch (e) {
      setError(e.message);
    } finally {
      setToggling(false);
    }
  };

  const recent = data?.recent || [];
  const googleIds = recent.filter((l) => (l.source_type === 'google' || !l.source_type) && l.place_id && (!l.label || !l.phone)).map((l) => l.place_id);
  const google = useGoogleDetails(googleIds, me.settings.autoLoadDetails);

  const s = data?.summary || {};
  const total = Number(s.total || 0);
  const messaged = Number(s.messaged_count || 0);
  const replied = Number(s.replied_count || 0);
  const nurture = Number(s.nurture_count || 0);
  const won = Number(s.won_count || 0);
  const prevTotal = Number(s.prev_total || 0);

  const pct = (n) => (total > 0 ? Math.round((n / total) * 100) : 0);
  const convRate = total > 0 ? ((won / total) * 100).toFixed(1) : '0.0';
  const deltaPct = prevTotal > 0 ? Math.round(((total - prevTotal) / prevTotal) * 100) : null;

  const trend = data?.trend || [];
  const checklist = data?.checklist || [];
  const doneCount = checklist.filter((c) => c.done).length;
  const setupPct = checklist.length ? Math.round((doneCount / checklist.length) * 100) : 0;

  const funnelStages = [
    { label: 'Total Leads', count: total, pct: '100%', width: '100%', color: '#7c3aed' },
    { label: 'Contacted', count: messaged, pct: `${pct(messaged)}%`, width: '88%', color: '#3b82f6' },
    { label: 'Replied', count: replied, pct: `${pct(replied)}%`, width: '76%', color: '#10b981' },
    { label: 'In Nurture', count: nurture, pct: `${pct(nurture)}%`, width: '64%', color: '#f59e0b' },
    { label: 'Won / Converted', count: won, pct: `${convRate}%`, width: '54%', color: '#ec4899' },
  ];

  const bySource = (data?.bySource || []).map((r) => ({ ...r, count: Number(r.count || 0) }));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{greeting()}, <span style={{ color: 'var(--accent)' }}>{me.settings.myName}</span></h1>
          <p className="page-sub">Here&apos;s what&apos;s happening with your leads and automation today.</p>
        </div>
        <select value={days} onChange={(e) => setDays(e.target.value)} style={{ width: 'auto', margin: 0, height: 36, fontWeight: 500 }}>
          <option value="7">Last 7 Days</option>
          <option value="30">Last 30 Days</option>
          <option value="90">Last 90 Days</option>
          <option value="all">All Time</option>
        </select>
      </div>

      {error && <div className="flash err">{error}</div>}

      <div className="kpi-grid">
        <div className="kpi-card t-purple">
          <div className="kpi-head">
            <div className="kpi-left">
              <div className="kpi-ico purple">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm14 10v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></svg>
              </div>
              <div>
                <div className="kpi-title">Total Leads</div>
                <div className="kpi-val">{data ? total.toLocaleString() : '—'}</div>
              </div>
            </div>
            <Sparkline id="total" values={trend.slice(-10).map((t) => t.leads)} color="#7c3aed" />
          </div>
          <div className="kpi-foot">
            {deltaPct != null && <span className="delta-pill">{deltaPct >= 0 ? `+${deltaPct}%` : `${deltaPct}%`}</span>}
            <span>{days === 'all' ? 'All saved leads' : `in last ${days} days`}</span>
          </div>
        </div>

        <div className="kpi-card t-blue kpi-click">
          <div className="kpi-head">
            <div className="kpi-left">
              <div className="kpi-ico blue">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
              </div>
              <div>
                <a className="kpi-title kpi-main-link" href="#/leads?last_contacted=day&sort=contacted_desc">Messaged Today</a>
                <div className="kpi-val">{data ? Number(s.messaged_today || 0).toLocaleString() : '—'}</div>
              </div>
            </div>
          </div>
          <div className="kpi-foot">
            <a className="kpi-sub-link" href="#/leads?last_contacted=ever&sort=contacted_desc">
              View all {Number(s.messaged_ever || 0).toLocaleString()} messaged leads →
            </a>
          </div>
        </div>

        <div className="kpi-card t-green">
          <div className="kpi-head">
            <div className="kpi-left">
              <div className="kpi-ico green">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><path d="M7 17L17 7M7 7h10v10" /></svg>
              </div>
              <div>
                <div className="kpi-title">Replied</div>
                <div className="kpi-val">{data ? replied.toLocaleString() : '—'}</div>
              </div>
            </div>
            <Sparkline id="rep" values={trend.slice(-10).map((t) => t.replied)} color="#16a34a" />
          </div>
          <div className="kpi-foot">
            <span className="delta-pill">{pct(replied)}%</span>
            <span>reply rate</span>
          </div>
        </div>

        <div className="kpi-card t-amber">
          <div className="kpi-head">
            <div className="kpi-left">
              <div className="kpi-ico amber">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><path d="M20 6L9 17l-5-5" /></svg>
              </div>
              <div>
                <div className="kpi-title">Won / Converted</div>
                <div className="kpi-val">{data ? won.toLocaleString() : '—'}</div>
              </div>
            </div>
            <Sparkline id="won" values={trend.slice(-10).map((t) => t.converted)} color="#d97706" />
          </div>
          <div className="kpi-foot">
            <span className="delta-pill">{convRate}%</span>
            <span>conversion rate</span>
          </div>
        </div>
      </div>

      <div className="dash-row-mid">
        <div className="card" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
            <h2 style={{ margin: 0 }}>Leads Trend</h2>
            <div className="seg-tabs">
              {[['leads', 'Leads'], ['replied', 'Replied'], ['converted', 'Converted']].map(([id, lbl]) => (
                <button key={id} type="button" className={metric === id ? 'on' : ''} onClick={() => setMetric(id)}>{lbl}</button>
              ))}
            </div>
          </div>
          {trend.length > 0 ? <TrendChart trend={trend} metric={metric} /> : <p className="muted small">Loading chart…</p>}
        </div>

        <div className="card" style={{ marginBottom: 0 }}>
          <h2>Lead Pipeline</h2>
          <div className="funnel-wrap">
            <div className="funnel-bars">
              {funnelStages.map((st) => (
                <div key={st.label} className="funnel-step" style={{ width: st.width, background: st.color }}>
                  {st.count} {st.label.split(' ')[0]} ({st.pct})
                </div>
              ))}
            </div>
            <div className="funnel-legend">
              {funnelStages.map((st) => (
                <div key={st.label} className="funnel-leg-row">
                  <span><span className="leg-dot" style={{ background: st.color }} />{st.label}</span>
                  <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{st.count}</strong>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="dash-row-low">
        <div style={{ display: 'grid', gap: 16 }}>
          <div className="card" style={{ marginBottom: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <div>
                <h2 style={{ margin: 0 }}>Automation Overview</h2>
                <div className="muted small">Your lead engagement sequence</div>
              </div>
              <div className="switch" onClick={toggleAutomation} role="switch" aria-checked={Boolean(data?.automation?.active)}>
                <span style={{ color: data?.automation?.active ? '#16a34a' : 'var(--muted)' }}>
                  {data?.automation?.active ? 'Active' : 'Paused'}
                </span>
                <span className={`switch-track ${data?.automation?.active ? 'on' : ''}`}>
                  <span className="switch-knob" />
                </span>
              </div>
            </div>
            <div className="seq-row">
              <div className="seq-step">
                <div className="seq-circle" style={{ background: '#f3e8ff', color: '#7c3aed' }}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="5 3 19 12 5 21 5 3" /></svg>
                </div>
                <span>New Lead<br /><span className="muted small">(Search / Auto)</span></span>
              </div>
              <span className="seq-arrow">→</span>
              <div className="seq-step">
                <div className="seq-circle" style={{ background: '#dcfce7', color: '#16a34a' }}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
                </div>
                <span>Send First<br />Message</span>
              </div>
              <span className="seq-arrow">→</span>
              <div className="seq-step">
                <div className="seq-circle" style={{ background: '#e0e7ff', color: '#4338ca' }}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 3" /></svg>
                </div>
                <span>Wait for<br />Reply</span>
              </div>
              <span className="seq-arrow">→</span>
              <div className="seq-step">
                <div className="seq-circle" style={{ background: '#dbeafe', color: '#2563eb' }}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" /></svg>
                </div>
                <span>Nurture<br />Sequence</span>
              </div>
              <span className="seq-arrow">→</span>
              <div className="seq-step">
                <div className="seq-circle" style={{ background: '#dcfce7', color: '#15803d' }}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 6L9 17l-5-5" /></svg>
                </div>
                <span>Convert /<br />Mark Won</span>
              </div>
            </div>
          </div>

          <div className="card" style={{ marginBottom: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h2 style={{ margin: 0 }}>Recent Leads</h2>
              <a className="small" href="#/leads">View All Leads →</a>
            </div>
            {!data ? (
              <p className="muted small">Loading…</p>
            ) : recent.length === 0 ? (
              <p className="muted small">No leads saved yet. <a href="#/search">Discover your first leads →</a></p>
            ) : (
              <div className="tablewrap" style={{ border: 'none', boxShadow: 'none' }}>
                <table>
                  <thead>
                    <tr><th>Lead</th><th>Source</th><th>Status</th><th>Last Activity</th><th /></tr>
                  </thead>
                  <tbody>
                    {recent.map((l) => {
                      const g = l.place_id ? google.details[l.place_id] : null;
                      const name = l.label || l.contact_name || g?.name || `Lead #${l.id}`;
                      const phone = l.phone || g?.phone || g?.phoneIntl || '';
                      const email = l.email || g?.email || '';
                      const ini = name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('') || 'LD';
                      const wa = waLink(phone, '');
                      return (
                        <tr key={l.id}>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                              <div className="lead-ava">{ini}</div>
                              <div>
                                <a href={`#/lead/${l.id}`}><strong>{name}</strong></a>
                                <div className="muted small">{[l.area, l.city].filter(Boolean).join(', ')}</div>
                              </div>
                            </div>
                          </td>
                          <td><SourceBadge type={l.source_type} /></td>
                          <td><span className="tag" style={{ marginLeft: 0 }}>{l.status}</span></td>
                          <td className="muted small nowrap">{fmtDate(l.last_contacted_at || l.updated_at)}</td>
                          <td className="nowrap" style={{ textAlign: 'right' }}>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                              {wa && (
                                <a href={wa} target="_blank" rel="noopener noreferrer" className="act-ico wa" title="WhatsApp" aria-label="WhatsApp">
                                  <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z" />
                                    <path d="M12.001 2C6.486 2 2 6.486 2 12c0 1.763.46 3.485 1.335 5.004L2 22l5.125-1.318A9.946 9.946 0 0 0 12.001 22C17.515 22 22 17.514 22 12S17.515 2 12.001 2zm0 18.2a8.16 8.16 0 0 1-4.16-1.137l-.298-.177-3.042.782.811-2.966-.195-.304A8.165 8.165 0 0 1 3.8 12c0-4.522 3.679-8.2 8.201-8.2 4.521 0 8.199 3.678 8.199 8.2 0 4.521-3.678 8.2-8.199 8.2z" />
                                  </svg>
                                </a>
                              )}
                              {email ? (
                                <a href={`mailto:${email}`} className="act-ico" title={email} aria-label="Email">
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                                  </svg>
                                </a>
                              ) : (
                                <a href={`#/lead/${l.id}`} className="act-ico" title="Add email in lead details" aria-label="Email" style={{ opacity: 0.45 }}>
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                                  </svg>
                                </a>
                              )}
                              {phone && (
                                <a href={`tel:${phone}`} className="act-ico" title={phone} aria-label="Call">
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" />
                                  </svg>
                                </a>
                              )}
                              <a href={`#/lead/${l.id}`} className="act-ico" title="Open lead" aria-label="Open lead">⋮</a>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div style={{ display: 'grid', gap: 16 }}>
          <div className="card" style={{ marginBottom: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <h2 style={{ margin: 0 }}>Setup Progress ({doneCount} of {checklist.length})</h2>
              <span className="small muted"><strong>{setupPct}%</strong></span>
            </div>
            <div className="prog-track"><div className="prog-fill" style={{ width: `${setupPct}%` }} /></div>
            <ul className="checklist">
              {checklist.map((c) => (
                <li key={c.id} className={c.done ? 'done' : ''}>
                  <span className="tick">{c.done ? '✓' : ''}</span>
                  {c.done ? <span>{c.label}</span> : <a href={c.href}>{c.label}</a>}
                </li>
              ))}
            </ul>
          </div>

          <div className="card" style={{ marginBottom: 0 }}>
            <h2>Top Lead Sources</h2>
            <div className="donut-wrap">
              <DonutChart sources={bySource} total={total} />
              <div style={{ flex: 1, minWidth: 150, display: 'grid', gap: 8 }}>
                {bySource.length === 0 ? (
                  <span className="muted small">No leads in this period yet.</span>
                ) : bySource.map((src) => {
                  const p = total > 0 ? Math.round((src.count / total) * 100) : 0;
                  return (
                    <div key={src.source_type} className="funnel-leg-row">
                      <span>
                        <span className="leg-dot" style={{ background: SOURCE_COLORS[src.source_type] || '#64748b' }} />
                        {SOURCE_NAMES[src.source_type] || src.source_type}
                      </span>
                      <span className="muted"><strong>{p}%</strong> ({src.count})</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
