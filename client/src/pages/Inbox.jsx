import { useCallback, useEffect, useRef, useState } from 'react';
import { api, qs } from '../api.js';
import { go } from '../router.js';

const REFRESH_MS = 5000;
const FILTERS = [['all', 'All'], ['unread', 'Unread'], ['replied', 'Replied']];

const nameOf = (l) => l.contact_name || l.label || l.phone || `Lead #${l.lead_id || l.id}`;
const timeOf = (iso) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const dayOf = (iso) => {
  const d = new Date(iso);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86400000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
};

const announceUnread = (n) => window.dispatchEvent(new CustomEvent('lf-unread', { detail: n }));

/** Run now, then every few seconds while the tab is visible. */
function usePolling(fn) {
  useEffect(() => {
    fn();
    const tick = () => { if (!document.hidden) fn(); };
    const t = setInterval(tick, REFRESH_MS);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); };
  }, [fn]);
}

function originLabel(m) {
  if (m.direction === 'in') return '';
  if (m.source === 'reply') return '';
  if (m.source === 'phone') return 'From your phone';
  const kind = m.source === 'followup' ? 'Follow-up' : 'Outreach';
  return m.mode === 'cloud' ? `${kind} · Meta template` : kind;
}

/** WhatsApp-style ticks: one = sent, two = delivered, two blue = read. */
function Ticks({ m }) {
  if (m.direction === 'in') return null;
  const failed = m.delivery === 'failed';
  const label = { failed: 'Not delivered', read: 'Read', delivered: 'Delivered' }[m.delivery] || 'Sent';
  const two = m.delivery === 'read' || m.delivery === 'delivered';
  return (
    <span className={`ibx-ticks ${m.delivery || 'sent'}`} role="img" aria-label={label} title={label}>
      <svg width="18" height="12" viewBox="0 0 18 12" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {failed ? <path d="M9 1.5v5.5M9 10.2v.1" /> : <path d={two ? 'M1 6.5l3.5 3.5L12 2M8.3 9.3l.7.7L16.5 2' : 'M3.5 6.5L7 10l7.5-8'} />}
      </svg>
    </span>
  );
}

function Thread({ leadId, onChanged }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [sendError, setSendError] = useState('');
  const scroller = useRef(null);
  const atBottom = useRef(true);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(async () => {
    try {
      const d = await api.get(`/inbox/${leadId}`);
      if (!alive.current) return;
      setData(d);
      setError('');
      if (d.messages.some((m) => m.direction === 'in')) {
        const r = await api.post(`/inbox/${leadId}/read`);
        announceUnread(r.unread);
      }
    } catch (e) {
      if (alive.current) setError(e.message);
    }
  }, [leadId]);
  usePolling(load);

  const count = data?.messages.length || 0;
  useEffect(() => {
    const el = scroller.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [count]);

  const send = async (e) => {
    e?.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setSendError('');
    try {
      await api.post(`/inbox/${leadId}/reply`, { text });
      if (!alive.current) return;
      setText('');
      atBottom.current = true;
      await load();
      onChanged();
    } catch (err) {
      if (alive.current) setSendError(err.message);
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  if (!data) return <div className="ibx-blank">{error || 'Loading…'}</div>;
  const { lead, messages, reply } = data;

  return (
    <>
      <div className="ibx-head">
        <button type="button" className="btn small ibx-back" onClick={() => go('/inbox')}>&larr; Chats</button>
        <div className="ibx-grow">
          <strong className="ibx-clip">{nameOf(lead)}</strong>
          <span className="muted small ibx-clip">{[lead.phone, lead.city, lead.status].filter(Boolean).join(' · ')}</span>
        </div>
        <a className="btn small" href={`#/lead/${lead.id}`}>View lead</a>
      </div>

      <div
        className="ibx-msgs"
        ref={scroller}
        tabIndex={0}
        aria-label="Messages"
        onScroll={(e) => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }}
      >
        {!messages.length && <div className="ibx-blank">No WhatsApp messages with this lead yet.</div>}
        {messages.map((m, i) => {
          const day = dayOf(m.sent_at);
          const origin = originLabel(m);
          return (
            <div key={`${m.origin}-${m.id}`} className="ibx-item">
              {(i === 0 || dayOf(messages[i - 1].sent_at) !== day) && <div className="ibx-day">{day}</div>}
              <div className={`ibx-bubble ${m.direction === 'out' ? 'out' : 'in'}`}>
                <div className="ibx-body">{m.body}</div>
                <div className="ibx-meta">
                  {origin && <span>{origin}</span>}
                  <span>{timeOf(m.sent_at)}</span>
                  {m.delivery === 'failed' && <span className="ibx-failed">Not delivered</span>}
                  <Ticks m={m} />
                </div>
                {m.delivery === 'failed' && m.error && <div className="ibx-failed small">{m.error}</div>}
              </div>
            </div>
          );
        })}
      </div>

      {error && <div className="ibx-note err">Could not refresh: {error}</div>}
      {sendError && <div className="ibx-note err" role="alert">{sendError}</div>}
      {reply.allowed ? (
        <form className="ibx-compose" onSubmit={send}>
          <textarea
            rows={2}
            value={text}
            maxLength={4096}
            aria-label="Reply"
            placeholder={`Reply from ${reply.via?.label || 'WhatsApp'}`}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
            }}
          />
          <button className="btn wa" disabled={busy || !text.trim()}>{busy ? 'Sending…' : 'Send'}</button>
          {reply.until && <span className="muted small ibx-until">You can reply until {dayOf(reply.until) === 'Today' ? 'today' : 'tomorrow'}, {timeOf(reply.until)} (WhatsApp’s 24-hour limit).</span>}
        </form>
      ) : <div className="ibx-note">{reply.reason}</div>}
    </>
  );
}

