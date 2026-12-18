import { useEffect, useState } from 'react';
import { api } from '../api.js';

const BLANK = { id: 0, name: '', channel: 'whatsapp', subject: '', body: '', is_followup: 0, active: 1 };
const ALL_VARS = ['{name}', '{city}', '{area}', '{business}', '{company}', '{personal_line}', '{my_name}', '{booking_link}'];

function extractVars(t) {
  const matches = `${t.subject || ''} ${t.body || ''}`.match(/\{[a-z_]+\}/gi) || [];
  return [...new Set(matches)];
}

export default function Templates() {
  const [list, setList] = useState([]);
  const [edit, setEdit] = useState(null);
  const [flash, setFlash] = useState('');
  const [tab, setTab] = useState('all'); // 'all' | 'whatsapp' | 'email'
  const [q, setQ] = useState('');
  const [collapsed, setCollapsed] = useState({});

  const load = () => api.get('/templates').then((j) => setList(j.templates || []));
  useEffect(() => { load(); }, []);

  const save = async (e) => {
    e.preventDefault();
    try {
      if (edit.id) await api.put('/templates/' + edit.id, edit);
      else await api.post('/templates', edit);
      setEdit(null);
      setFlash('Template saved.');
      load();
    } catch (err) {
      alert(err.message);
    }
  };

  const remove = async (t) => {
    if (!confirm(`Delete "${t.name}"?`)) return;
    await api.del('/templates/' + t.id);
    setFlash('Template deleted.');
    load();
  };

  const duplicate = async (t) => {
    await api.post('/templates', {
      name: `${t.name} (Copy)`,
      channel: t.channel,
      subject: t.subject,
      body: t.body,
      is_followup: t.is_followup,
      active: 1,
    });
    setFlash(`Duplicated "${t.name}".`);
    load();
  };

  const toggleActive = async (t) => {
    const next = t.active === 0 ? 1 : 0;
    setList((prev) => prev.map((x) => (x.id === t.id ? { ...x, active: next } : x)));
    await api.put('/templates/' + t.id, { ...t, active: next }).catch(() => load());
  };

  const copyOne = (v) => {
    navigator.clipboard?.writeText(v);
    setFlash(`Copied ${v} to clipboard.`);
  };

  const copyVars = () => {
    navigator.clipboard?.writeText(ALL_VARS.join(', '));
    setFlash('Copied all placeholders to clipboard.');
  };

  const set = (k) => (e) => setEdit((t) => ({ ...t, [k]: e.target.type === 'checkbox' ? (e.target.checked ? 1 : 0) : e.target.value }));

  const waCount = list.filter((t) => t.channel === 'whatsapp').length;
  const emCount = list.filter((t) => t.channel === 'email').length;
  const activeCount = list.filter((t) => t.active !== 0).length;

  const term = q.trim().toLowerCase();
  const visible = list.filter((t) => {
    if (tab !== 'all' && t.channel !== tab) return false;
    if (term && !`${t.name} ${t.subject} ${t.body}`.toLowerCase().includes(term)) return false;
    return true;
  });

  return (
    <>
      <div className="page-head" style={{ alignItems: 'center', marginBottom: 14 }}>
        <div>
          <h1 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2.2">
              <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
              <polyline points="22,6 12,13 2,6" />
            </svg>
            <span>Message Templates</span>
          </h1>
          <p className="page-sub">Create and manage WhatsApp and email templates for your lead outreach and follow-ups.</p>
        </div>

        <div className="mini-kpis">
          <div className="mini-kpi">
            <div className="mini-kpi-ico kpi-ico purple">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" /></svg>
            </div>
            <div><div className="mini-kpi-lbl">Total Templates</div><div className="mini-kpi-val">{list.length}</div></div>
          </div>
          <div className="mini-kpi">
            <div className="mini-kpi-ico kpi-ico green">
              <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12.031 2c-5.516 0-9.969 4.453-9.969 9.969 0 1.766.469 3.484 1.344 5L2 22l5.156-1.344c1.469.797 3.141 1.219 4.875 1.219 5.516 0 9.969-4.453 9.969-9.969S17.547 2 12.031 2zm5.813 14.125c-.25.703-1.438 1.344-2 1.422-.516.078-1.172.109-1.891-.125-.438-.141-1-.328-1.719-.641-3.031-1.313-5-4.375-5.156-4.578-.156-.203-1.234-1.641-1.234-3.125s.781-2.219 1.063-2.516c.281-.297.609-.375.813-.375.203 0 .406 0 .578.016.188.016.438-.078.688.516.25.609.859 2.094.938 2.25.078.156.125.344.016.547-.109.203-.156.344-.313.516-.156.172-.328.391-.469.516-.156.156-.313.328-.141.625.172.297.766 1.266 1.641 2.047 1.125 1 2.078 1.313 2.375 1.469.297.156.469.125.641-.078.172-.203.734-.859.938-1.156.203-.297.391-.25.656-.156.266.094 1.688.797 1.984.938.297.141.484.219.563.344.078.125.078.734-.172 1.438z" /></svg>
            </div>
            <div><div className="mini-kpi-lbl">WhatsApp</div><div className="mini-kpi-val">{waCount}</div></div>
          </div>
          <div className="mini-kpi">
            <div className="mini-kpi-ico kpi-ico blue">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" /><polyline points="22,6 12,13 2,6" /></svg>
            </div>
            <div><div className="mini-kpi-lbl">Email</div><div className="mini-kpi-val">{emCount}</div></div>
          </div>
          <div className="mini-kpi">
            <div className="mini-kpi-ico kpi-ico amber">
              <svg viewBox="0 0 24 24" fill="currentColor"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" /></svg>
            </div>
            <div><div className="mini-kpi-lbl">Active</div><div className="mini-kpi-val">{activeCount}</div></div>
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
        <div className="source-tabs" style={{ marginBottom: 0 }}>
          <button type="button" className={`source-tab ${tab === 'all' ? 'on' : ''}`} onClick={() => setTab('all')}>All Templates ({list.length})</button>
          <button type="button" className={`source-tab ${tab === 'whatsapp' ? 'on' : ''}`} onClick={() => setTab('whatsapp')}>WhatsApp ({waCount})</button>
          <button type="button" className={`source-tab ${tab === 'email' ? 'on' : ''}`} onClick={() => setTab('email')}>Email ({emCount})</button>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search templates…"
            style={{ width: 220, margin: 0, height: 36, padding: '6px 12px', fontSize: 13 }}
          />
          <button type="button" className="btn primary" style={{ height: 36 }} onClick={() => setEdit(BLANK)}>+ New Template</button>
        </div>
      </div>

      <div className="portal-bar violet" style={{ justifyContent: 'space-between', marginBottom: 14, flexWrap: 'wrap', gap: 8 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
          <span>Click a placeholder to copy:</span>
          {ALL_VARS.map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => copyOne(v)}
              title={`Click to copy ${v}`}
              style={{
                border: '1px solid #ddd6fe',
                background: '#fff',
                color: '#5b21b6',
                borderRadius: 6,
                padding: '2px 7px',
                fontSize: 12,
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                cursor: 'pointer',
              }}
            >
              {v}
            </button>
          ))}
        </span>
        <button type="button" className="btn small" style={{ padding: '3px 10px', fontSize: 12 }} onClick={copyVars}>Copy All</button>
      </div>

      {flash && <div className="flash">{flash}</div>}

      {edit && (
        <form className="card" style={{ borderColor: 'var(--accent)' }} onSubmit={save}>
          <h2 style={{ marginTop: 0 }}>{edit.id ? `Edit "${edit.name}"` : 'New Template'}</h2>
          <div className="two">
            <label>Name <input value={edit.name} onChange={set('name')} required placeholder="e.g. First message (English)" /></label>
            <label>Channel
              <select value={edit.channel} onChange={set('channel')}>
                <option value="whatsapp">WhatsApp</option>
                <option value="email">Email</option>
              </select>
            </label>
          </div>
          {edit.channel === 'email' && <label>Email subject <input value={edit.subject} onChange={set('subject')} placeholder="e.g. Quick question regarding {city}" /></label>}
          <label>Message <textarea rows={7} value={edit.body} onChange={set('body')} required /></label>
          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginBottom: 12 }}>
            <label className="check" style={{ margin: 0 }}>
              <input type="checkbox" checked={!!edit.is_followup} onChange={set('is_followup')} /> Default follow-up template
            </label>
            <label className="check" style={{ margin: 0 }}>
              <input type="checkbox" checked={edit.active !== 0} onChange={set('active')} /> Active
            </label>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn primary">Save template</button>
            <button type="button" className="btn" onClick={() => setEdit(null)}>Cancel</button>
          </div>
        </form>
      )}

      {visible.length === 0 ? (
        <div className="card"><p className="muted" style={{ margin: 0 }}>No templates match your filter.</p></div>
      ) : (
        visible.map((t) => {
          const vars = extractVars(t);
          const isOpen = !collapsed[t.id];
          const isWa = t.channel !== 'email';
          return (
            <div className="card" key={t.id} style={{ padding: '16px 18px', marginBottom: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div className={`kpi-ico ${isWa ? 'green' : 'blue'}`} style={{ width: 38, height: 38, borderRadius: 10 }}>
                    {isWa ? (
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12.031 2c-5.516 0-9.969 4.453-9.969 9.969 0 1.766.469 3.484 1.344 5L2 22l5.156-1.344c1.469.797 3.141 1.219 4.875 1.219 5.516 0 9.969-4.453 9.969-9.969S17.547 2 12.031 2zm5.813 14.125c-.25.703-1.438 1.344-2 1.422-.516.078-1.172.109-1.891-.125-.438-.141-1-.328-1.719-.641-3.031-1.313-5-4.375-5.156-4.578-.156-.203-1.234-1.641-1.234-3.125s.781-2.219 1.063-2.516c.281-.297.609-.375.813-.375.203 0 .406 0 .578.016.188.016.438-.078.688.516.25.609.859 2.094.938 2.25.078.156.125.344.016.547-.109.203-.156.344-.313.516-.156.172-.328.391-.469.516-.156.156-.313.328-.141.625.172.297.766 1.266 1.641 2.047 1.125 1 2.078 1.313 2.375 1.469.297.156.469.125.641-.078.172-.203.734-.859.938-1.156.203-.297.391-.25.656-.156.266.094 1.688.797 1.984.938.297.141.484.219.563.344.078.125.078.734-.172 1.438z" /></svg>
                    ) : (
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" /><polyline points="22,6 12,13 2,6" /></svg>
                    )}
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 15 }}>{t.name}</strong>
                      <span className={`badge ${isWa ? 'src-tradeindia' : 'src-google'}`}>{isWa ? 'WhatsApp' : 'Email'}</span>
                      {!!t.is_followup && <span className="tag" style={{ marginLeft: 0 }}>Follow-up</span>}
                    </div>
                    <div className="muted small">
                      {t.is_followup ? 'Follow-up message template' : `Initial outreach message (${isWa ? 'WhatsApp' : 'Email'})`}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                  <div className="switch" onClick={() => toggleActive(t)} role="switch" aria-checked={t.active !== 0}>
                    <span style={{ color: t.active !== 0 ? 'var(--accent)' : 'var(--muted)' }}>
                      {t.active !== 0 ? 'Active' : 'Paused'}
                    </span>
                    <span className={`switch-track ${t.active !== 0 ? 'on' : ''}`} style={t.active !== 0 ? { background: 'var(--accent)' } : undefined}>
                      <span className="switch-knob" />
                    </span>
                  </div>
                  <span className="small muted">Used {Number(t.used_count || 0)} times</span>
                  <div style={{ display: 'inline-flex', gap: 6 }}>
                    <button type="button" className="act-ico" title="Edit" onClick={() => { setEdit({ ...t }); window.scrollTo(0, 0); }}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 20h9" /><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" /></svg>
                    </button>
                    <button type="button" className="act-ico" title="Duplicate" onClick={() => duplicate(t)}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>
                    </button>
                    <button type="button" className="act-ico" title={isOpen ? 'Collapse preview' : 'Show preview'} onClick={() => setCollapsed((c) => ({ ...c, [t.id]: !c[t.id] }))}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></svg>
                    </button>
                    <button type="button" className="act-ico" title="Delete" style={{ color: 'var(--danger)' }} onClick={() => remove(t)}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m5 0V4a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v2" /></svg>
                    </button>
                  </div>
                </div>
              </div>

              {isOpen && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 220px', gap: 12, marginTop: 12 }}>
                  <div className="tpl-body" style={{ margin: 0 }}>
                    {t.subject && <div className="small" style={{ marginBottom: 6 }}><strong>Subject:</strong> {t.subject}</div>}
                    <div>{t.body}</div>
                  </div>
                  <div style={{ background: 'var(--surface-muted)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 12px' }}>
                    <div className="small" style={{ fontWeight: 600, marginBottom: 8 }}>Variables used</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {vars.length ? vars.map((v) => (
                        <span key={v} className="active-chip" style={{ fontSize: 11.5 }}>{v}</span>
                      )) : <span className="muted small">None</span>}
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })
      )}
    </>
  );
}
