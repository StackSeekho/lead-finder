import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { fmtDate } from '../messaging.js';

const BLANK_MEMBER = { id: null, name: '', email: '', password: '', role_id: '', active: true };
const BLANK_ROLE = { id: null, name: '', description: '', permissions: ['overview', 'leads'] };

export default function Teams() {
  const [tab, setTab] = useState('members');
  const [members, setMembers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [modules, setModules] = useState([]);
  const [q, setQ] = useState('');
  const [editMember, setEditMember] = useState(null);
  const [editRole, setEditRole] = useState(null);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState('');
  const [error, setError] = useState('');

  const load = () => {
    api.get('/teams')
      .then((d) => {
        setMembers(d.members || []);
        setRoles(d.roles || []);
        setModules(d.modules || []);
      })
      .catch((e) => setError(e.message));
  };

  useEffect(load, []);

  const showMsg = (ok, err) => {
    setFlash(ok || '');
    setError(err || '');
  };

  const saveMember = async (e) => {
    e.preventDefault();
    setBusy(true);
    showMsg();
    try {
      if (editMember.id) {
        const payload = { name: editMember.name, role_id: editMember.role_id || null, active: editMember.active };
        if (editMember.password.trim()) payload.password = editMember.password.trim();
        await api.put(`/teams/members/${editMember.id}`, payload);
        showMsg('Team member updated.');
      } else {
        await api.post('/teams/members', { ...editMember, role_id: editMember.role_id || null });
        showMsg('Team member created. They can now log in with their email and password.');
      }
      setEditMember(null);
      load();
    } catch (err) {
      showMsg('', err.message);
    } finally {
      setBusy(false);
    }
  };

  const delMember = async (m) => {
    if (!window.confirm(`Remove "${m.name}" (${m.email}) from your team?`)) return;
    showMsg();
    try {
      await api.del(`/teams/members/${m.id}`);
      showMsg('Team member removed.');
      load();
    } catch (err) {
      showMsg('', err.message);
    }
  };

  const saveRole = async (e) => {
    e.preventDefault();
    setBusy(true);
    showMsg();
    try {
      if (editRole.id) {
        await api.put(`/teams/roles/${editRole.id}`, editRole);
        showMsg('Role permissions updated.');
      } else {
        await api.post('/teams/roles', editRole);
        showMsg('Custom role created.');
      }
      setEditRole(null);
      load();
    } catch (err) {
      showMsg('', err.message);
    } finally {
      setBusy(false);
    }
  };

  const delRole = async (r) => {
    if (!window.confirm(`Delete role "${r.name}"?`)) return;
    showMsg();
    try {
      await api.del(`/teams/roles/${r.id}`);
      showMsg('Role deleted.');
      load();
    } catch (err) {
      showMsg('', err.message);
    }
  };

  const togglePerm = (id) => {
    setEditRole((r) => {
      const has = r.permissions.includes(id);
      return { ...r, permissions: has ? r.permissions.filter((p) => p !== id) : [...r.permissions, id] };
    });
  };

  const moduleLabel = (id) => modules.find((m) => m.id === id)?.label || id;
  const activeCount = members.filter((m) => m.active).length;
  const filteredMembers = members.filter((m) => {
    if (!q.trim()) return true;
    const s = q.toLowerCase();
    return m.name.toLowerCase().includes(s) || m.email.toLowerCase().includes(s) || m.role_name.toLowerCase().includes(s);
  });

  return (
    <>
      <div className="ap-header">
        <div className="ap-title-wrap">
          <span className="ap-bolt-ico" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
          </span>
          <div>
            <h1>Teams &amp; Permissions</h1>
            <p className="page-sub">Create team members, assign roles, and control which modules each member can access after login.</p>
          </div>
        </div>
        <div className="ap-header-actions">
          {tab === 'members' ? (
            <button
              type="button"
              className="btn primary"
              onClick={() => setEditMember({ ...BLANK_MEMBER, role_id: roles[0]?.id || '' })}
            >
              + Add Team Member
            </button>
          ) : (
            <button
              type="button"
              className="btn primary"
              onClick={() => setEditRole({ ...BLANK_ROLE })}
            >
              + Create Role
            </button>
          )}
        </div>
      </div>

      <div className="mini-kpis" style={{ marginBottom: 16 }}>
        <div className="mini-kpi">
          <span className="mini-kpi-ico" style={{ background: '#ede9fe', color: '#7c3aed' }} aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /></svg>
          </span>
          <div><div className="mini-kpi-lbl">Team Members</div><div className="mini-kpi-val">{members.length}</div></div>
        </div>
        <div className="mini-kpi">
          <span className="mini-kpi-ico" style={{ background: '#dcfce7', color: '#15803d' }} aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="20 6 9 17 4 12" /></svg>
          </span>
          <div><div className="mini-kpi-lbl">Active Members</div><div className="mini-kpi-val">{activeCount}</div></div>
        </div>
        <div className="mini-kpi">
          <span className="mini-kpi-ico" style={{ background: '#dbeafe', color: '#2563eb' }} aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>
          </span>
          <div><div className="mini-kpi-lbl">Roles</div><div className="mini-kpi-val">{roles.length}</div></div>
        </div>
        <div className="mini-kpi">
          <span className="mini-kpi-ico" style={{ background: '#fef3c7', color: '#b45309' }} aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="14" y="14" width="7" height="7" /><rect x="3" y="14" width="7" height="7" /></svg>
          </span>
          <div><div className="mini-kpi-lbl">Permission Modules</div><div className="mini-kpi-val">{modules.length}</div></div>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
        <div className="st-top-tabs" style={{ marginBottom: 0 }}>
          <button type="button" className={`st-top-tab ${tab === 'members' ? 'on' : ''}`} onClick={() => { setTab('members'); setEditRole(null); }}>
            Team Members ({members.length})
          </button>
          <button type="button" className={`st-top-tab ${tab === 'roles' ? 'on' : ''}`} onClick={() => { setTab('roles'); setEditMember(null); }}>
            Roles &amp; Permissions ({roles.length})
          </button>
        </div>
        {tab === 'members' && (
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search member name, email, role…"
            style={{ width: 250, margin: 0, height: 38 }}
          />
        )}
      </div>

      {flash && <div className="flash">{flash}</div>}
      {error && <div className="flash err">{error}</div>}

      {tab === 'members' && (
        <>
          {editMember && (
            <form className="card" style={{ borderColor: 'var(--accent)', marginBottom: 16 }} onSubmit={saveMember}>
              <h2 style={{ marginTop: 0 }}>{editMember.id ? `Edit "${editMember.name}"` : 'Add New Team Member'}</h2>
              <div className="two">
                <label>Full Name <span style={{ color: '#ef4444' }}>*</span>
                  <input value={editMember.name} onChange={(e) => setEditMember((m) => ({ ...m, name: e.target.value }))} placeholder="e.g. Rahul Sharma" required />
                </label>
                <label>Email Address <span style={{ color: '#ef4444' }}>*</span>
                  <input
                    type="email"
                    value={editMember.email}
                    onChange={(e) => setEditMember((m) => ({ ...m, email: e.target.value }))}
                    placeholder="rahul@company.com"
                    disabled={Boolean(editMember.id)}
                    required
                  />
                </label>
              </div>
              <div className="two">
                <label>{editMember.id ? 'Reset Password (optional)' : 'Password *'}
                  <input
                    type="password"
                    value={editMember.password}
                    onChange={(e) => setEditMember((m) => ({ ...m, password: e.target.value }))}
                    placeholder={editMember.id ? 'Leave blank to keep current' : 'At least 8 characters'}
                    minLength={editMember.id ? undefined : 8}
                    required={!editMember.id}
                  />
                </label>
                <label>Assign Role <span style={{ color: '#ef4444' }}>*</span>
                  <select value={editMember.role_id || ''} onChange={(e) => setEditMember((m) => ({ ...m, role_id: e.target.value }))} required>
                    <option value="">Select role…</option>
                    {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                </label>
              </div>
              <label className="check" style={{ marginBottom: 14 }}>
                <input type="checkbox" checked={Boolean(editMember.active)} onChange={(e) => setEditMember((m) => ({ ...m, active: e.target.checked }))} />
                Active (allow this team member to log in)
              </label>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : editMember.id ? 'Save Changes' : 'Create Member'}</button>
                <button type="button" className="btn" onClick={() => setEditMember(null)}>Cancel</button>
              </div>
            </form>
          )}

          <div className="card">
            {filteredMembers.length === 0 ? (
              <div className="or-empty-box">
                <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--ink)' }}>No team members yet</div>
                <div className="muted small" style={{ marginTop: 4 }}>
                  Click <strong>+ Add Team Member</strong> to create a login for your staff and assign their role.
                </div>
              </div>
            ) : (
              <div className="tablewrap" style={{ border: 'none', boxShadow: 'none' }}>
                <table className="ap-runs-table">
                  <thead>
                    <tr>
                      <th>Member</th>
                      <th>Role</th>
                      <th>Status</th>
                      <th>Joined</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMembers.map((m) => {
                      const ini = (m.name || 'TM').split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('');
                      return (
                        <tr key={m.id}>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                              <div className="avatar" style={{ width: 34, height: 34, fontSize: 12 }}>
                                {m.avatar_url ? <img src={m.avatar_url} alt={m.name} /> : ini}
                              </div>
                              <div>
                                <div style={{ fontWeight: 700 }}>{m.name}</div>
                                <div className="muted small">{m.email}</div>
                              </div>
                            </div>
                          </td>
                          <td><span className="tag" style={{ marginLeft: 0 }}>{m.role_name}</span></td>
                          <td>
                            <span className={`ap-run-status ${m.active ? 'ok' : 'error'}`}>
                              {m.active ? 'Active' : 'Inactive'}
                            </span>
                          </td>
                          <td className="small muted">{fmtDate(m.created_at)}</td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                            <button
                              type="button"
                              className="btn small"
                              onClick={() => setEditMember({ id: m.id, name: m.name, email: m.email, password: '', role_id: m.role_id || '', active: m.active })}
                            >
                              Edit
                            </button>{' '}
                            <button type="button" className="btn small danger" onClick={() => delMember(m)}>Remove</button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {tab === 'roles' && (
        <>
          {editRole && (
            <form className="card" style={{ borderColor: 'var(--accent)', marginBottom: 16 }} onSubmit={saveRole}>
              <h2 style={{ marginTop: 0 }}>{editRole.id ? `Edit Role "${editRole.name}"` : 'Create Custom Role'}</h2>
              <div className="two">
                <label>Role Name <span style={{ color: '#ef4444' }}>*</span>
                  <input value={editRole.name} onChange={(e) => setEditRole((r) => ({ ...r, name: e.target.value }))} placeholder="e.g. Telecaller" required />
                </label>
                <label>Description
                  <input value={editRole.description} onChange={(e) => setEditRole((r) => ({ ...r, description: e.target.value }))} placeholder="Short summary of what this role can do" />
                </label>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                <strong style={{ fontSize: 13 }}>Module Access Permissions</strong>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="ap-link-btn" onClick={() => setEditRole((r) => ({ ...r, permissions: modules.map((m) => m.id) }))}>Select All</button>
                  <button type="button" className="ap-link-btn" onClick={() => setEditRole((r) => ({ ...r, permissions: ['overview'] }))}>Minimal</button>
                </div>
              </div>

              <div className="tm-perm-grid">
                {modules.map((mod) => {
                  const checked = editRole.permissions.includes(mod.id);
                  return (
                    <label key={mod.id} className={`tm-perm-item ${checked ? 'on' : ''}`}>
                      <input type="checkbox" checked={checked} onChange={() => togglePerm(mod.id)} />
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)' }}>{mod.label}</div>
                        <div className="muted" style={{ fontSize: 11 }}>{mod.desc}</div>
                      </div>
                    </label>
                  );
                })}
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : editRole.id ? 'Save Role' : 'Create Role'}</button>
                <button type="button" className="btn" onClick={() => setEditRole(null)}>Cancel</button>
              </div>
            </form>
          )}

          <div className="tm-roles-grid">
            {roles.map((r) => (
              <div key={r.id} className="tm-role-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <strong style={{ fontSize: 15 }}>{r.name}</strong>
                      <span className={`ap-run-status ${r.is_system ? '' : 'ok'}`} style={r.is_system ? { background: 'var(--surface-muted)', color: 'var(--muted)' } : undefined}>
                        {r.is_system ? 'Built-in' : 'Custom'}
                      </span>
                    </div>
                    <div className="muted small" style={{ marginTop: 3 }}>{r.description || 'Custom workspace role.'}</div>
                  </div>
                  <span className="tag" style={{ marginLeft: 0 }}>{r.member_count} member{r.member_count === 1 ? '' : 's'}</span>
                </div>

                <div className="tm-perm-chips">
                  {r.permissions.map((pid) => (
                    <span key={pid} className="tm-perm-chip">{moduleLabel(pid)}</span>
                  ))}
                </div>

                <div style={{ display: 'flex', gap: 8, marginTop: 'auto', paddingTop: 6 }}>
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => setEditRole({ id: r.id, name: r.name, description: r.description, permissions: [...r.permissions] })}
                  >
                    Edit Permissions
                  </button>
                  {!r.is_system && (
                    <button type="button" className="btn small danger" onClick={() => delRole(r)}>Delete</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
