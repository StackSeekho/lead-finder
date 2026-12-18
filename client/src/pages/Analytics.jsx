import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const pct1 = (a, b) => (b ? ((a / b) * 100).toFixed(1) : '0.0');

const SOURCE_META = {
  google: { label: 'Google', color: '#7c3aed' },
  indiamart: { label: 'IndiaMART', color: '#2563eb' },
  tradeindia: { label: 'TradeIndia', color: '#10b981' },
  justdial: { label: 'Justdial', color: '#f59e0b' },
  sulekha: { label: 'Sulekha', color: '#ec4899' },
  linkedin: { label: 'LinkedIn', color: '#0ea5e9' },
  apollo: { label: 'Apollo', color: '#8b5cf6' },
  manual: { label: 'Manual', color: '#64748b' },
};

const TREND_METRICS = [
  ['found', 'Leads Found', '#7c3aed'],
  ['contacted', 'Contacted', '#2563eb'],
  ['replied', 'Replied', '#10b981'],
  ['meetings', 'Meetings', '#f59e0b'],
  ['won', 'Won', '#e11d48'],
];

function Sparkline({ color, points }) {
  const max = Math.max(...points, 1);
  const min = Math.min(...points, 0);
  const span = max - min || 1;
  const w = 68;
  const h = 26;
  const coords = points.map((v, i) => {
    const x = (i / Math.max(1, points.length - 1)) * (w - 4) + 2;
    const y = h - 3 - ((v - min) / span) * (h - 6);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const line = `M ${coords.join(' L ')}`;
  const area = `${line} L ${w - 2},${h} L 2,${h} Z`;
  const gid = `an-sp-${color.replace('#', '')}`;
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} fill="none" aria-hidden="true" style={{ flexShrink: 0 }}>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gid})`} />
      <path d={line} stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function TrendChart({ series, metric, color, label }) {
  const [hoverIdx, setHoverIdx] = useState(null);
  const w = 640;
  const h = 200;
  const padL = 36;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  if (!series.length) {
    return <p className="muted" style={{ padding: '40px 0', textAlign: 'center' }}>No trend data in this period yet.</p>;
  }

  const values = series.map((r) => Number(r[metric] || 0));
  const maxVal = Math.max(...values, 4);
  const pts = series.map((r, i) => {
    const x = series.length === 1 ? padL + plotW / 2 : padL + (i / (series.length - 1)) * plotW;
    const y = padT + plotH - (values[i] / maxVal) * plotH;
    return { x, y, val: values[i], day: r.day };
  });

  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)},${padT + plotH} L ${pts[0].x.toFixed(1)},${padT + plotH} Z`;
  const active = hoverIdx !== null ? pts[hoverIdx] : pts[pts.length - 1];
  const gid = `an-trend-${metric}`;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(maxVal * t));

  return (
    <div style={{ position: 'relative' }}>
      <svg viewBox={`0 0 ${w} ${h}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.25" />
            <stop offset="100%" stopColor={color} stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {yTicks.map((tv, idx) => {
          const y = padT + plotH - (tv / maxVal) * plotH;
          return (
            <g key={idx}>
              <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
              <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="10.5" fill="#94a3b8">{tv}</text>
            </g>
          );
        })}

        <path d={areaPath} fill={`url(#${gid})`} />
        <path d={linePath} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />

        {pts.map((p, i) => (
          <g key={p.day} onMouseEnter={() => setHoverIdx(i)} onMouseLeave={() => setHoverIdx(null)} style={{ cursor: 'pointer' }}>
            <circle cx={p.x} cy={p.y} r={active?.day === p.day ? 5 : 3.2} fill="#fff" stroke={color} strokeWidth="2.2" />
            {(i === 0 || i === pts.length - 1 || i % Math.max(1, Math.floor(pts.length / 6)) === 0) && (
              <text x={p.x} y={h - 6} textAnchor="middle" fontSize="10.5" fill="#64748b">
                {new Date(p.day + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })}
              </text>
            )}
          </g>
        ))}

        {active && (
          <g transform={`translate(${Math.min(w - 135, Math.max(padL, active.x - 56))}, ${Math.max(4, active.y - 44)})`}>
            <rect width="114" height="34" rx="8" fill="#ffffff" stroke="#e2e8f0" />
            <text x="57" y="15" textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#0f172a">
              {active.val} {label}
            </text>
            <text x="57" y="28" textAnchor="middle" fontSize="10" fill="#64748b">
              {new Date(active.day + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}

function SourceDonut({ bySource, total }) {
  const size = 148;
  const stroke = 20;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  let offset = 0;

  if (!bySource.length || !total) {
    return (
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e2e8f0" strokeWidth={stroke} />
        <text x="50%" y="48%" textAnchor="middle" fontSize="20" fontWeight="800" fill="#0f172a">0</text>
        <text x="50%" y="62%" textAnchor="middle" fontSize="11" fill="#64748b">Total Leads</text>
      </svg>
    );
  }

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ flexShrink: 0 }}>
      <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
        {bySource.map((s) => {
          const frac = s.found / total;
          const dash = frac * circ;
          const color = SOURCE_META[s.source_type]?.color || '#64748b';
          const el = (
            <circle
              key={s.source_type}
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={color}
              strokeWidth={stroke}
              strokeDasharray={`${dash} ${circ - dash}`}
              strokeDashoffset={-offset}
            />
          );
          offset += dash;
          return el;
        })}
      </g>
      <text x="50%" y="48%" textAnchor="middle" fontSize="21" fontWeight="800" fill="#0f172a">{total.toLocaleString()}</text>
      <text x="50%" y="62%" textAnchor="middle" fontSize="11" fill="#64748b">Total Leads</text>
    </svg>
  );
}

export default function Analytics() {
  const [days, setDays] = useState(30);
  const [d, setD] = useState(null);
  const [trendMetric, setTrendMetric] = useState('found');
  const [channelTab, setChannelTab] = useState('whatsapp');
  const [error, setError] = useState('');

  useEffect(() => {
    setD(null);
    api.get(`/analytics?days=${days}`).then(setD).catch((e) => setError(e.message));
  }, [days]);

  const f = d?.funnel || {};
  const sentByChannel = (ch) => (d?.byChannel || []).filter((r) => r.channel === ch && r.status === 'sent').reduce((a, r) => a + r.n, 0);
  const failedByChannel = (ch) => (d?.byChannel || []).filter((r) => r.channel === ch && r.status === 'failed').reduce((a, r) => a + r.n, 0);

  const channelReplies = (ch) => (d?.byTemplate || [])
    .filter((t) => t.channel === ch)
    .reduce((a, t) => a + (t.replied || 0), 0);

  const dayRows = useMemo(() => {
    const daysList = [...new Set((d?.daily || []).map((r) => r.day))].sort();
    return daysList.slice(-10).map((day) => {
      const email = d.daily.find((r) => r.day === day && r.channel === 'email')?.n || 0;
      const wa = d.daily.find((r) => r.day === day && r.channel === 'whatsapp')?.n || 0;
      return { day, email, wa, total: email + wa };
    });
  }, [d]);

  const maxDaily = Math.max(...dayRows.map((r) => r.total), 1);
  const activeTrendMeta = TREND_METRICS.find((m) => m[0] === trendMetric) || TREND_METRICS[0];

  const chSent = sentByChannel(channelTab);
  const chFailed = failedByChannel(channelTab);
  const chDelivered = Math.max(0, chSent - chFailed);
  const chReplied = channelReplies(channelTab);

  const funnelTiers = [
    { label: 'Leads Found', val: f.found || 0, pctText: '100%', width: '100%', bg: 'linear-gradient(90deg, #7c3aed, #9333ea)' },
    { label: 'Contacted', val: f.contacted || 0, pctText: `${pct(f.contacted, f.found)}%`, width: '84%', bg: 'linear-gradient(90deg, #2563eb, #3b82f6)' },
    { label: 'Replied', val: f.replied || 0, pctText: `${pct(f.replied, f.found)}%`, width: '70%', bg: 'linear-gradient(90deg, #059669, #10b981)' },
    { label: 'Meetings', val: f.meetings || 0, pctText: `${pct(f.meetings, f.found)}%`, width: '56%', bg: 'linear-gradient(90deg, #d97706, #f59e0b)' },
    { label: 'Won', val: f.won || 0, pctText: `${pct1(f.won, f.found)}%`, width: '44%', bg: 'linear-gradient(90deg, #e11d48, #f43f5e)' },
  ];

  const trendSeries = d?.leadTrend || [];
  const sparkOf = (k) => {
    const arr = trendSeries.slice(-7).map((r) => Number(r[k] || 0));
    return arr.length >= 2 ? arr : [0, f[k] || 0];
  };

  return (
    <>
      <div className="ap-header">
        <div className="ap-title-wrap">
          <span className="ap-bolt-ico" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="20" x2="18" y2="10" /><line x1="12" y1="20" x2="12" y2="4" /><line x1="6" y1="20" x2="6" y2="14" />
            </svg>
          </span>
          <div>
            <h1>Analytics</h1>
            <p className="page-sub">Track lead discovery, outreach performance and conversions. See what's working and optimize your results.</p>
          </div>
        </div>
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ width: 'auto', marginBottom: 0, minWidth: 150 }}>
          <option value={7}>Last 7 Days</option>
          <option value={30}>Last 30 Days</option>
          <option value={90}>Last 90 Days</option>
          <option value={365}>Last Year</option>
        </select>
      </div>

      {error && <div className="flash err">{error}</div>}
      {!d ? <p className="muted">Loading analytics…</p> : (
        <>
          <div className="an-kpi-grid">
            <div className="an-kpi-card purple">
              <div className="ap-kpi-top">
                <div className="ap-kpi-left">
                  <span className="an-kpi-ico" aria-hidden="true">
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />
                    </svg>
                  </span>
                  <div>
                    <div className="ap-kpi-lbl">Leads Found</div>
                    <div className="an-kpi-val">{(f.found || 0).toLocaleString()}</div>
                  </div>
                </div>
                <Sparkline color="#7c3aed" points={sparkOf('found')} />
              </div>
              <div className="an-kpi-foot">Last {d.days} days</div>
            </div>

            <div className="an-kpi-card blue">
              <div className="ap-kpi-top">
                <div className="ap-kpi-left">
                  <span className="an-kpi-ico" aria-hidden="true">
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" />
                    </svg>
                  </span>
                  <div>
                    <div className="ap-kpi-lbl">Contacted</div>
                    <div className="an-kpi-val">{(f.contacted || 0).toLocaleString()}</div>
                  </div>
                </div>
                <Sparkline color="#2563eb" points={sparkOf('contacted')} />
              </div>
              <div className="an-kpi-foot">{pct(f.contacted, f.found)}% of total leads</div>
            </div>

            <div className="an-kpi-card green">
              <div className="ap-kpi-top">
                <div className="ap-kpi-left">
                  <span className="an-kpi-ico" aria-hidden="true">
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                    </svg>
                  </span>
                  <div>
                    <div className="ap-kpi-lbl">Replied</div>
                    <div className="an-kpi-val">{(f.replied || 0).toLocaleString()}</div>
                  </div>
                </div>
                <Sparkline color="#059669" points={sparkOf('replied')} />
              </div>
              <div className="an-kpi-foot">{pct(f.replied, f.contacted)}% reply rate</div>
            </div>

            <div className="an-kpi-card amber">
              <div className="ap-kpi-top">
                <div className="ap-kpi-left">
                  <span className="an-kpi-ico" aria-hidden="true">
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" />
                    </svg>
                  </span>
                  <div>
                    <div className="ap-kpi-lbl">Meetings</div>
                    <div className="an-kpi-val">{(f.meetings || 0).toLocaleString()}</div>
                  </div>
                </div>
                <Sparkline color="#d97706" points={sparkOf('meetings')} />
              </div>
              <div className="an-kpi-foot">{pct(f.meetings, f.contacted)}% of contacted</div>
            </div>

            <div className="an-kpi-card rose">
              <div className="ap-kpi-top">
                <div className="ap-kpi-left">
                  <span className="an-kpi-ico" aria-hidden="true">
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" />
                    </svg>
                  </span>
                  <div>
                    <div className="ap-kpi-lbl">Won / Converted</div>
                    <div className="an-kpi-val">{(f.won || 0).toLocaleString()}</div>
                  </div>
                </div>
                <Sparkline color="#e11d48" points={sparkOf('won')} />
              </div>
              <div className="an-kpi-foot">{pct1(f.won, f.found)}% conversion rate</div>
            </div>
          </div>

          <div className="an-row-2">
            <div className="card">
              <div className="ap-card-head">
                <div>
                  <h2>Lead &amp; Outreach Trend</h2>
                </div>
                <div className="an-seg-tabs">
                  {TREND_METRICS.map(([id, lbl]) => (
                    <button key={id} type="button" className={`an-seg-tab ${trendMetric === id ? 'on' : ''}`} onClick={() => setTrendMetric(id)}>
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <TrendChart series={trendSeries} metric={trendMetric} color={activeTrendMeta[2]} label={activeTrendMeta[1]} />
            </div>

            <div className="card">
              <div className="ap-card-head">
                <h2>Conversion Funnel</h2>
              </div>
              <div className="an-funnel">
                {funnelTiers.map((t) => (
                  <div key={t.label} className="an-funnel-tier" style={{ width: t.width, background: t.bg }}>
                    <span>{t.val.toLocaleString()}</span>
                    <span style={{ fontWeight: 500, opacity: 0.95 }}>{t.label} ({t.pctText})</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="an-row-equal">
            <div className="card">
              <div className="ap-card-head">
                <h2>Performance by Source</h2>
              </div>
              {d.bySource.length === 0 ? (
                <p className="muted">No leads in this period.</p>
              ) : (
                <div className="an-source-wrap">
                  <SourceDonut bySource={d.bySource} total={f.found || 0} />
                  <div className="an-source-legend">
                    {d.bySource.map((r) => {
                      const meta = SOURCE_META[r.source_type] || { label: r.source_type, color: '#64748b' };
                      return (
                        <div key={r.source_type} className="an-source-row">
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                            <span className="an-source-dot" style={{ background: meta.color }} />
                            <strong>{meta.label}</strong>
                          </span>
                          <span>
                            <strong>{pct(r.found, f.found)}%</strong>{' '}
                            <span className="muted small">({r.found})</span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="card">
              <div className="ap-card-head">
                <h2>Outreach Performance</h2>
                <div className="an-seg-tabs">
                  <button type="button" className={`an-seg-tab ${channelTab === 'email' ? 'on' : ''}`} onClick={() => setChannelTab('email')}>Email</button>
                  <button type="button" className={`an-seg-tab ${channelTab === 'whatsapp' ? 'on' : ''}`} onClick={() => setChannelTab('whatsapp')}>WhatsApp</button>
                </div>
              </div>
              <div className="an-outreach-grid">
                <div className="an-outreach-stat">
                  <span className="an-outreach-ico blue" aria-hidden="true">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" />
                    </svg>
                  </span>
                  <div className="muted small">Sent</div>
                  <div className="an-kpi-val" style={{ fontSize: 21 }}>{chSent}</div>
                </div>
                <div className="an-outreach-stat">
                  <span className="an-outreach-ico green" aria-hidden="true">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  </span>
                  <div className="muted small">Delivered</div>
                  <div className="an-kpi-val" style={{ fontSize: 21 }}>{chDelivered}</div>
                  <div className="muted small">({pct1(chDelivered, chSent)}%)</div>
                </div>
                <div className="an-outreach-stat">
                  <span className="an-outreach-ico sky" aria-hidden="true">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                    </svg>
                  </span>
                  <div className="muted small">Replied</div>
                  <div className="an-kpi-val" style={{ fontSize: 21 }}>{chReplied}</div>
                  <div className="muted small">({pct1(chReplied, chSent)}%)</div>
                </div>
                <div className="an-outreach-stat">
                  <span className="an-outreach-ico rose" aria-hidden="true">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </span>
                  <div className="muted small">Failed</div>
                  <div className="an-kpi-val" style={{ fontSize: 21 }}>{chFailed}</div>
                  <div className="muted small">({pct1(chFailed, chSent)}%)</div>
                </div>
              </div>
            </div>
          </div>

          <div className="an-row-3">
            <div className="card">
              <div className="ap-card-head">
                <h2>Top Performing Templates</h2>
                <a href="#/templates" className="ap-link-btn">View All Templates →</a>
              </div>
              {d.byTemplate.length === 0 ? (
                <p className="muted">No automatic messages sent in this period.</p>
              ) : (
                <div className="tablewrap">
                  <table className="ap-runs-table">
                    <thead>
                      <tr><th>Template</th><th>Channel</th><th>Sent</th><th>Replies</th><th>Reply Rate</th></tr>
                    </thead>
                    <tbody>
                      {d.byTemplate.map((r) => (
                        <tr key={`${r.template_id}-${r.channel}-${r.kind}`}>
                          <td><strong>{r.name}</strong>{r.kind === 'followup' && <span className="tag">Follow-up</span>}</td>
                          <td>
                            <span className={`ap-run-status ${r.channel === 'whatsapp' ? 'ok' : ''}`} style={r.channel === 'email' ? { background: '#ede9fe', color: '#6d28d9' } : undefined}>
                              {r.channel === 'email' ? 'Email' : 'WhatsApp'}
                            </span>
                          </td>
                          <td>{r.sent}</td>
                          <td>{r.replied}</td>
                          <td><strong>{pct1(r.replied, r.sent)}%</strong></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="card">
              <div className="ap-card-head">
                <h2>Sends Per Day</h2>
                <span className="muted small">Last 14 days</span>
              </div>
              {dayRows.length === 0 ? (
                <p className="muted" style={{ padding: '40px 0', textAlign: 'center' }}>Nothing sent yet.</p>
              ) : (
                <div className="an-bars-wrap">
                  {dayRows.map((row) => {
                    const hPct = Math.max(8, Math.round((row.total / maxDaily) * 100));
                    const lbl = new Date(row.day + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
                    return (
                      <div key={row.day} className="an-bar-col" title={`${lbl}: ${row.total} sent (${row.email} email, ${row.wa} WhatsApp)`}>
                        <span className="small muted" style={{ fontSize: 10 }}>{row.total}</span>
                        <div className="an-bar" style={{ height: `${hPct}%` }} />
                        <span className="an-bar-lbl">{lbl}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
}