export default function Inbox({ query }) {
  const leadId = Number(query?.lead) || 0;
  const [filter, setFilter] = useState('all');
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(50);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const latest = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setSearch(typed.trim()), 300);
    return () => clearTimeout(t);
  }, [typed]);

  const load = useCallback(async () => {
    const n = ++latest.current;
    try {
      const d = await api.get('/inbox' + qs({ filter, q: search, limit }));
      if (n !== latest.current) return; // an older request finished late
      setData(d);
      setError('');
      announceUnread(d.unread);
    } catch (e) {
      if (n === latest.current) setError(e.message);
    }
  }, [filter, search, limit]);
  usePolling(load);

  const items = data?.items || [];
  const filtered = filter !== 'all' || search;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Inbox</h1>
          <p className="page-sub">WhatsApp messages you sent to leads, and their replies.</p>
        </div>
      </div>
      <div className={`ibx ${leadId ? 'open' : ''}`}>
        <div className="ibx-list">
          <div className="ibx-tools">
            <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search name, phone or city" aria-label="Search chats" />
            <div className="chip-row">
              {FILTERS.map(([id, label]) => (
                <button key={id} type="button" className={`chip ${filter === id ? 'on' : ''}`} aria-pressed={filter === id} onClick={() => { setFilter(id); setLimit(50); }}>
                  {label}{id === 'unread' && data?.unread > 0 ? ` (${data.unread})` : ''}
                </button>
              ))}
            </div>
          </div>
          <div className="ibx-rows">
            {error && <div className="ibx-note err">Could not load chats: {error}</div>}
            {!data && !error && <div className="ibx-blank">Loading…</div>}
            {data && !items.length && (
              <div className="ibx-blank">
                {filtered ? 'No chats match.' : <>No WhatsApp messages yet. Send one from <a href="#/leads">Leads</a> and it will show here.</>}
              </div>
            )}
            {items.map((c) => {
              const unread = c.lead_id === leadId ? 0 : c.unread;
              return (
                <a
                  key={c.lead_id}
                  href={`#/inbox?lead=${c.lead_id}`}
                  className={`ibx-row ${c.lead_id === leadId ? 'on' : ''} ${unread ? 'unread' : ''}`}
                  aria-current={c.lead_id === leadId ? 'true' : undefined}
                >
                  <span className="ibx-line">
                    <strong className="ibx-clip">{nameOf(c)}</strong>
                    <span className="muted small">{dayOf(c.sent_at) === 'Today' ? timeOf(c.sent_at) : dayOf(c.sent_at)}</span>
                  </span>
                  <span className="ibx-line">
                    <span className="ibx-preview">
                      <Ticks m={c} />
                      <span className="ibx-clip">{c.preview}</span>
                    </span>
                    {unread > 0 && <span className="ibx-count" aria-label={`${unread} unread`}>{unread}</span>}
                  </span>
                </a>
              );
            })}
            {data?.more && limit < 500 && <button type="button" className="btn small ibx-more" onClick={() => setLimit((n) => Math.min(500, n + 50))}>Show more chats</button>}
          </div>
        </div>
        <div className="ibx-thread">
          {leadId ? <Thread key={leadId} leadId={leadId} onChanged={load} /> : <div className="ibx-blank">Choose a chat to read it.</div>}
        </div>
      </div>
    </>
  );
}
