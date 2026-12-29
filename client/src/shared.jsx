import { useContext, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { AppCtx } from './ctx.js';
import { fillTemplate, hostOf, waLink, mailLink } from './messaging.js';

/**
 * Google details for saved leads. Opening a page only reads what earlier searches saved, which is free.
 * load(ids) asks Google for the ones we don't have: a paid request each, so only call it from a button.
 */
export function useGoogleDetails(placeIds) {
  const [details, setDetails] = useState({});
  const [state, setState] = useState('idle'); // idle | loading | done | error
  const [asked, setAsked] = useState({}); // ids Google was asked about
  const [error, setError] = useState('');
  const key = placeIds.filter(Boolean).join(',');
  const current = useRef(key);
  current.current = key;

  const run = (ids, live) => {
    if (!ids.length) return;
    setState('loading');
    api.get(`/details?${live ? 'live=1&' : ''}ids=${encodeURIComponent(ids.join(','))}`)
      .then((j) => {
        if (current.current !== key) return; // the list changed meanwhile
        setDetails((d) => ({ ...d, ...j.places }));
        if (live) setAsked((a) => ({ ...a, ...Object.fromEntries(ids.map((id) => [id, true])) }));
        setState('done');
      })
      .catch((e) => { if (current.current === key) { setError(e.message); setState('error'); } });
  };

  useEffect(() => {
    setDetails({});
    setAsked({});
    setState('idle');
    run(key ? key.split(',') : [], false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { details, state, error, asked, load: (ids) => run(ids, true) };
}

export function useTemplates() {
  const [templates, setTemplates] = useState([]);
  useEffect(() => {
    api.get('/templates').then((j) => setTemplates(j.templates)).catch(() => {});
  }, []);
  return templates;
}

export function TemplatePicker({ label, templates, channel, value, onChange }) {
  const list = templates.filter((t) => t.channel === channel);
  return (
    <label>{label}
      <select value={value || ''} onChange={(e) => onChange(Number(e.target.value))}>
        {list.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
    </label>
  );
}

/** Pick the follow-up template when wanted, otherwise the first non-follow-up one. */
export function defaultTemplate(templates, channel, followup) {
  const list = templates.filter((t) => t.channel === channel);
  return (list.find((t) => !!t.is_followup === followup) || list[0])?.id || 0;
}

/** WhatsApp and email buttons: each opens one message for you to check and send yourself. */
export function MessageButtons({ lead, google, templates, waId, emId, onContacted, big }) {
  const me = useContext(AppCtx);
  const cls = big ? 'btn' : 'btn small';

  const logContact = async (channel, templateId) => {
    try {
      const r = await api.post(`/leads/${lead.id}/contact`, { channel, template_id: templateId });
      onContacted?.(r);
    } catch (e) {
      alert('The message opened, but logging it failed: ' + e.message);
    }
  };

  const sendWa = () => {
    const t = templates.find((x) => x.id === waId);
    if (!t) return alert('Add a WhatsApp template first.');
    const phone = lead.phone || google?.phoneIntl || google?.phone;
    const link = waLink(phone, fillTemplate(t.body, lead, google, me.settings.myName, me.settings));
    if (!link) {
      return alert(lead.place_id && !google
        ? 'Load the Google details first, or type a phone number on the lead page.'
        : 'No phone number for this lead. Add one on the lead page.');
    }
    window.open(link, '_blank', 'noopener');
    logContact('whatsapp', t.id);
  };

  const sendEmail = () => {
    const t = templates.find((x) => x.id === emId);
    if (!t) return alert('Add an email template first.');
    if (!lead.email) return alert('Add an email address on the lead page first.');
    window.location.href = mailLink(lead.email, fillTemplate(t.subject, lead, google, me.settings.myName, me.settings),
      fillTemplate(t.body, lead, google, me.settings.myName, me.settings));
    logContact('email', t.id);
  };

  return (
    <>
      <button type="button" className={cls + ' wa'} onClick={sendWa}>{big ? 'Open WhatsApp' : 'WhatsApp'}</button>{' '}
      <button type="button" className={cls} onClick={sendEmail} disabled={!lead.email}
        title={lead.email ? '' : 'Add an email on the lead page first'}>{big ? 'Open email' : 'Email'}</button>
    </>
  );
}

/** Link to the business's website, or a tag saying why there is none. */
export function WebsiteInfo({ url, missing = 'No website' }) {
  if (!url) return <span className="tag" style={{ marginLeft: 0 }}>{missing}</span>;
  return (
    <a className="site-link" href={url} target="_blank" rel="noopener noreferrer nofollow" title={url}>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20" /></svg>
      <span>{hostOf(url) || 'Website'}</span> ↗
    </a>
  );
}

export const Attribution = () => <p className="attribution">Google Maps</p>;

const SOURCE_LABELS = {
  google: 'Google',
  indiamart: 'IndiaMART',
  tradeindia: 'TradeIndia',
  linkedin: 'LinkedIn',
  justdial: 'Justdial',
  sulekha: 'Sulekha',
  apollo: 'Apollo',
  manual: 'Manual',
};

export function SourceBadge({ type }) {
  const key = SOURCE_LABELS[type] ? type : 'manual';
  return <span className={`badge src-${key}`}>{SOURCE_LABELS[key]}</span>;
}

function normalizeOpt(o) {
  return typeof o === 'string' ? { value: o, label: o } : o;
}

/**
 * Searchable select dropdown that always displays the selected (or best fallback) option.
 * Accepts either `options` (array of strings or {value, label}) or `groups` ([{label, options}]).
 */
export function SearchSelect({ value, onChange, options = [], groups = null, allowCustom = false, placeholder = 'Select…' }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const wrapRef = useRef(null);
  const inputRef = useRef(null);

  const normalizedGroups = groups
    ? groups.map((g) => ({ label: g.label, options: g.options.map(normalizeOpt) }))
    : [{ label: '', options: options.map(normalizeOpt) }];
  const flat = normalizedGroups.flatMap((g) => g.options);

  const selectedOpt = flat.find((o) => o.value === value) || (value ? { value, label: value } : flat[0] || null);
  const activeValue = selectedOpt?.value ?? '';

  useEffect(() => {
    if (!open) return;
    const onDoc = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    setTimeout(() => inputRef.current?.focus(), 0);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const term = q.trim().toLowerCase();
  const filteredGroups = normalizedGroups
    .map((g) => ({
      label: g.label,
      options: term ? g.options.filter((o) => o.label.toLowerCase().includes(term)) : g.options,
    }))
    .filter((g) => g.options.length > 0);

  const exactMatch = flat.some((o) => o.label.toLowerCase() === term || o.value.toLowerCase() === term);

  const pick = (val) => {
    onChange(val);
    setOpen(false);
    setQ('');
  };

  return (
    <div className="sselect" ref={wrapRef}>
      <button
        type="button"
        className="sselect-btn"
        aria-expanded={open}
        onClick={() => { setOpen((v) => !v); setQ(''); }}
      >
        <span className="sselect-val">{selectedOpt?.label || placeholder}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div className="sselect-menu">
          <div className="sselect-search">
            <input
              ref={inputRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search…"
            />
          </div>
          <div className="sselect-list">
            {filteredGroups.map((g, gi) => (
              <div key={g.label || gi}>
                {g.label && <div className="sselect-group">{g.label}</div>}
                {g.options.map((o) => {
                  const isSel = o.value === activeValue;
                  return (
                    <button
                      type="button"
                      key={o.value}
                      className={`sselect-opt ${isSel ? 'on' : ''}`}
                      onClick={() => pick(o.value)}
                    >
                      <span>{o.label}</span>
                      {isSel && <span>✓</span>}
                    </button>
                  );
                })}
              </div>
            ))}
            {allowCustom && term && !exactMatch && (
              <button type="button" className="sselect-opt" onClick={() => pick(q.trim())}>
                <span>Use &ldquo;{q.trim()}&rdquo;</span>
              </button>
            )}
            {filteredGroups.length === 0 && (!allowCustom || !term) && (
              <div className="sselect-empty">No matching options</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
