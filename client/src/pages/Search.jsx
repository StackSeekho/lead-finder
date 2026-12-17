import { useCallback, useContext, useEffect, useState } from 'react';
import { api, qs } from '../api.js';
import { AppCtx } from '../ctx.js';
import { go } from '../router.js';
import { fmtDate, safeUrl, waLink, waNumber } from '../messaging.js';
import { Attribution, SearchSelect, SourceBadge } from '../shared.jsx';

const SOURCE_LIST = [
  { id: 'google', label: 'Google Maps' },
  { id: 'indiamart', label: 'IndiaMART' },
  { id: 'tradeindia', label: 'TradeIndia' },
  { id: 'linkedin', label: 'LinkedIn' },
  { id: 'justdial', label: 'Justdial' },
  { id: 'sulekha', label: 'Sulekha' },
  { id: 'apollo', label: 'Apollo.io' },
];

export default function Search({ query }) {
  const me = useContext(AppCtx);
  const activeSource = SOURCE_LIST.some((s) => s.id === query.source) ? query.source : 'google';
  const [form, setForm] = useState({
    source: activeSource,
    type: query.type ?? me.settings.defaultBusinessType,
    city: query.city ?? me.settings.defaultCity,
    area: query.area ?? me.settings.defaultArea ?? '',
  });
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [labels, setLabels] = useState({});
  const [saving, setSaving] = useState({});
  const [enriching, setEnriching] = useState(false);
  const [enrichMsg, setEnrichMsg] = useState('');

  const loadHistory = useCallback(() => {
    return api.get('/searches').then((j) => {
      setHistory(j.searches || []);
      return j.searches || [];
    }).catch(() => []);
  }, []);

  const loadSavedRun = useCallback((runId) => {
    setLoading(true);
    setError('');
    api.get(`/searches/${runId}`)
      .then((r) => {
        setResult(r);
        setLabels({});
        setForm({
          source: SOURCE_LIST.some((s) => s.id === r.source) ? r.source : 'google',
          type: r.type,
          city: r.city,
          area: r.area || '',
        });
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const searchKey = JSON.stringify([activeSource, query.type, query.city, query.area, query.token, query.t, query.run]);

  useEffect(() => {
    if (query.run) {
      loadHistory();
      loadSavedRun(query.run);
      return;
    }
    if (query.type && query.city) {
      setForm({ source: activeSource, type: query.type, city: query.city, area: query.area || '' });
      setLoading(true);
      setError('');
      api.get('/search' + qs({ source: activeSource, type: query.type, city: query.city, area: query.area, token: query.token }))
        .then((r) => {
          setResult(r);
          setLabels({});
          loadHistory();
          // Replace hash with ?run=<id> so refreshing the browser restores this saved search without re-billing the API.
          if (r.runId) {
            window.history.replaceState(null, '', '#/search' + qs({ run: r.runId }));
          }
        })
        .catch((e) => { setError(e.message); setResult(null); })
        .finally(() => setLoading(false));
      return;
    }
    // No query in URL: load recent searches and automatically restore the latest one.
    loadHistory().then((runs) => {
      if (runs.length) loadSavedRun(runs[0].id);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchKey]);

  const runSearch = (nextSource = form.source) => {
    go('/search', {
      source: nextSource,
      type: form.type.trim(),
      city: form.city.trim(),
      area: form.area.trim(),
      t: Date.now(),
    });
  };

  const submit = (e) => {
    e.preventDefault();
    runSearch(form.source);
  };

  const switchSource = (src) => {
    setForm((f) => ({ ...f, source: src }));
    if (form.type.trim() && form.city.trim()) {
      runSearch(src);
    }
  };

  const resultSource = result?.source || activeSource;
  const resultType = result?.type || query.type || form.type;
  const resultCity = result?.city || query.city || form.city;
  const resultArea = result?.area ?? query.area ?? '';

  const save = async (p) => {
    setSaving((s) => ({ ...s, [p.id]: true }));
    try {
      const r = await api.post('/leads', {
        place_id: p.id,
        source_type: p.sourceType || resultSource,
        external_url: p.externalUrl || p.mapsUrl || p.website || '',
        designation: p.designation || '',
        contact_name: resultSource === 'linkedin' || resultSource === 'apollo' ? p.name : '',
        phone: p.phone || '',
        email: p.email || '',
        city: resultCity,
        area: resultArea,
        business_type: resultType,
        fetched_at: result?.createdAt || '',
        label: labels[p.id] || (resultSource === 'google' ? '' : p.name),
      });
      setResult((res) => ({ ...res, saved: { ...res.saved, [p.id]: r.id } }));
    } catch (e) {
      alert(e.message);
    } finally {
      setSaving((s) => ({ ...s, [p.id]: false }));
    }
  };

  const enrichSearch = async () => {
    if (!result?.runId) return;
    setEnriching(true);
    setEnrichMsg('');
    setError('');
    try {
      const r = await api.post(`/searches/${result.runId}/enrich`);
      setResult((prev) => (prev ? { ...prev, places: r.places, saved: r.saved } : prev));
      setEnrichMsg(r.enrichedCount ? `Found contact details for ${r.enrichedCount} business(es).` : 'Checked available websites — no additional public emails found.');
    } catch (e) {
      setError(e.message);
    } finally {
      setEnriching(false);
    }
  };

  const hasEnrichable = Boolean(result?.runId && result?.places?.some((p) => p.website && !p.email));

  const where = [resultArea, resultCity].filter(Boolean).join(', ');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const portalQuery = [form.type, form.area, form.city].filter(Boolean).join(' ');
  const directLinks = result?.portalLinks || {
    indiamart: `https://dir.indiamart.com/search.mp?ss=${encodeURIComponent(portalQuery)}`,
    tradeindia: `https://www.tradeindia.com/search.html?keyword=${encodeURIComponent(portalQuery)}`,
    linkedinCompanies: `https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(portalQuery)}`,
    linkedinPeople: `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(portalQuery)}`,
    justdial: `https://www.justdial.com/${encodeURIComponent(form.city || 'India')}`,
    sulekha: 'https://www.sulekha.com/',
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Discover Leads</h1>
          <p className="page-sub">Searches are saved automatically so you can revisit results and shortlist leads anytime.</p>
        </div>
      </div>

      <div className="source-tabs" role="tablist" aria-label="Lead source">
        {SOURCE_LIST.map((s) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={form.source === s.id}
            className={`source-tab ${form.source === s.id ? 'on' : ''}`}
            onClick={() => switchSource(s.id)}
          >
            <SourceBadge type={s.id} />
            <span>{s.label}</span>
          </button>
        ))}
      </div>

      <form className="card searchform" onSubmit={submit}>
        <label>Industry / Business type
          <SearchSelect
            value={form.type}
            onChange={(v) => setForm((f) => ({ ...f, type: v }))}
            options={me.businessTypes}
            allowCustom
          />
        </label>
        <label>City
          <SearchSelect
            value={form.city}
            onChange={(v) => setForm((f) => ({ ...f, city: v }))}
            options={me.cities}
            allowCustom
          />
        </label>
        <label>Area or locality <span className="muted">(optional)</span>
          <input value={form.area} onChange={set('area')} placeholder="e.g. Sector 82, MIDC, Whitefield" />
        </label>
        <button className="btn primary" disabled={loading}>{loading ? 'Searching…' : 'Search'}</button>
      </form>

      {history.length > 0 && (
        <div className="portal-bar" style={{ gap: 6 }}>
          <span style={{ fontWeight: 600, color: 'var(--ink-2)' }}>Recent searches:</span>
          {history.slice(0, 8).map((h) => {
            const isCurrent = result?.runId === h.id;
            return (
              <button
                key={h.id}
                type="button"
                className={`btn small ${isCurrent ? 'primary' : ''}`}
                style={{ padding: '4px 9px', fontSize: 12 }}
                onClick={() => go('/search', { run: h.id })}
                title={fmtDate(h.created_at)}
              >
                {SOURCE_LIST.find((s) => s.id === h.source)?.label || h.source}: {h.business_type} · {h.city} ({h.result_count})
              </button>
            );
          })}
        </div>
      )}

      <div className="portal-bar">
        <span>Open live directory search:</span>
        <a href={directLinks.indiamart} target="_blank" rel="noopener noreferrer">IndiaMART ↗</a>
        <span>·</span>
        <a href={directLinks.tradeindia} target="_blank" rel="noopener noreferrer">TradeIndia ↗</a>
        <span>·</span>
        <a href={directLinks.justdial} target="_blank" rel="noopener noreferrer">Justdial ↗</a>
        <span>·</span>
        <a href={directLinks.sulekha} target="_blank" rel="noopener noreferrer">Sulekha ↗</a>
        <span>·</span>
        <a href={directLinks.linkedinCompanies} target="_blank" rel="noopener noreferrer">LinkedIn Companies ↗</a>
        <span>·</span>
        <a href={directLinks.linkedinPeople} target="_blank" rel="noopener noreferrer">LinkedIn People ↗</a>
      </div>

      {error && <div className="flash err">{error}</div>}
      {enrichMsg && <div className="flash">{enrichMsg}</div>}

      {result && !error && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 10 }}>
            <p className="muted small" style={{ margin: 0 }}>
              {result.places.length} {SOURCE_LIST.find((s) => s.id === resultSource)?.label} results for <strong>{resultType}</strong> in <strong>{where}</strong>
              {result.createdAt ? <> · Fetched {fmtDate(result.createdAt)}</> : null}.
              {result.demo && (
                <> Showing sample demo records — <a href="#/settings">add your API key in Settings</a> for live results.</>
              )}
            </p>
            {hasEnrichable && (
              <button type="button" className="btn small" disabled={enriching} onClick={enrichSearch}>
                {enriching ? 'Scanning websites for emails…' : 'Find emails from websites'}
              </button>
            )}
          </div>
          {result.places.length === 0 ? (
            <div className="card"><p className="muted" style={{ margin: 0 }}>No results found. Try a broader business type or city.</p></div>
          ) : (
            <>
              <div className="tablewrap">
                <table>
                  <thead>
                    <tr>
                      <th>Lead / Business</th>
                      <th>Details</th>
                      <th>Phone &amp; WhatsApp</th>
                      <th>Email</th>
                      <th>Link</th>
                      <th>Your label <span className="muted">(optional)</span></th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {result.places.map((p) => {
                      const savedId = result.saved[p.id];
                      const link = safeUrl(p.externalUrl || p.mapsUrl || p.website);
                      const waNum = waNumber(p.phoneIntl || p.phone);
                      const waHref = waLink(p.phoneIntl || p.phone, '');
                      return (
                        <tr key={p.id}>
                          <td>
                            <strong>{p.name}</strong>
                            {p.status && p.status !== 'OPERATIONAL' && <span className="tag warn">{p.status.toLowerCase().replace(/_/g, ' ')}</span>}
                            <div className="muted small">{p.address}</div>
                          </td>
                          <td className="small">
                            {p.rating != null
                              ? <>{p.rating} <span className="muted">({p.reviews})</span></>
                              : p.designation || <span className="muted">—</span>}
                          </td>
                          <td className="small nowrap">
                            {p.phone ? <div>{p.phone}</div> : <span className="muted">—</span>}
                            {waHref && (
                              <a href={waHref} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--wa)', fontWeight: 500 }}>
                                WA: +{waNum} ↗
                              </a>
                            )}
                          </td>
                          <td className="small">
                            {p.email
                              ? <a href={`mailto:${p.email}`}>{p.email}</a>
                              : <span className="muted">{p.website ? 'Not scanned' : '—'}</span>}
                          </td>
                          <td className="small nowrap">
                            {link ? <a href={link} target="_blank" rel="noopener noreferrer nofollow">Open ↗</a> : <span className="muted">—</span>}
                          </td>
                          <td>
                            <input
                              className="label-in"
                              placeholder={resultSource === 'google' ? 'e.g. Sharma, Sec 82' : p.name}
                              disabled={!!savedId}
                              value={labels[p.id] || ''}
                              onChange={(e) => setLabels((l) => ({ ...l, [p.id]: e.target.value }))}
                            />
                          </td>
                          <td>
                            {savedId
                              ? <a className="btn small" href={`#/lead/${savedId}`}>Shortlisted ✓</a>
                              : <button className="btn small primary" disabled={saving[p.id]} onClick={() => save(p)}>{saving[p.id] ? 'Saving…' : 'Shortlist'}</button>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {resultSource === 'google' && <Attribution />}
              {result.next && (
                <p style={{ marginTop: 14 }}>
                  <button
                    className="btn"
                    onClick={() => go('/search', { source: resultSource, type: resultType, city: resultCity, area: resultArea, token: result.next, t: Date.now() })}
                  >
                    More results
                  </button>
                </p>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
