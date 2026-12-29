import { useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { AppCtx } from '../ctx.js';
import { fmtDate } from '../messaging.js';
import { SearchSelect, SourceBadge } from '../shared.jsx';

const ALL_SOURCES = ['google', 'indiamart', 'tradeindia', 'linkedin', 'justdial', 'sulekha', 'apollo'];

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
  const gradId = `sp-${color.replace('#', '')}`;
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

function formatNextSchedule(iso, enabled) {
  if (!enabled || !iso) return { label: 'Paused', countdown: 'Disabled' };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { label: 'Scheduled', countdown: 'Active' };
  const nowDate = new Date();
  const todayStr = nowDate.toDateString();
  const tomorrow = new Date(nowDate);
  tomorrow.setDate(nowDate.getDate() + 1);
  const timeStr = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  let dayLabel = d.toLocaleDateString([], { day: 'numeric', month: 'short' });
  if (d.toDateString() === todayStr) dayLabel = 'Today';
  else if (d.toDateString() === tomorrow.toDateString()) dayLabel = 'Tomorrow';

  const diffMs = Math.max(0, d.getTime() - nowDate.getTime());
  const totalMins = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMins / 1440);
  const hrs = Math.floor((totalMins % 1440) / 60);
  const mins = totalMins % 60;
  let countdown = 'Due now';
  if (diffMs > 0) {
    countdown = days > 0 ? `In ${days}d ${hrs}h` : `In ${hrs}h ${mins}m`;
  }
  return { label: `${dayLabel} at ${timeStr}`, countdown };
}

