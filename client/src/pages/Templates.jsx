import { useEffect, useState } from 'react';
import { api } from '../api.js';

const BLANK = { id: 0, name: '', channel: 'whatsapp', subject: '', body: '', is_followup: 0 };

export default function Templates() {
  const [list, setList] = useState([]);
  const [edit, setEdit] = useState(null);
  const [flash, setFlash] = useState('');

  const load = () => api.get('/templates').then((j) => setList(j.templates));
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
    if (!confirm('Delete this template?')) return;
    await api.del('/templates/' + t.id);
    setFlash('Template deleted.');
    load();
  };

  const set = (k) => (e) => setEdit((t) => ({ ...t, [k]: e.target.type === 'checkbox' ? (e.target.checked ? 1 : 0) : e.target.value }));

  return (
    <>
      <h1>Message templates</h1>
      <p className="muted">
        Placeholders: <code>{'{name}'}</code> (contact person, your label, or the Google name), <code>{'{city}'}</code>, <code>{'{area}'}</code>,{' '}
        <code>{'{personal_line}'}</code>, <code>{'{my_name}'}</code>. Keep an unsubscribe line in every email template.
      </p>
      {flash && <div className="flash">{flash}</div>}

      {edit ? (
        <form className="card" onSubmit={save}>
          <div className="two">
            <label>Name <input value={edit.name} onChange={set('name')} required /></label>
            <label>Channel
              <select value={edit.channel} onChange={set('channel')}>
                <option value="whatsapp">WhatsApp</option>
                <option value="email">Email</option>
              </select>
            </label>
          </div>
          {edit.channel === 'email' && <label>Email subject <input value={edit.subject} onChange={set('subject')} /></label>}
          <label>Message <textarea rows={9} value={edit.body} onChange={set('body')} required /></label>
          <label className="check"><input type="checkbox" checked={!!edit.is_followup} onChange={set('is_followup')} /> Pick this by default on the Follow-ups page</label>
          <button className="btn primary">Save template</button>{' '}
          <button type="button" className="btn" onClick={() => setEdit(null)}>Cancel</button>
        </form>
      ) : (
        <p><button className="btn primary" onClick={() => setEdit(BLANK)}>New template</button></p>
      )}

      {list.map((t) => (
        <div className="card tpl" key={t.id}>
          <div className="tpl-head">
            <strong>{t.name}</strong>
            <span className="tag">{t.channel === 'email' ? 'Email' : 'WhatsApp'}</span>
            {!!t.is_followup && <span className="tag">Follow-up</span>}
            <button className="btn small" onClick={() => { setEdit({ ...t }); window.scrollTo(0, 0); }}>Edit</button>
            <button className="btn small danger" onClick={() => remove(t)}>Delete</button>
          </div>
          {t.subject && <div className="small"><strong>Subject:</strong> {t.subject}</div>}
          <pre className="tpl-body">{t.body}</pre>
        </div>
      ))}
    </>
  );
}
