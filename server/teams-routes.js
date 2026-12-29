import { execute, query, queryOne } from './db.js';
import { hashPassword } from './auth.js';

export const TEAM_MODULES = [
  { id: 'overview', label: 'Overview Dashboard', desc: 'KPIs, recent leads & charts' },
  { id: 'search', label: 'Discover Leads', desc: 'Search Google, IndiaMART, TradeIndia & more' },
  { id: 'leads', label: 'Leads', desc: 'View, edit, shortlist & message leads' },
  { id: 'inbox', label: 'WhatsApp Inbox', desc: 'Read customer chats & send replies' },
  { id: 'pipeline', label: 'Pipeline', desc: 'Manage Kanban stages & lead movement' },
  { id: 'followups', label: 'Follow-ups', desc: 'Schedule and complete follow-ups' },
  { id: 'templates', label: 'Message Templates', desc: 'Create & manage WhatsApp/Email templates' },
  { id: 'automation', label: 'Auto-Pilot', desc: 'Configure automated lead discovery sweeps' },
  { id: 'outreach', label: 'Automatic Outreach', desc: 'Manage outreach queue & schedules' },
  { id: 'analytics', label: 'Analytics', desc: 'View reports, funnels & reply rates' },
  { id: 'teams', label: 'Teams & Roles', desc: 'Manage team members & permissions' },
  { id: 'settings', label: 'Settings', desc: 'Workspace targeting, channels & API keys' },
];

const VALID_MODULE_IDS = new Set(TEAM_MODULES.map((m) => m.id));
const now = () => new Date().toISOString();
const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);

function canManageTeams(user) {
  if (!user?.is_team_member) return true;
  return Array.isArray(user.permissions) && (user.permissions.includes('*') || user.permissions.includes('teams'));
}

async function ensureDefaultRoles(ownerId) {
  const existing = await queryOne('SELECT COUNT(*) AS c FROM team_roles WHERE owner_id = ?', [ownerId]);
  if (Number(existing?.c || 0) > 0) return;
  const ts = now();
  const defaults = [
    {
      name: 'Admin',
      description: 'Full access to every module including team management and settings.',
      permissions: TEAM_MODULES.map((m) => m.id),
    },
    {
      name: 'Manager',
      description: 'Manage leads, pipeline, templates, automation, outreach, and analytics.',
      permissions: ['overview', 'search', 'leads', 'inbox', 'pipeline', 'followups', 'templates', 'automation', 'outreach', 'analytics'],
    },
    {
      name: 'Sales Executive',
      description: 'Work on assigned leads, pipeline stages, follow-ups, and templates.',
      permissions: ['overview', 'leads', 'inbox', 'pipeline', 'followups', 'templates'],
    },
    {
      name: 'Viewer',
      description: 'Read-only access to overview, leads, pipeline, and analytics.',
      permissions: ['overview', 'leads', 'pipeline', 'analytics'],
    },
  ];
  for (const r of defaults) {
    await execute(
      'INSERT INTO team_roles (owner_id, name, description, permissions, is_system, created_at) VALUES (?,?,?,?,1,?)',
      [ownerId, r.name, r.description, JSON.stringify(r.permissions), ts]
    );
  }
}