export default function Automation() {
  const me = useContext(AppCtx);
  const [rule, setRule] = useState(null);
  const [savedRule, setSavedRule] = useState(null);
  const [runs, setRuns] = useState([]);
  const [stats, setStats] = useState({ discovered: 0, messagesSent: 0, replies: 0, won: 0, discovered7d: 0, messagesSent7d: 0, replies7d: 0, won7d: 0 });
  const [google, setGoogle] = useState({ total: 0, manual: 0, limit: null });
  const [sendInfo, setSendInfo] = useState({});
  const [showAllRuns, setShowAllRuns] = useState(false);
  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState(false);
  const [flash, setFlash] = useState('');
  const [error, setError] = useState('');

  const load = () => {
    api.get('/automation')
      .then((d) => {
        // The sending time is edited here too, so it travels with the rule.
        const r = { ...d.rule, send: { from: d.send.from, until: d.send.until } };
        setRule(r);
        setSavedRule(r);
        setSendInfo(d.send);
        setGoogle(d.google);
        setRuns(d.runs || []);
        if (d.stats) setStats(d.stats);
      })
      .catch((e) => setError(e.message));
  };

  useEffect(load, []);

  const nextSchedule = useMemo(
    () => formatNextSchedule(rule?.next_run_at, rule?.enabled),
    [rule?.next_run_at, rule?.enabled]
  );

  if (!rule) return <p className="muted">Loading automation…</p>;

  const toggleSource = (src) => {
    setRule((r) => {
      const has = r.sources.includes(src);
      const next = has ? r.sources.filter((s) => s !== src) : [...r.sources, src];
      return { ...r, sources: next };
    });
  };

  const toggleQuickActive = async (checked) => {
    const nextRule = { ...rule, enabled: checked };
    setRule(nextRule);
    setFlash('');
    setError('');
    try {
      await api.put('/automation', nextRule);
      setFlash(checked ? 'Auto-Pilot enabled.' : 'Auto-Pilot paused.');
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setFlash('');
    setError('');
    try {
      await api.put('/automation', rule);
      setFlash('Auto-Pilot settings saved.');
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const resetForm = () => {
    if (savedRule) setRule(savedRule);
    setFlash('');
    setError('');
  };

  const runNow = async () => {
    setRunning(true);
    setFlash('');
    setError('');
    try {
      await api.put('/automation', rule);
      const res = await api.post('/automation/run');
      setFlash(`Sweep finished${res.areas?.length ? ` (${res.areas.join(', ')})` : ''}: ${res.foundCount} found, ${res.savedCount} new leads saved, ${res.enrichedCount} enriched${res.aiCount ? `, ${res.aiCount} AI lines written` : ''}.${res.error ? ` Problems: ${res.error}` : ''}`);
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setRunning(false);
    }
  };

  const setTimes = (list) => setRule((r) => ({ ...r, run_times: list }));
  const addTime = () => {
    const next = ['08:00', '14:00', '18:00', '11:00', '16:00', '20:00'].find((t) => !rule.run_times.includes(t));
    setTimes([...rule.run_times, next || '12:00']);
  };
  const areaCount = new Set((rule.areas || '').split(/[\n,;]+/).map((a) => a.trim()).filter(Boolean)).size;
  const perDay = rule.run_times.length * (areaCount ? Math.min(areaCount, Number(rule.areas_per_run) || 3, 10) : 1);
  const sendNote = !sendInfo.enabled || !(sendInfo.whatsapp || sendInfo.email)
    ? 'Automatic sending is off, so nothing goes out until you turn it on in'
    : sendInfo.review ? 'You approve each day’s messages before they go out. Change that in' : 'Automatic sending is on. Change it in';

  const visibleRuns = showAllRuns ? runs : runs.slice(0, 5);

  return (
    <>
      <div className="ap-header">
        <div className="ap-title-wrap">
          <span className="ap-bolt-ico" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
            </svg>
          </span>
          <div>
            <h1>Auto-Pilot Lead Generation</h1>
            <p className="page-sub">Automatically discover, enrich and start conversations with new leads on a schedule.</p>
          </div>
        </div>

        <div className="ap-header-actions">
          <label className="ap-status-pill">
            <span className="ap-switch">
              <input type="checkbox" checked={rule.enabled} onChange={(e) => toggleQuickActive(e.target.checked)} />
              <span className="ap-switch-track" />
            </span>
            <div>
              <div className="ap-status-pill-title">Auto-Pilot</div>
              <div className="ap-status-pill-sub">{rule.enabled ? 'Currently Active' : 'Paused'}</div>
            </div>
          </label>

          <button type="button" className="btn primary" disabled={running} onClick={runNow} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polygon points="5 3 19 12 5 21 5 3" />
            </svg>
            {running ? 'Running Sweep…' : 'Run Sweep Now'}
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
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
              </span>
              <div>
                <div className="ap-kpi-lbl">Leads Discovered</div>
                <div className="ap-kpi-val">{stats.discovered.toLocaleString()}</div>
              </div>
            </div>
            <Sparkline color="#7c3aed" points={[12, 18, 15, 24, 21, 30, 34]} />
          </div>
          <span className="ap-kpi-badge">↑ +{stats.discovered7d} this week</span>
        </div>

        <div className="ap-kpi-card blue">
          <div className="ap-kpi-top">
            <div className="ap-kpi-left">
              <span className="ap-kpi-ico" aria-hidden="true">
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" />
                </svg>
              </span>
              <div>
                <div className="ap-kpi-lbl">Messages Sent</div>
                <div className="ap-kpi-val">{stats.messagesSent.toLocaleString()}</div>
              </div>
            </div>
            <Sparkline color="#2563eb" points={[10, 14, 19, 17, 25, 28, 33]} />
          </div>
          <span className="ap-kpi-badge">↑ +{stats.messagesSent7d} this week</span>
        </div>

        <div className="ap-kpi-card green">
          <div className="ap-kpi-top">
            <div className="ap-kpi-left">
              <span className="ap-kpi-ico" aria-hidden="true">
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
              </span>
              <div>
                <div className="ap-kpi-lbl">Replies</div>
                <div className="ap-kpi-val">{stats.replies.toLocaleString()}</div>
              </div>
            </div>
            <Sparkline color="#059669" points={[6, 9, 11, 16, 15, 22, 27]} />
          </div>
          <span className="ap-kpi-badge">↑ +{stats.replies7d} this week</span>
        </div>

        <div className="ap-kpi-card amber">
          <div className="ap-kpi-top">
            <div className="ap-kpi-left">
              <span className="ap-kpi-ico" aria-hidden="true">
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" />
                </svg>
              </span>
              <div>
                <div className="ap-kpi-lbl">Conversion (Won)</div>
                <div className="ap-kpi-val">{stats.won.toLocaleString()}</div>
              </div>
            </div>
            <Sparkline color="#d97706" points={[4, 6, 8, 10, 14, 17, 21]} />
          </div>
          <span className="ap-kpi-badge">↑ +{stats.won7d} this week</span>
        </div>
      </div>

      <div className="ap-main-grid">
        <form className="card" onSubmit={save}>
          <div className="ap-card-head">
            <div className="ap-card-head-left">
              <span className="ap-card-ico" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" />
                </svg>
              </span>
              <div>
                <h2>Schedule &amp; Targeting</h2>
                <p className="ap-card-sub">Configure where, how and when to find new leads.</p>
              </div>
            </div>
          </div>

          <label className="ap-enable-row">
            <span className="ap-switch">
              <input type="checkbox" checked={rule.enabled} onChange={(e) => setRule((r) => ({ ...r, enabled: e.target.checked }))} />
              <span className="ap-switch-track" />
            </span>
            <span>Enable scheduled Auto-Pilot</span>
          </label>

          <div className="two">
            <label>Business / Buyer type <span style={{ color: '#ef4444' }}>*</span>
              <SearchSelect
                value={rule.business_type}
                onChange={(v) => setRule((r) => ({ ...r, business_type: v }))}
                options={me.businessTypes}
                allowCustom
              />
            </label>
            <label>Target City <span style={{ color: '#ef4444' }}>*</span>
              <SearchSelect
                value={rule.city}
                onChange={(v) => setRule((r) => ({ ...r, city: v }))}
                options={me.cities}
                allowCustom
              />
            </label>
          </div>

          <label>Area or Locality <span className="muted">(optional)</span>
            <input value={rule.area || ''} onChange={(e) => setRule((r) => ({ ...r, area: e.target.value }))} placeholder="e.g. Sector 82, MIDC, Golf Course Road" />
          </label>

          <label>Sweep these localities <span className="muted">(one per line, optional)</span>
            <textarea
              rows={4}
              value={rule.areas || ''}
              onChange={(e) => setRule((r) => ({ ...r, areas: e.target.value }))}
              placeholder={'Sector 82\nSector 84\nGolf Course Road\nSohna Road'}
            />
          </label>

          <div className="two" style={{ alignItems: 'center', marginBottom: 14 }}>
            <label style={{ marginBottom: 0 }}>Localities per run
              <input type="number" min="1" max="10" value={rule.areas_per_run || 3} onChange={(e) => setRule((r) => ({ ...r, areas_per_run: e.target.value }))} />
            </label>
            <div className="ap-info-box">
              <span aria-hidden="true" style={{ fontWeight: 700, flexShrink: 0 }}>ⓘ</span>
              <span>{areaCount ? 'Each run searches the next few localities, then starts over.' : 'Add localities to keep finding new leads. The same city search returns mostly the same 20 businesses every day.'}</span>
            </div>
          </div>

          <label style={{ marginTop: 2 }}>Lead sources to scan <span style={{ color: '#ef4444' }}>*</span></label>
          <div className="ap-sources-grid">
            {ALL_SOURCES.map((src) => {
              const active = rule.sources.includes(src);
              return (
                <label key={src} className={`ap-source-chip ${active ? 'active' : ''}`}>
                  <input type="checkbox" checked={active} onChange={() => toggleSource(src)} />
                  <SourceBadge type={src} />
                </label>
              );
            })}
          </div>

          <div className="two">
            <label>Run frequency
              <select value={rule.frequency} onChange={(e) => setRule((r) => ({ ...r, frequency: e.target.value }))}>
                <option value="daily">Daily</option>
                <option value="every_3_days">Every 3 days</option>
                <option value="weekly">Weekly</option>
              </select>
            </label>
            <label>Max new leads per run
              <input type="number" min="1" max="50" value={rule.max_per_run} onChange={(e) => setRule((r) => ({ ...r, max_per_run: e.target.value }))} />
            </label>
          </div>

          <fieldset className="ap-times">
            <legend>Find leads at</legend>
            <div className="ap-times-row">
              {rule.run_times.map((t, i) => (
                <span className="ap-time" key={i}>
                  <input type="time" required aria-label={`Fetch time ${i + 1}`} value={t} onChange={(e) => setTimes(rule.run_times.map((x, j) => (j === i ? e.target.value : x)))} />
                  {rule.run_times.length > 1 && (
                    <button type="button" className="btn small" aria-label={`Remove fetch time ${i + 1}`} onClick={() => setTimes(rule.run_times.filter((_, j) => j !== i))}>×</button>
                  )}
                </span>
              ))}
              {rule.run_times.length < 6 && <button type="button" className="btn small" onClick={addTime}>+ Add a time</button>}
            </div>
            <p className="muted small">
              {rule.run_times.length === 1 ? 'Once' : `${rule.run_times.length} times`} on each run day.
              {rule.sources.includes('google') && ` Uses ${perDay} Google request${perDay === 1 ? '' : 's'} on those days${areaCount ? ' (one per locality)' : ''}.`}
            </p>
          </fieldset>

          <div className="two">
            <label>Start sending messages at
              <input type="time" required value={rule.send.from} onChange={(e) => setRule((r) => ({ ...r, send: { ...r.send, from: e.target.value } }))} />
            </label>
            <label>Stop sending at
              <input type="time" required value={rule.send.until} onChange={(e) => setRule((r) => ({ ...r, send: { ...r.send, until: e.target.value } }))} />
            </label>
          </div>
          <p className="muted small" style={{ marginTop: -6 }}>
            Messages are spread out between these times. {sendNote} <a href="#/outreach">Outreach settings</a>
          </p>
          {rule.run_times.some((t) => t >= rule.send.from) && (
            <p className="small" style={{ marginTop: -6 }}>Leads found after {rule.send.from} are messaged on the next day.</p>
          )}

          <label>Google requests by hand, per day
            <select
              value={rule.google_manual_limit ?? ''}
              onChange={(e) => setRule((r) => ({ ...r, google_manual_limit: e.target.value === '' ? null : Number(e.target.value) }))}
            >
              <option value="">No limit</option>
              <option value="0">None: only the times above</option>
              {[...new Set([1, 2, 3, 5, 10, 20, 50, rule.google_manual_limit || 1])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <p className="muted small" style={{ marginTop: -6 }}>
            Covers the Search button, Run Sweep Now and loading a lead from Google.
            Used today: {google.total} Google request{google.total === 1 ? '' : 's'}, {google.manual} by hand.
          </p>

          <label className="check" style={{ marginBottom: 10 }}>
            <input type="checkbox" checked={rule.auto_enrich} onChange={(e) => setRule((r) => ({ ...r, auto_enrich: e.target.checked }))} />
            Automatically extract public emails &amp; phones from lead websites
          </label>

          <label className="check" style={{ marginBottom: 18 }}>
            <input type="checkbox" checked={!!rule.ai_personal_line} onChange={(e) => setRule((r) => ({ ...r, ai_personal_line: e.target.checked }))} />
            Write a personal opening line for each new lead with AI (needs an Anthropic key in Settings)
          </label>

          <div className="ap-form-actions">
            <button className="btn primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save Auto-Pilot Settings'}
            </button>
            <button type="button" className="btn" onClick={resetForm}>Reset</button>
          </div>
        </form>

        <div className="ap-right-col">
          <div className="card">
            <div className="ap-card-head">
              <div className="ap-card-head-left">
                <span className="ap-card-ico" aria-hidden="true">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
                  </svg>
                </span>
                <div>
                  <h2>Run History</h2>
                  <p className="ap-card-sub">Track your automated lead discovery runs.</p>
                </div>
              </div>
              {runs.length > 5 && (
                <button type="button" className="ap-link-btn" onClick={() => setShowAllRuns((v) => !v)}>
                  {showAllRuns ? 'Show Less' : 'View All Runs →'}
                </button>
              )}
            </div>

            {runs.length === 0 ? (
              <p className="muted" style={{ margin: '8px 0 0' }}>No automated runs yet. Click <strong>Run Sweep Now</strong> to test your setup.</p>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table className="ap-runs-table">
                  <thead>
                    <tr>
                      <th>Run Date &amp; Time</th>
                      <th>Areas Scanned</th>
                      <th>Leads Found</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRuns.map((r) => {
                      const statusKind = r.status === 'error' ? 'error' : r.status === 'partial' ? 'partial' : 'ok';
                      const statusLabel = r.status === 'error' ? 'Error' : r.status === 'partial' ? 'Partial' : 'Completed';
                      return (
                        <tr key={r.id} title={r.error_message || `${r.saved_count} saved, ${r.enriched_count} enriched`}>
                          <td className="small">{fmtDate(r.created_at)}</td>
                          <td className="small muted">{r.areas_scanned || rule.city || '—'}</td>
                          <td><strong>{r.found_count}</strong> <span className="muted small">({r.saved_count} new)</span></td>
                          <td>
                            <span className={`ap-run-status ${statusKind}`}>
                              {statusKind === 'ok' ? '✓' : statusKind === 'partial' ? '!' : '✕'} {statusLabel}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="card ap-next-card">
            <div className="ap-card-head-left">
              <span className="ap-card-ico" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="4" width="18" height="18" rx="2" ry="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" />
                </svg>
              </span>
              <div>
                <div className="ap-next-title">Next Scheduled Run</div>
                <div className="ap-next-time">{nextSchedule.label}</div>
              </div>
            </div>
            <span className="ap-countdown-pill">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
              </svg>
              {nextSchedule.countdown}
            </span>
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
                  <h2>How Auto-Pilot Works</h2>
                  <p className="ap-card-sub">A simple 4-step process to keep your pipeline full.</p>
                </div>
              </div>
            </div>

            <div className="ap-steps-row">
              <div className="ap-step">
                <span className="ap-step-ico" aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </svg>
                </span>
                <div className="ap-step-title">Discover Leads</div>
                <div className="ap-step-desc">Finds leads from selected sources</div>
              </div>
              <div className="ap-step-arrow" aria-hidden="true">→</div>

              <div className="ap-step">
                <span className="ap-step-ico" aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polygon points="12 2 2 7 12 12 22 7 12 2" /><polyline points="2 17 12 22 22 17" /><polyline points="2 12 12 17 22 12" />
                  </svg>
                </span>
                <div className="ap-step-title">Enrich Data</div>
                <div className="ap-step-desc">Gets phone, email and other business details</div>
              </div>
              <div className="ap-step-arrow" aria-hidden="true">→</div>

              <div className="ap-step">
                <span className="ap-step-ico" aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" />
                  </svg>
                </span>
                <div className="ap-step-title">Send Message</div>
                <div className="ap-step-desc">Sends your first message via WhatsApp/Email</div>
              </div>
              <div className="ap-step-arrow" aria-hidden="true">→</div>

              <div className="ap-step">
                <span className="ap-step-ico" aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" />
                  </svg>
                </span>
                <div className="ap-step-title">Track &amp; Nurture</div>
                <div className="ap-step-desc">Tracks replies and moves leads to your pipeline</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
