import crypto from 'node:crypto';
import { config } from './config.js';
import { decryptSecret, maskSecret } from './crypto.js';
import { queryOne, execute } from './db.js';
export { hashPassword, verifyPassword } from './auth-hash.js';

const COOKIE = 'lf_sid';
const MAX_AGE = 1000 * 60 * 60 * 24 * 14; // 14 days

function readCookie(req) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return decodeURIComponent(v.join('='));
  }
  return '';
}

export async function getSessionUser(req) {
  const token = readCookie(req);
  if (!token) return null;
  const row = await queryOne(
    `SELECT u.id, u.name, u.email, u.company_name, u.industry, u.business_type,
            u.target_city, u.target_area, u.followup_days, u.auto_load_details,
            u.page_size, u.created_at, u.avatar_url, u.theme, u.phone,
            u.owner_id, u.role_id, u.active,
            u.places_api_key, u.serper_api_key, u.apollo_api_key, u.hunter_api_key, u.anthropic_api_key, u.booking_link
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token = ? AND s.expires_at > ?`,
    [token, Date.now()]
  );
  if (!row || row.active === 0) return null;

  let roleName = 'Owner';
  let permissions = ['*'];
  const isTeamMember = Boolean(row.owner_id);
  let ownerKeysRow = row;
  if (isTeamMember) {
    if (row.role_id) {
      const role = await queryOne('SELECT name, permissions FROM team_roles WHERE id = ? AND owner_id = ?', [row.role_id, row.owner_id]);
      if (role) {
        roleName = role.name;
        try { permissions = JSON.parse(role.permissions || '[]'); } catch { permissions = ['overview']; }
      }
    } else {
      roleName = 'Member';
      permissions = ['overview'];
    }
    const ownerRow = await queryOne(
      'SELECT places_api_key, serper_api_key, apollo_api_key, hunter_api_key, anthropic_api_key FROM users WHERE id = ?',
      [row.owner_id]
    );
    if (ownerRow) ownerKeysRow = ownerRow;
  }

  const userKeys = {
    places: decryptSecret(ownerKeysRow.places_api_key),
    serper: decryptSecret(ownerKeysRow.serper_api_key),
    apollo: decryptSecret(ownerKeysRow.apollo_api_key),
    hunter: decryptSecret(ownerKeysRow.hunter_api_key),
    anthropic: decryptSecret(ownerKeysRow.anthropic_api_key),
  };

  const integrations = {
    places: { set: Boolean(userKeys.places), preview: maskSecret(userKeys.places), platform: Boolean(config.placesApiKey) },
    serper: { set: Boolean(userKeys.serper), preview: maskSecret(userKeys.serper), platform: Boolean(config.serperApiKey) },
    apollo: { set: Boolean(userKeys.apollo), preview: maskSecret(userKeys.apollo), platform: Boolean(config.apolloApiKey) },
    hunter: { set: Boolean(userKeys.hunter), preview: maskSecret(userKeys.hunter), platform: Boolean(config.hunterApiKey) },
    anthropic: { set: Boolean(userKeys.anthropic), preview: maskSecret(userKeys.anthropic), platform: Boolean(config.anthropicApiKey) },
  };

  const { places_api_key, serper_api_key, apollo_api_key, hunter_api_key, anthropic_api_key, ...safeUser } = row;
  return {
    ...safeUser,
    id: row.owner_id || row.id,
    member_id: row.id,
    is_team_member: isTeamMember,
    role_name: roleName,
    permissions,
    integrations,
    _keys: userKeys,
  };
}

export async function startSession(req, res, userId) {
  await execute('DELETE FROM sessions WHERE expires_at < ?', [Date.now()]);
  const token = crypto.randomBytes(32).toString('hex');
  await execute('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)', [token, userId, Date.now() + MAX_AGE]);
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: MAX_AGE, path: '/' });
}

export async function endSession(req, res) {
  const token = readCookie(req);
  if (token) await execute('DELETE FROM sessions WHERE token = ?', [token]);
  res.clearCookie(COOKIE, { path: '/' });
}

// Slow down password guessing: at most 10 failed tries per IP per 15 minutes.
const failures = new Map();
export function tooManyFailures(ip) {
  const f = failures.get(ip);
  if (!f || f.until < Date.now()) return false;
  return f.count >= 10;
}
export function recordFailure(ip) {
  const f = failures.get(ip);
  if (!f || f.until < Date.now()) failures.set(ip, { count: 1, until: Date.now() + 15 * 60 * 1000 });
  else f.count += 1;
}

export async function requireAuth(req, res, next) {
  try {
    const user = await getSessionUser(req);
    if (user) {
      req.user = user;
      return next();
    }
    res.status(401).json({ error: 'Please log in again.' });
  } catch (err) {
    next(err);
  }
}

// Every change must come from this app's own JavaScript (a custom header forces a CORS preflight,
// which other sites can't pass), on top of the SameSite cookie.
export function requireAppHeader(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.get('X-LF') === '1') return next();
  res.status(400).json({ error: 'Your session expired. Reload the page and try again.' });
}
