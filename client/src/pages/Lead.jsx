import { useContext, useEffect, useState } from 'react';
import { api } from '../api.js';
import { AppCtx } from '../ctx.js';
import { go } from '../router.js';
import { fmtDate, safeUrl } from '../messaging.js';
import { ScorePill } from './Search.jsx';
import { Attribution, MessageButtons, TemplatePicker, defaultTemplate, useGoogleDetails, useTemplates } from '../shared.jsx';

const FIELDS = ['label', 'contact_name', 'designation', 'phone', 'email', 'city', 'area', 'business_type', 'external_url', 'listings', 'personal_line', 'notes', 'source', 'status'];

export default function Lead({ id }) {
  const me = useContext(AppCtx);
  const isNew = id === 'new';
  const [lead, setLead] = useState(null);
  const [form, setForm] = useState(null);
  const [acts, setActs] = useState([]);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');
  const [enriching, setEnriching] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [note, setNote] = useState('');
  const templates = useTemplates();
  const [waId, setWaId] = useState(0);
  const [emId, setEmId] = useState(0);

  const load = () => {
    if (isNew) {
      const blank = Object.fromEntries(FIELDS.map((f) => [f, '']));
      setForm({ ...blank, city: me.settings.defaultCity, business_type: me.settings.defaultBusinessType, status: 'New', source: 'Added by hand' });
      return;
    }
    api.get('/leads/' + id).then((r) => {
      setLead(r.lead);
      setForm(Object.fromEntries(FIELDS.map((f) => [f, r.lead[f] ?? ''])));
      setActs(r.activities);
    }).catch((e) => setError(e.message));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [id]);

  useEffect(() => {
    if (templates.length && lead) {
      setWaId(defaultTemplate(templates, 'whatsapp', lead.status === 'Messaged'));
      setEmId(defaultTemplate(templates, 'email', false));
    }
  }, [templates, lead?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const isGoogle = Boolean(lead?.place_id && (!lead.source_type || lead.source_type === 'google'));
  const google = useGoogleDetails(isGoogle ? [lead.place_id] : []);
  const g = isGoogle ? google.details[lead.place_id] : null;

  if (error) return <><p><a href="#/leads">&larr; All leads</a></p><div className="flash err">{error}</div></>;
  if (!form) return <p className="muted">Loading…</p>;

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    try {
      if (isNew) {
        const r = await api.post('/leads', form);
        go('/lead/' + r.id);
      } else {
        await api.put('/leads/' + id, form);
        setFlash('Lead saved.');
        load();
      }
    } catch (err) {
      alert(err.message);
    }
  };

  const addNote = async (e) => {
    e.preventDefault();
    if (!note.trim()) return;
    await api.post(`/leads/${id}/notes`, { note });
    setNote('');
    load();
  };

  const remove = async () => {
    if (!confirm('Delete this lead and its history?')) return;
    await api.del('/leads/' + id);
    go('/leads');
  };

  const enrich = async () => {
    setEnriching(true);
    setFlash('');
    setError('');
    try {
      const r = await api.post(`/leads/${id}/enrich`, { url: form.external_url });
      setFlash(r.found?.length ? `Found ${r.found.join(' and ')}.` : 'Checked website — no new public contact found.');
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setEnriching(false);
    }
  };

  const aiLine = async () => {
    setAiBusy(true);
    setFlash('');
    setError('');
    try {
      const r = await api.post(`/leads/${id}/ai-line`);
      setForm((f) => ({ ...f, personal_line: r.line }));
      setFlash('Personal line written and saved. Edit it if you like.');
      api.get('/leads/' + id).then((x) => setActs(x.activities)).catch(() => {});
    } catch (err) {
      alert(err.message);
    } finally {
      setAiBusy(false);
    }
  };

  const field = (name, label, hint, type = 'text') => (
    <label>{label}{hint && <> <span className="muted small">{hint}</span></>}
      {type === 'textarea'
        ? <textarea rows={3} value={form[name]} onChange={set(name)} />
        : <input type={type} value={form[name]} onChange={set(name)} />}
    </label>
  );

  const title = isNew ? 'Add a lead' : (lead.label || lead.contact_name || g?.name || `Lead #${lead.id}`);

  return (
    <>
      <p><a href="#/leads">&larr; All leads</a></p>
      <h1>{title} {!isNew && <ScorePill score={lead.score || 0} />}</h1>
      {!isNew && (lead.flags || lead.email_status) && (
        <p className="small" style={{ marginTop: -6 }}>
          {(lead.flags || '').split(',').filter(Boolean).map((f) => <span key={f} className="tag" style={{ marginLeft: 0, marginRight: 4 }}>{me.flagLabels?.[f] || f}</span>)}
          {lead.email_status === 'invalid' && <span className="tag warn">Email domain can't receive mail</span>}
          {lead.email_status === 'valid' && <span className="tag">Email domain OK</span>}
        </p>
      )}
      {flash && <div className="flash">{flash}</div>}
      <div className="grid">
        <form className="card" onSubmit={save}>
          {field('label', 'Your label', 'how you want to see it in the list')}
          {field('contact_name', 'Contact person', 'used for {name} in messages')}
          <div className="two">
            {field('phone', 'Phone', 'overrides Google’s number', 'tel')}
            {field('email', 'Email', 'Google doesn’t give emails', 'email')}
          </div>
          <div className="two">
            <label>City <input value={form.city} onChange={set('city')} list="cities" /></label>
            {field('area', 'Area or locality')}
          </div>
          <div className="two">
            {field('business_type', 'Business type')}
            <label>Status
              <select value={form.status} onChange={set('status')}>{me.statuses.map((s) => <option key={s}>{s}</option>)}</select>
            </label>
          </div>
          {field('listings', 'Listings / projects', 'what they sell, e.g. 3BHK in Sector 82', 'textarea')}
          {field('personal_line', 'Personal line', 'used for {personal_line} in messages', 'textarea')}
          {!isNew && (
            <p style={{ marginTop: -6 }}>
              <button type="button" className="btn small" disabled={aiBusy} onClick={aiLine}>
                {aiBusy ? 'Reading their website…' : form.personal_line ? 'Rewrite with AI' : 'Write with AI'}
              </button>
            </p>
          )}
          {field('notes', 'Notes', '', 'textarea')}
          {field('external_url', 'Website / profile URL', 'used for automatic email & phone enrichment', 'url')}
          {field('source', 'Source', 'e.g. Google Places search, referral, event')}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn primary">{isNew ? 'Add lead' : 'Save'}</button>
            {!isNew && (
              <button type="button" className="btn" disabled={enriching} onClick={enrich}>
                {enriching ? 'Enriching…' : 'Find email & phone'}
              </button>
            )}
          </div>
          <datalist id="cities">{me.cities.map((c) => <option key={c} value={c} />)}</datalist>
        </form>

        {!isNew && (
          <div>
            <div className="card">
              <h2>Message</h2>
              <TemplatePicker label="WhatsApp template" templates={templates} channel="whatsapp" value={waId} onChange={setWaId} />
              <TemplatePicker label="Email template" templates={templates} channel="email" value={emId} onChange={setEmId} />
              <p>
                <MessageButtons big lead={lead} google={g} templates={templates} waId={waId} emId={emId} onContacted={load} />
                {(me.permissions || ['*']).some((x) => x === '*' || x === 'inbox') && <>{' '}<a className="btn" href={`#/inbox?lead=${lead.id}`}>View chat</a></>}
              </p>
              <p className="muted small">
                Last contacted: {lead.last_contacted_at ? fmtDate(lead.last_contacted_at, true) : 'never'} · Status: {lead.status}
              </p>
              {lead.place_id && (
                <>
                  <h2>From Google <span className="muted small">(from your searches)</span></h2>
                  {google.state === 'loading' && <p className="muted">Loading…</p>}
                  {google.state === 'error' && <p className="muted">Could not load from Google: {google.error}</p>}
                  {!g && google.asked[lead.place_id] && <p className="muted">Google no longer returns this place.</p>}
                  {!g && !google.asked[lead.place_id] && (google.state === 'done' || google.state === 'error') && (
                    <p><button type="button" className="btn small" onClick={() => google.load([lead.place_id])}>Load from Google (1 request)</button></p>
                  )}
                  {g && (
                    <div className="g-panel">
                      {g.name && <div><strong>Name:</strong> {g.name}</div>}
                      {g.address && <div><strong>Address:</strong> {g.address}</div>}
                      {(g.phoneIntl || g.phone) && <div><strong>Phone:</strong> {g.phoneIntl || g.phone}</div>}
                      {g.rating != null && <div><strong>Rating:</strong> {g.rating} ({g.reviews || 0} reviews)</div>}
                      {safeUrl(g.website) && <div><a href={safeUrl(g.website)} target="_blank" rel="noopener noreferrer nofollow">Website</a></div>}
                      {safeUrl(g.mapsUrl) && <div><a href={safeUrl(g.mapsUrl)} target="_blank" rel="noopener noreferrer">Open in Google Maps</a></div>}
                    </div>
                  )}
                  <Attribution />
                </>
              )}
            </div>

            <div className="card">
              <h2>History</h2>
              <form className="inline" onSubmit={addNote}>
                <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note, e.g. called, asked to message after Diwali" />
                <button className="btn small">Add</button>
              </form>
              <ul className="acts">
                {acts.map((a) => <li key={a.id}><span className="muted small">{fmtDate(a.created_at)}</span> {a.detail || a.kind}</li>)}
              </ul>
            </div>

            <button className="btn danger small" onClick={remove}>Delete lead</button>
          </div>
        )}
      </div>
    </>
  );
}
