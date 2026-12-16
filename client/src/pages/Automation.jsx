import { useContext, useEffect, useState } from 'react';
import { api } from '../api.js';
import { AppCtx } from '../ctx.js';
import { fmtDate } from '../messaging.js';
import { SearchSelect, SourceBadge } from '../shared.jsx';

const ALL_SOURCES = ['google', 'indiamart', 'tradeindia', 'linkedin', 'justdial', 'sulekha', 'apollo'];

export default function Automation() {
  const me = useContext(AppCtx);
  const [rule, setRule] = useState(null);
  const [runs, setRuns] = useState([]);
  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState(false);
  const [flash, setFlash] = useState('');
  const [error, setError] = useState('');

  const load = () => {
    api.get('/automation')
      .then((d) => { setRule(d.rule); setRuns(d.runs || []); })
      .catch((e) => setError(e.message));
  };

  useEffect(load, []);

  if (!rule) return <p className="muted">Loading automation…</p>;

  const toggleSource = (src) => {
    setRule((r) => {
      const has = r.sources.includes(src);
      const next = has ? r.sources.filter((s) => s !== src) : [...r.sources, src];
      return { ...r, sources: next };
    });
  };

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setFlash('');
    setError('');
    try {
      await api.put('/automation', rule);
      setFlash('Auto-Pilot schedule saved.');
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const runNow = async () => {
    setRunning(true);
    setFlash('');
    setError('');
    try {
      await api.put('/automation', rule);
      const res = await api.post('/automation/run');
      setFlash(`Sweep finished: ${res.foundCount} found, ${res.savedCount} new leads saved, ${res.enrichedCount} enriched.`);
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setRunning(false);
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Auto-Pilot Lead Generation</h1>
          <p className="page-sub">Automatically discover, deduplicate, enrich, and save new leads on a schedule.</p>
        </div>
        <button type="button" className="btn primary" disabled={running} onClick={runNow}>
          {running ? 'Running sweep…' : 'Run sweep now'}
        </button>
      </div>

      {flash && <div className="flash">{flash}</div>}
      {error && <div className="flash err">{error}</div>}

      <div className="grid">
        <form className="card" onSubmit={save}>
          <h2>Schedule &amp; Targeting</h2>

          <label className="check" style={{ marginBottom: 14 }}>
            <input type="checkbox" checked={rule.enabled} onChange={(e) => setRule((r) => ({ ...r, enabled: e.target.checked }))} />
            <strong>Enable scheduled Auto-Pilot</strong>
          </label>

          <div className="two">
            <label>Business / buyer type
              <SearchSelect
                value={rule.business_type}
                onChange={(v) => setRule((r) => ({ ...r, business_type: v }))}
                options={me.businessTypes}
                allowCustom
              />
            </label>
            <label>Target city
              <SearchSelect
                value={rule.city}
                onChange={(v) => setRule((r) => ({ ...r, city: v }))}
                options={me.cities}
                allowCustom
              />
            </label>
          </div>

          <label>Area or locality <span className="muted">(optional)</span>
            <input value={rule.area || ''} onChange={(e) => setRule((r) => ({ ...r, area: e.target.value }))} placeholder="e.g. Sector 82, MIDC" />
          </label>

          <label style={{ marginTop: 4 }}>Lead sources to scan</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
            {ALL_SOURCES.map((src) => (
              <label key={src} className="check" style={{ margin: 0, padding: '6px 10px', border: '1px solid var(--border)', borderRadius: 8 }}>
                <input type="checkbox" checked={rule.sources.includes(src)} onChange={() => toggleSource(src)} />
                <SourceBadge type={src} />
              </label>
            ))}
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

          <label className="check" style={{ marginBottom: 16 }}>
            <input type="checkbox" checked={rule.auto_enrich} onChange={(e) => setRule((r) => ({ ...r, auto_enrich: e.target.checked }))} />
            Automatically extract public emails &amp; phones from lead websites
          </label>

          <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save Auto-Pilot settings'}</button>
        </form>

        <div className="card">
          <h2>Run History</h2>
          {rule.last_run_at && (
            <p className="muted small">
              Last run: <strong>{fmtDate(rule.last_run_at)}</strong>
              {rule.next_run_at && rule.enabled ? <> · Next run: <strong>{fmtDate(rule.next_run_at)}</strong></> : null}
            </p>
          )}
          {runs.length === 0 ? (
            <p className="muted">No automated runs yet. Click <strong>Run sweep now</strong> to test your setup.</p>
          ) : (
            <table>
              <thead>
                <tr><th>When</th><th>Status</th><th>Found</th><th>Saved</th><th>Enriched</th></tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id}>
                    <td className="small">{fmtDate(r.created_at)}</td>
                    <td><span className={`tag ${r.status === 'error' ? 'warn' : ''}`} style={{ marginLeft: 0 }}>{r.status}</span></td>
                    <td>{r.found_count}</td>
                    <td><strong>{r.saved_count}</strong></td>
                    <td>{r.enriched_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </>
  );
}
