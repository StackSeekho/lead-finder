// Every use of the paid Google Places API goes through here or is counted here, so pages never call
// Google on their own and a workspace can cap what people fetch by hand each day.
import { config } from './config.js';
import { query, queryOne, execute, now } from './db.js';
import { Places, validPlaceId } from './places.js';
import { consumePlatform, QuotaError } from './quota.js';
import { localNow, zonedToUtc, validTimezone } from './tz.js';

export async function tenantTimezone(userId) {
  const row = await queryOne('SELECT timezone FROM outreach_settings WHERE user_id = ?', [userId]);
  return row?.timezone && validTimezone(row.timezone) ? row.timezone : 'Asia/Kolkata';
}

const localDay = async (userId) => localNow(await tenantTimezone(userId)).date;

/** Today's Google requests: all of them, the ones made by hand, and the daily limit for those (null = no limit). */
export async function googleUsage(userId) {
  const day = await localDay(userId);
  const rows = await query("SELECT kind, count FROM usage_daily WHERE user_id = ? AND day = ? AND kind IN ('google_all', 'google_manual')", [userId, day]);
  const get = (k) => Number(rows.find((r) => r.kind === k)?.count || 0);
  const rule = await queryOne('SELECT google_manual_limit AS n FROM automation_rules WHERE user_id = ?', [userId]);
  return { total: get('google_all'), manual: get('google_manual'), limit: rule?.n ?? null };
}

/** Throw if n more requests by hand would go over the workspace's own daily limit. */
export async function checkManualGoogle(userId, n = 1) {
  const u = await googleUsage(userId);
  if (u.limit === null || u.manual + n <= u.limit) return;
  const left = Math.max(0, u.limit - u.manual);
  throw new QuotaError(u.limit === 0
    ? 'Google searches by hand are turned off, so Google is only used at your scheduled times. You can change this on the Automation page.'
    : `This needs ${n} Google request${n === 1 ? '' : 's'}, but only ${left} of your ${u.limit} by hand ${left === 1 ? 'is' : 'are'} left today. You can change the limit on the Automation page.`);
}

export async function countGoogle(userId, n = 1, { manual = false } = {}) {
  const day = await localDay(userId);
  for (const kind of manual ? ['google_all', 'google_manual'] : ['google_all']) {
    await execute(
      'INSERT INTO usage_daily (user_id, day, kind, count) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE count = count + VALUES(count)',
      [userId, day, kind, n]
    );
  }
}

/** Save one page of search results. `more` marks a second or later page. */
export async function saveSearchRun(userId, { source, type, city, area, result, more = false }) {
  const createdAt = now();
  const ins = await execute(
    `INSERT INTO search_runs (user_id, source, business_type, city, area, query_text, next_token, result_count, results_json, is_more, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [userId, source, type, city, area, result.query, result.next || '', result.places.length, JSON.stringify(result.places), more ? 1 : 0, createdAt]
  );
  return { id: Number(ins.insertId), createdAt };
}

/** The same Google search if it was already fetched today. */
export async function todaysGoogleRun(userId, { type, city, area }) {
  const tz = await tenantTimezone(userId);
  return queryOne(
    `SELECT id FROM search_runs WHERE user_id = ? AND source = 'google' AND demo = 0 AND is_more = 0
       AND business_type = ? AND city = ? AND area = ? AND created_at >= ? ORDER BY id DESC LIMIT 1`,
    [userId, type, city, area, zonedToUtc(localNow(tz).date, '00:00', tz).toISOString()]
  );
}

// Details fetched on request, kept in memory for a day so opening the lead again is free.
const recent = new Map();
const DAY = 24 * 3600 * 1000;

/** Details we already have for these places, from saved searches. Never calls Google. */
export async function savedDetails(userId, ids) {
  const want = new Set(ids.filter(validPlaceId));
  const out = {};
  for (const id of want) {
    const hit = recent.get(id);
    if (hit && hit.until > Date.now()) out[id] = hit.place;
  }
  const missing = () => [...want].some((id) => !out[id]);
  if (!missing()) return out;
  const runs = await query("SELECT id FROM search_runs WHERE user_id = ? AND source = 'google' AND demo = 0 ORDER BY id DESC LIMIT 300", [userId]);
  for (let i = 0; i < runs.length && missing(); i += 20) {
    const part = runs.slice(i, i + 20).map((r) => r.id);
    const rows = await query(`SELECT results_json FROM search_runs WHERE id IN (${part.map(() => '?').join(',')}) ORDER BY id DESC`, part);
    for (const row of rows) {
      let places = [];
      try { places = JSON.parse(row.results_json || '[]'); } catch { places = []; }
      for (const p of places) if (want.has(p.id) && !out[p.id]) out[p.id] = p;
    }
  }
  return out;
}

/** Saved details, then Google for the rest. Only call this when someone asked for it with a click. */
export async function fetchDetails(userId, userKey, ids) {
  const out = await savedDetails(userId, ids);
  const missing = [...new Set(ids.filter(validPlaceId))].filter((id) => !out[id]);
  if (!missing.length) return out;
  await checkManualGoogle(userId, missing.length);
  if (!userKey && config.placesApiKey) await consumePlatform(userId, 'details', missing.length);
  const live = await new Places(userKey || config.placesApiKey).details(missing);
  await countGoogle(userId, missing.length, { manual: true });
  if (recent.size > 5000) recent.clear();
  for (const [id, place] of Object.entries(live)) recent.set(id, { place, until: Date.now() + DAY });
  return { ...out, ...live };
}
