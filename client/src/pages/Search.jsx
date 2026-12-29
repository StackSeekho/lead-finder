import { useCallback, useContext, useEffect, useState } from 'react';
import { api, qs } from '../api.js';
import { AppCtx } from '../ctx.js';
import { go } from '../router.js';
import { fmtDate, safeUrl, waLink, waNumber, websiteUnknownFor } from '../messaging.js';
import { Attribution, SearchSelect, WebsiteInfo } from '../shared.jsx';

const SOURCE_LIST = [
  { id: 'google', label: 'Google Maps' },
  { id: 'indiamart', label: 'IndiaMART' },
  { id: 'tradeindia', label: 'TradeIndia' },
  { id: 'linkedin', label: 'LinkedIn' },
  { id: 'justdial', label: 'Justdial' },
  { id: 'sulekha', label: 'Sulekha' },
  { id: 'apollo', label: 'Apollo.io' },
];

function scorePlace(p) {
  const flags = [];
  let score = 0;
  if (p.phone || p.phoneIntl) { score += 25; flags.push('has_phone'); }
  if (p.email) { score += 25; flags.push('has_email'); }
  if (p.website) score += 10; else if (!websiteUnknownFor(p.sourceType)) flags.push('no_website');
  if (p.rating != null) { if (p.rating >= 4) score += 10; else flags.push('low_rating'); }
  if (p.reviews != null) { if (p.reviews >= 100) score += 15; else if (p.reviews >= 20) score += 10; else flags.push('few_reviews'); }
  if (p.status && !['OPERATIONAL', ''].includes(p.status)) { flags.push('closed'); score = Math.max(0, score - 50); }
  return { score: Math.min(100, score), flags };
}

const FILTER_CHIPS = [
  ['no_website', 'No Website'],
  ['low_rating', 'Rating < 4.0'],
  ['few_reviews', '< 20 Reviews'],
  ['has_phone', 'Has Phone'],
  ['has_email', 'Has Email'],
];

export function ScorePill({ score }) {
  const tone = score >= 60 ? 'good' : score >= 35 ? 'mid' : 'low';
  return <span className={`score-pill ${tone}`} title="Lead score: contact details and how established the business is">{score}</span>;
}