export function registerTeamRoutes(api) {
  api.get('/teams', async (req, res) => {
    if (!canManageTeams(req.user)) return res.status(403).json({ error: 'You do not have permission to manage teams.' });
    const ownerId = req.user.id;
    await ensureDefaultRoles(ownerId);

    const rolesRaw = await query('SELECT * FROM team_roles WHERE owner_id = ? ORDER BY is_system DESC, id ASC', [ownerId]);
    const membersRaw = await query(
      `SELECT u.id, u.name, u.email, u.role_id, u.active, u.avatar_url, u.created_at,
              r.name AS role_name
       FROM users u
       LEFT JOIN team_roles r ON r.id = u.role_id AND r.owner_id = u.owner_id
       WHERE u.owner_id = ?
       ORDER BY u.id DESC`,
      [ownerId]
    );

    const roles = rolesRaw.map((r) => {
      let perms = [];
      try { perms = JSON.parse(r.permissions || '[]'); } catch { perms = []; }
      return {
        ...r,
        is_system: Boolean(r.is_system),
        permissions: perms,
        member_count: membersRaw.filter((m) => m.role_id === r.id).length,
      };
    });

    const members = membersRaw.map((m) => ({
      ...m,
      active: Boolean(m.active),
      role_name: m.role_name || 'Unassigned',
    }));

    res.json({ members, roles, modules: TEAM_MODULES });
  });

  api.post('/teams/roles', async (req, res) => {
    if (!canManageTeams(req.user)) return res.status(403).json({ error: 'Forbidden.' });
    const ownerId = req.user.id;
    const name = str(req.body?.name, 100);
    const description = str(req.body?.description, 300);
    const rawPerms = Array.isArray(req.body?.permissions) ? req.body.permissions : [];
    const permissions = [...new Set(rawPerms.filter((p) => VALID_MODULE_IDS.has(p)))];
    if (!name) return res.status(400).json({ error: 'Role name is required.' });
    if (!permissions.length) return res.status(400).json({ error: 'Select at least one permission.' });

    const out = await execute(
      'INSERT INTO team_roles (owner_id, name, description, permissions, is_system, created_at) VALUES (?,?,?,?,0,?)',
      [ownerId, name, description, JSON.stringify(permissions), now()]
    );
    res.json({ ok: true, id: out.insertId });
  });

  api.put('/teams/roles/:id', async (req, res) => {
    if (!canManageTeams(req.user)) return res.status(403).json({ error: 'Forbidden.' });
    const ownerId = req.user.id;
    const id = parseInt(req.params.id, 10);
    const role = await queryOne('SELECT * FROM team_roles WHERE id = ? AND owner_id = ?', [id, ownerId]);
    if (!role) return res.status(404).json({ error: 'Role not found.' });

    const name = str(req.body?.name, 100) || role.name;
    const description = req.body?.description !== undefined ? str(req.body.description, 300) : role.description;
    const rawPerms = Array.isArray(req.body?.permissions) ? req.body.permissions : [];
    const permissions = [...new Set(rawPerms.filter((p) => VALID_MODULE_IDS.has(p)))];
    if (!permissions.length) return res.status(400).json({ error: 'Select at least one permission.' });

    await execute(
      'UPDATE team_roles SET name = ?, description = ?, permissions = ? WHERE id = ? AND owner_id = ?',
      [name, description, JSON.stringify(permissions), id, ownerId]
    );
    res.json({ ok: true });
  });

  api.delete('/teams/roles/:id', async (req, res) => {
    if (!canManageTeams(req.user)) return res.status(403).json({ error: 'Forbidden.' });
    const ownerId = req.user.id;
    const id = parseInt(req.params.id, 10);
    const role = await queryOne('SELECT * FROM team_roles WHERE id = ? AND owner_id = ?', [id, ownerId]);
    if (!role) return res.status(404).json({ error: 'Role not found.' });
    if (role.is_system) return res.status(400).json({ error: 'Built-in roles cannot be deleted. You can edit their permissions instead.' });

    const used = await queryOne('SELECT COUNT(*) AS c FROM users WHERE owner_id = ? AND role_id = ?', [ownerId, id]);
    if (Number(used?.c || 0) > 0) {
      return res.status(400).json({ error: 'Reassign team members using this role before deleting it.' });
    }
    await execute('DELETE FROM team_roles WHERE id = ? AND owner_id = ?', [id, ownerId]);
    res.json({ ok: true });
  });

  api.post('/teams/members', async (req, res) => {
    if (!canManageTeams(req.user)) return res.status(403).json({ error: 'Forbidden.' });
    const ownerId = req.user.id;
    await ensureDefaultRoles(ownerId);

    const name = str(req.body?.name, 120);
    const email = str(req.body?.email, 255).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const roleId = parseInt(req.body?.role_id, 10) || null;
    const active = req.body?.active === false || req.body?.active === 0 ? 0 : 1;

    if (!name) return res.status(400).json({ error: 'Full name is required.' });
    if (!email || !email.includes('@')) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });

    const dup = await queryOne('SELECT id FROM users WHERE email = ?', [email]);
    if (dup) return res.status(409).json({ error: 'An account with this email already exists.' });

    if (roleId) {
      const role = await queryOne('SELECT id FROM team_roles WHERE id = ? AND owner_id = ?', [roleId, ownerId]);
      if (!role) return res.status(400).json({ error: 'Selected role was not found.' });
    }

    const owner = await queryOne('SELECT company_name, industry, business_type, target_city, target_area, theme FROM users WHERE id = ?', [ownerId]);
    const out = await execute(
      `INSERT INTO users (name, email, password_hash, company_name, industry, business_type, target_city, target_area, theme, owner_id, role_id, active, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        name,
        email,
        hashPassword(password),
        owner?.company_name || '',
        owner?.industry || 'real-estate',
        owner?.business_type || 'real estate agent',
        owner?.target_city || 'Gurgaon',
        owner?.target_area || '',
        owner?.theme || 'purple',
        ownerId,
        roleId,
        active,
        now(),
      ]
    );
    res.json({ ok: true, id: out.insertId });
  });

  api.put('/teams/members/:id', async (req, res) => {
    if (!canManageTeams(req.user)) return res.status(403).json({ error: 'Forbidden.' });
    const ownerId = req.user.id;
    const id = parseInt(req.params.id, 10);
    const member = await queryOne('SELECT * FROM users WHERE id = ? AND owner_id = ?', [id, ownerId]);
    if (!member) return res.status(404).json({ error: 'Team member not found.' });

    const name = str(req.body?.name, 120) || member.name;
    const roleId = req.body?.role_id !== undefined ? (parseInt(req.body.role_id, 10) || null) : member.role_id;
    const active = req.body?.active !== undefined ? (req.body.active ? 1 : 0) : member.active;
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (roleId) {
      const role = await queryOne('SELECT id FROM team_roles WHERE id = ? AND owner_id = ?', [roleId, ownerId]);
      if (!role) return res.status(400).json({ error: 'Selected role was not found.' });
    }

    if (password) {
      if (password.length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters.' });
      await execute(
        'UPDATE users SET name = ?, role_id = ?, active = ?, password_hash = ? WHERE id = ? AND owner_id = ?',
        [name, roleId, active, hashPassword(password), id, ownerId]
      );
    } else {
      await execute(
        'UPDATE users SET name = ?, role_id = ?, active = ? WHERE id = ? AND owner_id = ?',
        [name, roleId, active, id, ownerId]
      );
    }

    if (!active) {
      await execute('DELETE FROM sessions WHERE user_id = ?', [id]);
    }
    res.json({ ok: true });
  });

  api.delete('/teams/members/:id', async (req, res) => {
    if (!canManageTeams(req.user)) return res.status(403).json({ error: 'Forbidden.' });
    const ownerId = req.user.id;
    const id = parseInt(req.params.id, 10);
    const member = await queryOne('SELECT id FROM users WHERE id = ? AND owner_id = ?', [id, ownerId]);
    if (!member) return res.status(404).json({ error: 'Team member not found.' });
    await execute('DELETE FROM sessions WHERE user_id = ?', [id]);
    await execute('DELETE FROM users WHERE id = ? AND owner_id = ?', [id, ownerId]);
    res.json({ ok: true });
  });
}
