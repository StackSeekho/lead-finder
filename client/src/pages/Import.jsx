import { useContext, useState } from 'react';
import { api } from '../api.js';
import { AppCtx } from '../ctx.js';

// Small CSV parser: handles quoted fields, commas and line breaks inside quotes, and a BOM.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const t = text.replace(/^﻿/, '');
  for (let i = 0; i < t.length; i += 1) {
    const c = t[i];
    if (quoted) {
      if (c === '"' && t[i + 1] === '"') { cell += '"'; i += 1; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',' || c === ';' || c === '\t') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i += 1;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

const FIELDS = [
  ['label', 'Business name', /^(business|company|name|label|firm|shop)/i],
  ['contact_name', 'Contact person', /(contact|person|owner|full ?name)/i],
  ['phone', 'Phone', /(phone|mobile|whatsapp|contact ?no|number)/i],
  ['email', 'Email', /mail/i],
  ['city', 'City', /city|town/i],
  ['area', 'Area / locality', /(area|locality|sector|location)/i],
  ['business_type', 'Business type', /(type|category|industry)/i],
  ['website', 'Website', /(web|site|url)/i],
  ['designation', 'Designation', /(designation|title|role)/i],
  ['notes', 'Notes', /(note|comment|remark)/i],
];

export default function Import() {
  const me = useContext(AppCtx);
  const [rows, setRows] = useState([]);
  const [headers, setHeaders] = useState([]);
  const [map, setMap] = useState({});
  const [defaults, setDefaults] = useState({ city: me.settings.defaultCity, business_type: me.settings.defaultBusinessType });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  const onFile = async (e) => {
    setResult(null);
    setError('');
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return setError('That file is over 5 MB. Split it into smaller files.');
    const all = parseCsv(await file.text());
    if (all.length < 2) return setError('The file needs a header row and at least one lead.');
    const [head, ...body] = all;
    setHeaders(head);
    setRows(body);
    const guess = {};
    for (const [key, , re] of FIELDS) {
      const idx = head.findIndex((h, i) => re.test(h) && !Object.values(guess).includes(i));
      if (idx >= 0) guess[key] = idx;
    }
    setMap(guess);
  };

  const run = async () => {
    setBusy(true);
    setError('');
    try {
      const payload = rows.slice(0, 2000).map((r) => Object.fromEntries(Object.entries(map).map(([k, i]) => [k, (r[i] || '').trim()])));
      setResult(await api.post('/leads/import', { rows: payload, ...defaults }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <p><a href="#/leads">&larr; All leads</a></p>
      <h1>Import leads from CSV</h1>
      <p className="muted">Export from Excel or Google Sheets as CSV. Duplicates of leads you already have (same phone, email or website) are skipped. Up to 2,000 rows at a time.</p>
      {error && <div className="flash err">{error}</div>}
      {result && (
        <div className="flash">
          Imported {result.created} new leads. {result.duplicates ? `${result.duplicates} were already in your list. ` : ''}
          {result.skipped ? `${result.skipped} empty rows skipped. ` : ''}<a href="#/leads?sort=score">See them →</a>
        </div>
      )}
      <div className="card">
        <label>CSV file<input type="file" accept=".csv,text/csv" onChange={onFile} /></label>
        {headers.length > 0 && (
          <>
            <h2>Match the columns ({rows.length} rows found)</h2>
            <div className="two">
              {FIELDS.map(([key, label]) => (
                <label key={key}>{label}
                  <select value={map[key] ?? ''} onChange={(e) => setMap((m) => {
                    const n = { ...m };
                    if (e.target.value === '') delete n[key]; else n[key] = Number(e.target.value);
                    return n;
                  })}>
                    <option value="">— not in file —</option>
                    {headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                  </select>
                </label>
              ))}
            </div>
            <div className="two">
              <label>City when the file has none<input value={defaults.city} onChange={(e) => setDefaults((d) => ({ ...d, city: e.target.value }))} /></label>
              <label>Business type when the file has none<input value={defaults.business_type} onChange={(e) => setDefaults((d) => ({ ...d, business_type: e.target.value }))} /></label>
            </div>
            <h3>Preview</h3>
            <div className="tablewrap">
              <table>
                <thead><tr>{FIELDS.filter(([k]) => map[k] !== undefined).map(([k, l]) => <th key={k}>{l}</th>)}</tr></thead>
                <tbody>
                  {rows.slice(0, 5).map((r, i) => (
                    <tr key={i}>{FIELDS.filter(([k]) => map[k] !== undefined).map(([k]) => <td key={k} className="small">{r[map[k]]}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p style={{ marginTop: 12 }}>
              <button type="button" className="btn primary" disabled={busy || !Object.keys(map).length} onClick={run}>
                {busy ? 'Importing…' : `Import ${Math.min(rows.length, 2000)} leads`}
              </button>
            </p>
          </>
        )}
      </div>
    </>
  );
}