const BIZ_ICONS = [
  'M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  'M3 21h18M5 21V7l8-4v18m6 0V11l-6-4M9 9v.01M9 12v.01M9 15v.01',
  'M19 21V5a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5',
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
  const [needsKey, setNeedsKey] = useState(false);
  const [loading, setLoading] = useState(false);
  const [labels, setLabels] = useState({});
  const [saving, setSaving] = useState({});
  const [enriching, setEnriching] = useState(false);
  const [enrichMsg, setEnrichMsg] = useState('');
  const [chips, setChips] = useState([]);
  const [sortByScore, setSortByScore] = useState(false);
  const [selected, setSelected] = useState({});
  const [bulkBusy, setBulkBusy] = useState(false);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 10;

  const loadHistory = useCallback(() => {
    return api.get('/searches').then((j) => {
      setHistory(j.searches || []);
      return j.searches || [];
    }).catch(() => []);
  }, []);

  const loadSavedRun = useCallback((runId) => {
    setLoading(true);
    setError('');
    setNeedsKey(false);
    api.get(`/searches/${runId}`)
      .then((r) => {
        setResult(r);
        setLabels({});
        setSelected({});
        setPage(1);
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
      setNeedsKey(false);
      api.get('/search' + qs({ source: activeSource, type: query.type, city: query.city, area: query.area, token: query.token }))
        .then((r) => {
          setResult(r);
          setLabels({});
          setSelected({});
          setPage(1);
          loadHistory();
          if (r.runId) {
            window.history.replaceState(null, '', '#/search' + qs({ run: r.runId }));
          }
        })
        .catch((e) => { setError(e.message); setNeedsKey(e.code === 'missing_key'); setResult(null); })
        .finally(() => setLoading(false));
      return;
    }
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
    if (src === 'google') {
      // Google requests cost money: show the last saved results for this search, or wait for the Search button.
      const same = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();
      const last = history.find((h) => h.source === 'google' && same(h.business_type, form.type) && same(h.city, form.city) && same(h.area, form.area));
      if (last) go('/search', { run: last.id });
      else setResult(null);
      return;
    }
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
        website: p.website || '',
        rating: p.rating,
        reviews: p.reviews,
        business_status: p.status || '',
      });
      setResult((res) => ({ ...res, saved: { ...res.saved, [p.id]: r.id } }));
      if (r.duplicate) setEnrichMsg(r.message);
    } catch (e) {
      alert(e.message);
    } finally {
      setSaving((s) => ({ ...s, [p.id]: false }));
    }
  };

  const shortlistSelected = async () => {
    const ids = Object.keys(selected).filter((id) => selected[id] && !result?.saved?.[id]);
    if (!ids.length) return;
    setBulkBusy(true);
    try {
      for (const id of ids) {
        const p = result.places.find((x) => x.id === id);
        if (p) await save(p);
      }
      setSelected({});
    } finally {
      setBulkBusy(false);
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

  const clearHistory = async () => {
    if (!window.confirm('Clear all recent search history? (Your shortlisted leads stay saved, but some may lose their Google name until you load it again.)')) return;
    await api.del('/searches');
    setHistory([]);
    setResult(null);
  };

  const exportResultsCsv = () => {
    if (!result?.places?.length) return;
    const cols = ['name', 'address', 'rating', 'reviews', 'phone', 'email', 'website', 'externalUrl'];
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [cols.join(','), ...result.places.map((p) => cols.map((c) => esc(p[c])).join(','))];
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `search-${resultSource}-${resultCity || 'leads'}.csv`;
    a.click();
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

  const allPlaces = (result?.places || [])
    .map((p) => ({ p, ...scorePlace(p) }))
    .filter(({ flags }) => chips.every((c) => flags.includes(c)))
    .sort((a, b) => (sortByScore ? b.score - a.score : 0));

  const totalPages = Math.max(1, Math.ceil(allPlaces.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visiblePlaces = allPlaces.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const selectedCount = Object.keys(selected).filter((id) => selected[id] && !result?.saved?.[id]).length;

  const dailyUsed = me.counts?.leads ?? 0;
  const dailyCap = 1000;
  const dailyPct = Math.min(100, Math.round((dailyUsed / dailyCap) * 100));

const SOURCE_DOTS = {
  google: '#6366f1',
  indiamart: '#ea580c',
  tradeindia: '#16a34a',
  linkedin: '#0284c7',
  justdial: '#ca8a04',
  sulekha: '#db2777',
  apollo: '#4f46e5',
};

  return (
    <>
      <div className="page-head" style={{ alignItems: 'center', marginBottom: 12 }}>
        <div>
          <h1 style={{ marginBottom: 2 }}>Discover Leads</h1>
          <p className="page-sub">Search and extract business leads across Google, directories, and B2B sources.</p>
        </div>
        <div className="daily-box" style={{ padding: '8px 12px', minWidth: 200 }}>
          <div className="daily-box-top" style={{ marginBottom: 4 }}>
            <span className="muted">Saved Leads</span>
            <strong>{dailyUsed.toLocaleString()} / {dailyCap.toLocaleString()}</strong>
          </div>
          <div className="daily-box-bar">
            <div className="prog-track"><div className="prog-fill" style={{ width: `${dailyPct}%` }} /></div>
            <span className="small muted">{dailyPct}%</span>
          </div>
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
            <span className="leg-dot" style={{ marginRight: 0, background: form.source === s.id ? '#fff' : SOURCE_DOTS[s.id] }} />
            <span>{s.label}</span>
          </button>
        ))}
      </div>

      <div className="card" style={{ padding: '12px 16px', marginBottom: 12 }}>
        <form className="searchform" style={{ gap: 10 }} onSubmit={submit}>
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
          <button className="btn primary" disabled={loading} style={{ height: 36 }}>
            {loading ? 'Searching…' : 'Search'}
          </button>
        </form>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border)', fontSize: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
            {history.length > 0 && (
              <>
                <span className="muted" style={{ fontWeight: 600 }}>Recent:</span>
                {history.slice(0, 3).map((h) => {
                  const isCurrent = result?.runId === h.id;
                  return (
                    <button
                      key={h.id}
                      type="button"
                      className={`chip ${isCurrent ? 'on' : ''}`}
                      style={{ padding: '2px 9px', fontSize: 11.5 }}
                      onClick={() => go('/search', { run: h.id })}
                      title={fmtDate(h.created_at)}
                    >
                      {SOURCE_LIST.find((s) => s.id === h.source)?.label || h.source}: {h.business_type} · {h.city} ({h.result_count})
                    </button>
                  );
                })}
                {history.length > 3 && (
                  <select
                    value=""
                    onChange={(e) => e.target.value && go('/search', { run: Number(e.target.value) })}
                    style={{ width: 'auto', margin: 0, padding: '2px 8px', fontSize: 11.5, height: 26 }}
                  >
                    <option value="">+{history.length - 3} more…</option>
                    {history.slice(3).map((h) => (
                      <option key={h.id} value={h.id}>
                        {SOURCE_LIST.find((s) => s.id === h.source)?.label || h.source}: {h.business_type} · {h.city} ({h.result_count})
                      </option>
                    ))}
                  </select>
                )}
                <button type="button" className="btn small" style={{ padding: '2px 8px', fontSize: 11.5 }} onClick={clearHistory}>Clear</button>
              </>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', color: 'var(--muted)' }}>
            <span>Live:</span>
            <a href={directLinks.indiamart} target="_blank" rel="noopener noreferrer">IndiaMART ↗</a>
            <span>·</span>
            <a href={directLinks.tradeindia} target="_blank" rel="noopener noreferrer">TradeIndia ↗</a>
            <span>·</span>
            <a href={directLinks.justdial} target="_blank" rel="noopener noreferrer">Justdial ↗</a>
            <span>·</span>
            <a href={directLinks.sulekha} target="_blank" rel="noopener noreferrer">Sulekha ↗</a>
            <span>·</span>
            <a href={directLinks.linkedinCompanies} target="_blank" rel="noopener noreferrer">LinkedIn ↗</a>
          </div>
        </div>
      </div>

      {error && <div className="flash err">{error}{needsKey && <> <a href="#/settings?tab=keys">Open Settings →</a></>}</div>}
      {enrichMsg && <div className="flash">{enrichMsg}</div>}

      {result && !error && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
            <div>
              <strong style={{ fontSize: 15 }}>
                {result.places.length} {SOURCE_LIST.find((s) => s.id === resultSource)?.label} results for {resultType} in {where}
              </strong>
              <div className="muted small">
                {result.createdAt ? `Fetched on ${fmtDate(result.createdAt)}` : ''}
                {result.cached && ' · Already fetched today, so Google was not used again'}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {selectedCount > 0 && (
                <button type="button" className="btn small primary" disabled={bulkBusy} onClick={shortlistSelected}>
                  {bulkBusy ? 'Shortlisting…' : `Shortlist selected (${selectedCount})`}
                </button>
              )}
              {hasEnrichable && (
                <button type="button" className="btn small" disabled={enriching} onClick={enrichSearch}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" /><polyline points="22,6 12,13 2,6" /></svg>
                  {enriching ? 'Scanning websites…' : 'Find emails from websites'}
                </button>
              )}
              {result.places.length > 0 && (
                <button type="button" className="btn small" onClick={exportResultsCsv}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
                  Export CSV
                </button>
              )}
            </div>
          </div>

          {result.places.length === 0 ? (
            <div className="card"><p className="muted" style={{ margin: 0 }}>No results found. Try a broader business type or city.</p>
              {result.next && (
                <button type="button" className="btn small" style={{ marginTop: 10 }} onClick={() => go('/search', { source: resultSource, type: resultType, city: resultCity, area: resultArea, token: result.next, t: Date.now() })}>
                  Check the next page →
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="chip-row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                  <span className="small muted">Show only:</span>
                  <button
                    type="button"
                    className={`chip ${chips.length === 0 ? 'on' : ''}`}
                    onClick={() => { setChips([]); setPage(1); }}
                  >
                    All Results
                  </button>
                  {FILTER_CHIPS.map(([id, label]) => {
                    const on = chips.includes(id);
                    return (
                      <button
                        key={id}
                        type="button"
                        className={`chip ${on ? 'on' : ''}`}
                        onClick={() => { setChips((c) => (on ? c.filter((x) => x !== id) : [...c, id])); setPage(1); }}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                <label className="check small" style={{ margin: 0 }}>
                  <input type="checkbox" checked={sortByScore} onChange={(e) => setSortByScore(e.target.checked)} />
                  Best leads first
                </label>
              </div>

              <div className="tablewrap">
                <table>
                  <thead>
                    <tr>
                      <th style={{ width: 32 }}>
                        <input
                          type="checkbox"
                          style={{ width: 'auto', margin: 0 }}
                          checked={visiblePlaces.length > 0 && visiblePlaces.every((x) => selected[x.p.id] || result.saved[x.p.id])}
                          onChange={(e) => {
                            const next = { ...selected };
                            for (const { p } of visiblePlaces) {
                              if (!result.saved[p.id]) next[p.id] = e.target.checked;
                            }
                            setSelected(next);
                          }}
                        />
                      </th>
                      <th>Lead / Business</th>
                      <th>Rating</th>
                      <th>Reviews</th>
                      <th>Phone &amp; WhatsApp</th>
                      <th>Email</th>
                      <th>Website / Link</th>
                      <th>Label</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visiblePlaces.map(({ p, score, flags }, idx) => {
                      const savedId = result.saved[p.id];
                      const site = safeUrl(p.website);
                      const listing = safeUrl(p.externalUrl || p.mapsUrl);
                      const missingSite = websiteUnknownFor(resultSource) ? 'Website not listed' : 'No website';
                      const waNum = waNumber(p.phoneIntl || p.phone);
                      const waHref = waLink(p.phoneIntl || p.phone, '');
                      const iconPath = BIZ_ICONS[idx % BIZ_ICONS.length];
                      return (
                        <tr key={p.id}>
                          <td>
                            <input
                              type="checkbox"
                              style={{ width: 'auto', margin: 0 }}
                              disabled={!!savedId}
                              checked={Boolean(savedId || selected[p.id])}
                              onChange={(e) => setSelected((s) => ({ ...s, [p.id]: e.target.checked }))}
                            />
                          </td>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                              <div className={`biz-ico c${idx % 5}`}>
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d={iconPath} /></svg>
                              </div>
                              <div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                  <strong>{p.name}</strong>
                                  <ScorePill score={score} />
                                  {p.status && !['OPERATIONAL', ''].includes(p.status) && <span className="tag warn">{p.status.toLowerCase().replace(/_/g, ' ')}</span>}
                                </div>
                                <WebsiteInfo url={site} missing={missingSite} />
                                <div className="muted small" style={{ maxWidth: 320 }}>{p.address}</div>
                              </div>
                            </div>
                          </td>
                          <td className="small nowrap">
                            {p.rating != null ? <><span style={{ color: '#f59e0b' }}>★</span> <strong>{p.rating}</strong></> : <span className="muted">—</span>}
                          </td>
                          <td className="small muted nowrap">
                            {p.reviews != null ? `(${p.reviews})` : p.designation || '—'}
                          </td>
                          <td className="small nowrap">
                            {p.phone ? (
                              <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--muted)" strokeWidth="2"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z" /></svg>
                                <span>{p.phone}</span>
                              </div>
                            ) : <span className="muted">—</span>}
                            {waHref && (
                              <a href={waHref} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: 'var(--wa)', fontWeight: 600, marginTop: 2 }}>
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M12.031 2c-5.516 0-9.969 4.453-9.969 9.969 0 1.766.469 3.484 1.344 5L2 22l5.156-1.344c1.469.797 3.141 1.219 4.875 1.219 5.516 0 9.969-4.453 9.969-9.969S17.547 2 12.031 2zm5.813 14.125c-.25.703-1.438 1.344-2 1.422-.516.078-1.172.109-1.891-.125-.438-.141-1-.328-1.719-.641-3.031-1.313-5-4.375-5.156-4.578-.156-.203-1.234-1.641-1.234-3.125s.781-2.219 1.063-2.516c.281-.297.609-.375.813-.375.203 0 .406 0 .578.016.188.016.438-.078.688.516.25.609.859 2.094.938 2.25.078.156.125.344.016.547-.109.203-.156.344-.313.516-.156.172-.328.391-.469.516-.156.156-.313.328-.141.625.172.297.766 1.266 1.641 2.047 1.125 1 2.078 1.313 2.375 1.469.297.156.469.125.641-.078.172-.203.734-.859.938-1.156.203-.297.391-.25.656-.156.266.094 1.688.797 1.984.938.297.141.484.219.563.344.078.125.078.734-.172 1.438z" /></svg>
                                <span>+{waNum} ↗</span>
                              </a>
                            )}
                          </td>
                          <td className="small">
                            {p.email
                              ? <a href={`mailto:${p.email}`}>{p.email}</a>
                              : <span className="muted">{p.website ? 'Not scanned' : '—'}</span>}
                          </td>
                          <td className="small nowrap">
                            {site && <div><a href={site} target="_blank" rel="noopener noreferrer nofollow">Website ↗</a></div>}
                            {listing && listing !== site && (
                              <div><a className="muted" href={listing} target="_blank" rel="noopener noreferrer nofollow">{resultSource === 'google' ? 'Maps' : resultSource === 'linkedin' || resultSource === 'apollo' ? 'Profile' : 'Listing'} ↗</a></div>
                            )}
                            {!site && !listing && <span className="muted">—</span>}
                          </td>
                          <td>
                            {savedId ? (
                              <span className="tag" style={{ marginLeft: 0, background: '#f3e8ff', color: '#6d28d9' }}>Shortlisted</span>
                            ) : (
                              <input
                                className="label-in"
                                style={{ minWidth: 120, padding: '5px 8px', fontSize: 12.5 }}
                                placeholder="Add label…"
                                value={labels[p.id] || ''}
                                onChange={(e) => setLabels((l) => ({ ...l, [p.id]: e.target.value }))}
                              />
                            )}
                          </td>
                          <td className="nowrap">
                            <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                              {savedId ? (
                                <a className="act-ico" href={`#/lead/${savedId}`} title="Shortlisted — open lead" style={{ color: 'var(--accent)', borderColor: '#ddd6fe', background: '#f5f3ff' }}>
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="1.5"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" /></svg>
                                </a>
                              ) : (
                                <button type="button" className="act-ico" disabled={saving[p.id]} onClick={() => save(p)} title="Shortlist lead" style={{ color: 'var(--accent)' }}>
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" /></svg>
                                </button>
                              )}
                              {waHref && (
                                <a href={waHref} target="_blank" rel="noopener noreferrer" className="act-ico wa" title="Open WhatsApp">
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M12.031 2c-5.516 0-9.969 4.453-9.969 9.969 0 1.766.469 3.484 1.344 5L2 22l5.156-1.344c1.469.797 3.141 1.219 4.875 1.219 5.516 0 9.969-4.453 9.969-9.969S17.547 2 12.031 2zm5.813 14.125c-.25.703-1.438 1.344-2 1.422-.516.078-1.172.109-1.891-.125-.438-.141-1-.328-1.719-.641-3.031-1.313-5-4.375-5.156-4.578-.156-.203-1.234-1.641-1.234-3.125s.781-2.219 1.063-2.516c.281-.297.609-.375.813-.375.203 0 .406 0 .578.016.188.016.438-.078.688.516.25.609.859 2.094.938 2.25.078.156.125.344.016.547-.109.203-.156.344-.313.516-.156.172-.328.391-.469.516-.156.156-.313.328-.141.625.172.297.766 1.266 1.641 2.047 1.125 1 2.078 1.313 2.375 1.469.297.156.469.125.641-.078.172-.203.734-.859.938-1.156.203-.297.391-.25.656-.156.266.094 1.688.797 1.984.938.297.141.484.219.563.344.078.125.078.734-.172 1.438z" /></svg>
                                </a>
                              )}
                              {savedId ? (
                                <a href={`#/lead/${savedId}`} className="act-ico" title="Lead details">
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></svg>
                                </a>
                              ) : (
                                <button type="button" className="act-ico" onClick={() => save(p)} title="Shortlist & open">
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></svg>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="pager-bar">
                <span className="small muted">
                  Showing {(safePage - 1) * PAGE_SIZE + 1} – {Math.min(safePage * PAGE_SIZE, allPlaces.length)} of {allPlaces.length} results
                </span>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  {totalPages > 1 && (
                    <div className="pager-btns">
                      <button type="button" disabled={safePage <= 1} onClick={() => setPage((x) => x - 1)}>‹</button>
                      {Array.from({ length: totalPages }, (_, i) => i + 1).map((n) => (
                        <button key={n} type="button" className={safePage === n ? 'on' : ''} onClick={() => setPage(n)}>{n}</button>
                      ))}
                      <button type="button" disabled={safePage >= totalPages} onClick={() => setPage((x) => x + 1)}>›</button>
                    </div>
                  )}
                  {result.next && (
                    <button
                      type="button"
                      className="btn small"
                      onClick={() => go('/search', { source: resultSource, type: resultType, city: resultCity, area: resultArea, token: result.next, t: Date.now() })}
                    >
                      Fetch more from {SOURCE_LIST.find((s) => s.id === resultSource)?.label} →
                    </button>
                  )}
                </div>
              </div>
              {resultSource === 'google' && <Attribution />}
            </>
          )}
        </>
      )}
    </>
  );
}
