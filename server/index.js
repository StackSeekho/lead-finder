import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { config, ROOT, STATUSES, INDIAN_CITIES } from './config.js';
import { INDUSTRIES, ALL_BUSINESS_TYPES } from './industries.js';
import { encryptSecret } from './crypto.js';
import { query, queryOne, execute, now, logActivity, seedUserTemplates } from './db.js';
import { Places, validPlaceId } from './places.js';
import { SOURCE_META, VALID_SOURCES, directPortalLinks, searchSource } from './sources.js';
import { enrichLeadFromWebsite, enrichLeadFromHunter } from './enrich.js';
import { nextRunIso, parseTimes, runAutomationForUser, startScheduler } from './scheduler.js';
import { tenantTimezone, googleUsage, checkManualGoogle, countGoogle, saveSearchRun, todaysGoogleRun, savedDetails, fetchDetails } from './google.js';
import { consumePlatform, searchUsesPlatform } from './quota.js';
import { registerOutreachRoutes, registerWebhooks } from './outreach-routes.js';
import { resumePersonalSessions } from './whatsapp.js';
import { parseAreas } from './scheduler.js';
import { validHm, localNow, zonedToUtc } from './tz.js';
import { insertLead, refreshLeadKeys, backfillLeadKeys, fireWebhook, FLAG_LABELS, businessDomain, websiteUnknownFor } from './leads-core.js';
import { registerPublicRoutes, registerFeatureRoutes, isAdmin } from './features-routes.js';
import { registerTeamRoutes } from './teams-routes.js';
import { registerInboxRoutes } from './inbox-routes.js';
import { smtpReady, sendEmail } from './mailer.js';
import { whatsappReady, connectionReady, normalizePhone, pickConnectionForLead, sendViaConnection, sendLeadWhatsApp } from './whatsapp.js';
import { loadSettings, loadConnections } from './outreach.js';
import {
  getSessionUser, startSession, endSession, hashPassword, verifyPassword,
  requireAuth, requireAppHeader, tooManyFailures, recordFailure,
} from './auth.js';

const app = express();
app.set('trust proxy', 'loopback');
app.disable('x-powered-by');
// Meta's webhook needs the raw body to check its signature, so it goes before the JSON parser.
registerWebhooks(app);
app.use(express.json({ limit: '2mb' }));
app.use((req, res, next) => {
  res.set({ 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' });
  next();
});

const api = express.Router();
api.use(requireAppHeader);

const str = (v, max = 5000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const q = (req, k) => str(req.query[k], 500);
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const validLeadRef = (id) =>
  !/^DEMO_/.test(id) && (validPlaceId(id) || /^(indiamart|tradeindia|linkedin|justdial|sulekha|apollo)_[A-Za-z0-9_-]{1,64}$/.test(id));

function userSettings(user) {
  if (!user) {
    return {
      myName: config.myName || '',
      companyName: '',
      industry: 'real-estate',
      defaultCity: config.defaultCity,
      defaultArea: '',
      defaultBusinessType: config.defaultBusinessType,
      followupDays: config.followupDays,
      autoLoadDetails: config.autoLoadDetails,
      pageSize: config.pageSize,
    };
  }
  return {
    myName: user.name,
    bookingLink: user.booking_link || '',
    companyName: user.company_name,
    industry: user.industry,
    defaultCity: user.target_city || config.defaultCity,
    defaultArea: user.target_area || '',
    defaultBusinessType: user.business_type || config.defaultBusinessType,
    followupDays: user.followup_days ?? config.followupDays,
    autoLoadDetails: Boolean(user.auto_load_details),
    pageSize: user.page_size ?? config.pageSize,
  };
}

// ---------- session & onboarding ----------
api.get('/me', async (req, res) => {
  const user = await getSessionUser(req);
  const safeUser = user ? (({ _keys, ...rest }) => rest)(user) : null;
  const hasPlaces = Boolean(user?._keys?.places || config.placesApiKey);
  const hasSerper = Boolean(user?._keys?.serper || config.serperApiKey);
  let counts = { leads: 0, followups: 0 };
  if (safeUser) {
    const cutoff = new Date(Date.now() - (safeUser.followup_days ?? 2) * 86400000).toISOString();
    const todayEnd = new Date().toISOString().slice(0, 10) + 'T23:59:59.999Z';
    const cRow = await queryOne(
      `SELECT COUNT(*) AS leads,
         SUM((status = 'Messaged' AND last_contacted_at IS NOT NULL AND last_contacted_at <= ?) OR (next_followup_at <> '' AND next_followup_at <= ?)) AS followups
       FROM leads WHERE user_id = ?`,
      [cutoff, todayEnd, safeUser.id]
    );
    counts = { leads: Number(cRow?.leads || 0), followups: Number(cRow?.followups || 0) };
  }
  res.json({
    loggedIn: !!safeUser,
    user: safeUser,
    integrations: safeUser?.integrations || null,
    counts,
    demo: !hasPlaces && !hasSerper,
    hasPlaces,
    hasSerper,
    settings: userSettings(safeUser),
    statuses: STATUSES,
    cities: INDIAN_CITIES,
    industries: INDUSTRIES,
    businessTypes: ALL_BUSINESS_TYPES,
    sources: SOURCE_META,
    flagLabels: FLAG_LABELS,
    isAdmin: isAdmin(safeUser),
    permissions: safeUser?.permissions || ['*'],
    roleName: safeUser?.role_name || 'Owner',
    isTeamMember: Boolean(safeUser?.is_team_member),
  });
});

api.post('/signup', async (req, res) => {
  const b = req.body || {};
  const name = str(b.name, 120);
  const email = str(b.email, 255).toLowerCase();
  const phone = str(b.phone, 40);
  const password = typeof b.password === 'string' ? b.password : '';
  const companyName = str(b.company_name, 200);
  const industryObj = INDUSTRIES.find((i) => i.id === b.industry) || INDUSTRIES[0];
  const businessType = str(b.business_type, 200) || industryObj.defaultType;
  const targetCity = str(b.target_city, 200) || config.defaultCity;
  const targetArea = str(b.target_area, 200);

  if (!name) return res.status(400).json({ error: 'Please enter your name.' });
  if (!validEmail(email)) return res.status(400).json({ error: 'Please enter a valid work email.' });
  if (!phone) return res.status(400).json({ error: 'Please enter your phone number.' });
  if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });

  const existing = await queryOne('SELECT id FROM users WHERE email = ?', [email]);
  if (existing) return res.status(409).json({ error: 'An account with this email already exists.' });

  const passwordHash = hashPassword(password);
  const r = await execute(
    `INSERT INTO users (name, email, phone, password_hash, company_name, industry, business_type, target_city, target_area, followup_days, auto_load_details, page_size, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [name, email, phone, passwordHash, companyName, industryObj.id, businessType, targetCity, targetArea, 2, 1, 25, now()]
  );
  const userId = Number(r.insertId);
  await seedUserTemplates(userId, industryObj.name);
  await startSession(req, res, userId);
  res.json({ ok: true });
});

api.post('/login', async (req, res) => {
  const ip = req.ip;
  if (tooManyFailures(ip)) return res.status(429).json({ error: 'Too many tries. Wait 15 minutes.' });
  const email = str(req.body?.email, 255).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const user = email ? await queryOne('SELECT id, password_hash, active FROM users WHERE email = ?', [email]) : null;
  if (user && verifyPassword(password, user.password_hash)) {
    if (user.active === 0) return res.status(403).json({ error: 'This account is deactivated. Contact your workspace owner.' });
    await startSession(req, res, user.id);
    return res.json({ ok: true });
  }
  recordFailure(ip);
  await new Promise((r) => setTimeout(r, 1000));
  res.status(401).json({ error: 'Invalid email or password.' });
});

api.post('/logout', async (req, res) => {
  await endSession(req, res);
  res.json({ ok: true });
});

registerPublicRoutes(api);

api.use(requireAuth);
registerFeatureRoutes(api);
registerTeamRoutes(api);
registerInboxRoutes(api);

// ---------- account settings & integrations ----------
api.put('/settings', async (req, res) => {
  const b = req.body || {};
  const name = str(b.name, 120) || req.user.name;
  const companyName = str(b.company_name, 200);
  const industryObj = INDUSTRIES.find((i) => i.id === b.industry) || INDUSTRIES.find((i) => i.id === req.user.industry) || INDUSTRIES[0];
  const businessType = str(b.business_type, 200) || industryObj.defaultType;
  const targetCity = str(b.target_city, 200) || config.defaultCity;
  const targetArea = str(b.target_area, 200);
  const followupDays = Math.min(90, Math.max(0, parseInt(b.followup_days, 10) || 0));
  const autoLoadDetails = b.auto_load_details ? 1 : 0;
  const pageSize = Math.min(100, Math.max(5, parseInt(b.page_size, 10) || 25));
  const validThemes = ['purple', 'blue', 'emerald', 'orange', 'slate', 'dark'];
  const theme = validThemes.includes(b.theme) ? b.theme : (req.user.theme || 'purple');

  await execute(
    `UPDATE users SET name=?, company_name=?, industry=?, business_type=?, target_city=?, target_area=?,
     followup_days=?, auto_load_details=?, page_size=?, theme=? WHERE id=?`,
    [name, companyName, industryObj.id, businessType, targetCity, targetArea, followupDays, autoLoadDetails, pageSize, theme, req.user.id]
  );
  res.json({ ok: true });
});

api.put('/settings/profile', async (req, res) => {
  const b = req.body || {};
  const name = str(b.name, 120) || req.user.name;
  const companyName = str(b.company_name, 200);
  let avatarUrl = req.user.avatar_url || '';
  if (b.avatar_url !== undefined) {
    const raw = typeof b.avatar_url === 'string' ? b.avatar_url.trim() : '';
    if (!raw) {
      avatarUrl = '';
    } else if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(raw) && raw.length <= 700000) {
      avatarUrl = raw;
    } else {
      return res.status(400).json({ error: 'Invalid profile image. Please upload a PNG, JPG, or WebP under 500 KB.' });
    }
  }
  await execute('UPDATE users SET name=?, company_name=?, avatar_url=? WHERE id=?', [name, companyName, avatarUrl, req.user.member_id || req.user.id]);
  res.json({ ok: true });
});

api.put('/settings/theme', async (req, res) => {
  const validThemes = ['purple', 'blue', 'emerald', 'orange', 'slate', 'dark'];
  const theme = validThemes.includes(req.body?.theme) ? req.body.theme : 'purple';
  await execute('UPDATE users SET theme=? WHERE id=?', [theme, req.user.member_id || req.user.id]);
  res.json({ ok: true, theme });
});

api.put('/settings/integrations', async (req, res) => {
  const b = req.body || {};
  const updates = [];
  const args = [];
  const fields = [
    ['places_api_key', 'places'],
    ['serper_api_key', 'serper'],
    ['apollo_api_key', 'apollo'],
    ['hunter_api_key', 'hunter'],
    ['anthropic_api_key', 'anthropic'],
  ];
  for (const [col, key] of fields) {
    if (b[key] !== undefined) {
      const val = str(b[key], 500);
      updates.push(`${col} = ?`);
      args.push(val ? encryptSecret(val) : '');
    }
  }
  if (updates.length) {
    await execute(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, [...args, req.user.id]);
  }
  res.json({ ok: true });
});

api.post('/settings/integrations/test', async (req, res) => {
  const provider = str(req.body?.provider, 40);
  const supplied = str(req.body?.key, 500);
  const key = supplied || req.user._keys?.[provider] || '';
  if (!key) return res.status(400).json({ error: 'Enter an API key first to test it.' });

  try {
    if (provider === 'places') {
      const p = new Places(key);
      await p.textSearch('software company in Bengaluru');
      await countGoogle(req.user.id);
      return res.json({ ok: true, message: 'Google Places API key is valid.' });
    }
    if (provider === 'serper') {
      await searchSource({ source: 'indiamart', type: 'packaging', city: 'Delhi', area: '', keys: { serper: key } });
      return res.json({ ok: true, message: 'Serper.dev API key is valid.' });
    }
    if (provider === 'apollo') {
      await searchSource({ source: 'apollo', type: 'founder', city: 'Mumbai', area: '', keys: { apollo: key } });
      return res.json({ ok: true, message: 'Apollo.io API key is valid.' });
    }
    if (provider === 'hunter') {
      const r = await fetch(`https://api.hunter.io/v2/account?api_key=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(10000) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.errors?.[0]?.details || `Hunter HTTP ${r.status}`);
      return res.json({ ok: true, message: 'Hunter.io API key is valid.' });
    }
    if (provider === 'anthropic') {
      const r = await fetch('https://api.anthropic.com/v1/models?limit=1', {
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) throw new Error(r.status === 401 ? 'Anthropic rejected this key.' : `Anthropic HTTP ${r.status}`);
      return res.json({ ok: true, message: 'Anthropic API key is valid.' });
    }
    res.status(400).json({ error: 'Unknown provider.' });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---------- dashboard ----------
api.get('/dashboard', async (req, res) => {
  const uid = req.user.id;
  const daysParam = req.query.days === 'all' ? 'all' : Math.min(365, Math.max(7, parseInt(req.query.days, 10) || 30));
  const cutoff = new Date(Date.now() - (req.user.followup_days ?? 2) * 86400000).toISOString();
  const sinceIso = daysParam === 'all' ? null : new Date(Date.now() - daysParam * 86400000).toISOString();
  const prevSinceIso = daysParam === 'all' ? null : new Date(Date.now() - daysParam * 2 * 86400000).toISOString();

  const wherePeriod = sinceIso ? 'AND created_at >= ?' : '';
  const periodArgs = sinceIso ? [uid, sinceIso] : [uid];

  const [summary] = await query(
    `SELECT
       COUNT(*) AS total,
       SUM(status = 'New') AS new_count,
       SUM(last_contacted_at IS NOT NULL OR status <> 'New') AS messaged_count,
       SUM(replied_at IS NOT NULL OR status IN ('Replied','Demo booked','Trial','Paid')) AS replied_count,
       SUM(status IN ('Demo booked', 'Trial')) AS nurture_count,
       SUM(status = 'Paid') AS won_count
     FROM leads WHERE user_id = ? ${wherePeriod}`,
    periodArgs
  );
  const [followRow] = await query(
    `SELECT COUNT(*) AS followups_due FROM leads WHERE user_id = ? AND status = 'Messaged' AND last_contacted_at IS NOT NULL AND last_contacted_at <= ?`,
    [uid, cutoff]
  );
  let prevTotal = 0;
  if (prevSinceIso && sinceIso) {
    const [prevRow] = await query(
      'SELECT COUNT(*) AS n FROM leads WHERE user_id = ? AND created_at >= ? AND created_at < ?',
      [uid, prevSinceIso, sinceIso]
    );
    prevTotal = Number(prevRow?.n || 0);
  }

  const bySource = await query(
    `SELECT source_type, COUNT(*) AS count FROM leads WHERE user_id = ? ${wherePeriod} GROUP BY source_type ORDER BY count DESC`,
    periodArgs
  );
  const byStatus = await query(
    `SELECT status, COUNT(*) AS count FROM leads WHERE user_id = ? ${wherePeriod} GROUP BY status`,
    periodArgs
  );
  const recent = await query(
    `SELECT id, place_id, label, contact_name, phone, email, city, area, source_type, status, last_contacted_at, updated_at
     FROM leads WHERE user_id = ? ORDER BY updated_at DESC LIMIT 5`,
    [uid]
  );

  const trendDays = daysParam === 'all' ? 30 : Math.min(30, daysParam);
  const trendSince = new Date(Date.now() - (trendDays - 1) * 86400000);
  trendSince.setUTCHours(0, 0, 0, 0);
  const trendRows = await query(
    `SELECT SUBSTR(created_at, 1, 10) AS d, COUNT(*) AS leads,
       SUM(replied_at IS NOT NULL OR status IN ('Replied','Demo booked','Trial','Paid')) AS replied,
       SUM(status = 'Paid') AS converted
     FROM leads WHERE user_id = ? AND created_at >= ?
     GROUP BY SUBSTR(created_at, 1, 10)`,
    [uid, trendSince.toISOString()]
  );
  const trendMap = Object.fromEntries(trendRows.map((r) => [r.d, r]));
  const trend = [];
  for (let i = 0; i < trendDays; i++) {
    const dt = new Date(trendSince.getTime() + i * 86400000);
    const key = dt.toISOString().slice(0, 10);
    const r = trendMap[key];
    trend.push({
      date: key,
      label: dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
      leads: Number(r?.leads || 0),
      replied: Number(r?.replied || 0),
      converted: Number(r?.converted || 0),
    });
  }

  const os = await loadSettings(uid);
  const conns = await loadConnections(uid);
  // Same conditions as the "day" and "ever" filters on the Leads page, so the numbers match the lists.
  const [contactRow] = await query(
    "SELECT SUM(last_contacted_at >= ?) AS today, SUM(last_contacted_at <> '') AS ever FROM leads WHERE user_id = ?",
    [startOfToday(os.timezone), uid]
  );
  const rule = await queryOne('SELECT enabled FROM automation_rules WHERE user_id = ?', [uid]);
  const keys = req.user._keys || {};
  const waConnected = conns.some(connectionReady) || (os.wa_mode !== 'none' && whatsappReady(os));
  const checklist = [
    { id: 'keys', label: 'Add Google Places or Serper key for live results', done: Boolean(keys.places || keys.serper || config.placesApiKey || config.serperApiKey), href: '#/settings?tab=keys' },
    { id: 'leads', label: 'Find and save your first leads', done: Number(summary?.total || 0) > 0, href: '#/search' },
    { id: 'autopilot', label: 'Turn on Auto-Pilot to find leads every morning', done: Boolean(rule?.enabled), href: '#/automation' },
    { id: 'email', label: 'Connect your email (SMTP) for automatic emails', done: smtpReady(os), href: '#/settings?tab=connections' },
    { id: 'whatsapp', label: 'Connect WhatsApp (Cloud API or your phone)', done: waConnected, href: '#/settings?tab=connections' },
    { id: 'notify', label: 'Add WhatsApp number for reports and reply alerts', done: Boolean(os.notify_phone), href: '#/outreach' },
    { id: 'outreach', label: 'Turn on automatic outreach', done: Boolean(os.enabled), href: '#/outreach' },
  ];
  res.json({
    summary: {
      ...summary,
      messaged_today: Number(contactRow?.today || 0),
      messaged_ever: Number(contactRow?.ever || 0),
      prev_total: prevTotal,
      followups_due: Number(followRow?.followups_due || 0),
    },
    bySource,
    byStatus,
    recent,
    trend,
    automation: {
      active: Boolean(os.enabled || rule?.enabled),
      outreachEnabled: Boolean(os.enabled),
      autopilotEnabled: Boolean(rule?.enabled),
    },
    checklist,
  });
});

api.post('/dashboard/automation-toggle', async (req, res) => {
  const uid = req.user.id;
  const active = req.body?.active ? 1 : 0;
  const os = await loadSettings(uid);
  if (os.exists) {
    await execute('UPDATE outreach_settings SET enabled = ?, updated_at = ? WHERE user_id = ?', [active, now(), uid]);
  }
  const rule = await queryOne('SELECT enabled, frequency, run_time, run_times FROM automation_rules WHERE user_id = ?', [uid]);
  if (rule && Boolean(rule.enabled) !== Boolean(active)) {
    // Start from the next planned time. An old next_run_at would make it run at once.
    const nextAt = active ? nextRunIso(rule.frequency, parseTimes(rule.run_times, rule.run_time), await tenantTimezone(uid)) : null;
    await execute('UPDATE automation_rules SET enabled = ?, next_run_at = ?, updated_at = ? WHERE user_id = ?', [active, nextAt, now(), uid]);
  }
  res.json({ ok: true, active: Boolean(active) });
});

// ---------- multi-source search ----------
async function savedMapFor(userId, items) {
  const ids = items.map((p) => p.id).filter(Boolean);
  const saved = {};
  if (ids.length) {
    const rows = await query(
      `SELECT place_id, id FROM leads WHERE user_id = ? AND place_id IN (${ids.map(() => '?').join(',')})`,
      [userId, ...ids]
    );
    for (const r of rows) saved[r.place_id] = r.id;
  }
  return saved;
}

/** Results of a saved search. Older directory runs stored the listing link as the website. */
function runPlaces(run) {
  let list = [];
  try {
    list = JSON.parse(run.results_json || '[]');
  } catch {
    list = [];
  }
  if (!websiteUnknownFor(run.source)) return list;
  return list.map((p) => (p.website && !businessDomain(p.website) ? { ...p, website: '' } : p));
}

/** A saved search in the shape the Discover page uses, or null. */
async function savedSearch(userId, id) {
  const run = await queryOne('SELECT * FROM search_runs WHERE id = ? AND user_id = ? AND demo = 0', [id, userId]);
  if (!run) return null;
  const places = runPlaces(run);
  return {
    runId: run.id,
    createdAt: run.created_at,
    source: run.source,
    type: run.business_type,
    city: run.city,
    area: run.area,
    query: run.query_text,
    next: run.next_token || null,
    places,
    saved: await savedMapFor(userId, places),
    portalLinks: directPortalLinks({ type: run.business_type, city: run.city, area: run.area }),
  };
}

api.get('/search', async (req, res) => {
  const source = VALID_SOURCES.includes(q(req, 'source')) ? q(req, 'source') : 'google';
  const type = q(req, 'type');
  const city = q(req, 'city');
  const area = q(req, 'area');
  if (!type || !city) return res.status(400).json({ error: 'Pick a business type and a city.' });
  try {
    const token = str(req.query.token, 4000) || null;
    if (source === 'google') {
      // The same search again today shows what was already fetched.
      const run = token ? null : await todaysGoogleRun(req.user.id, { type, city, area });
      if (run) return res.json({ ...(await savedSearch(req.user.id, run.id)), cached: true });
      await checkManualGoogle(req.user.id);
    }
    if (searchUsesPlatform(source, req.user._keys)) await consumePlatform(req.user.id, 'search');
    const result = await searchSource({ source, type, city, area, token, keys: req.user._keys });
    if (source === 'google') await countGoogle(req.user.id, 1, { manual: true });
    const saved = await savedMapFor(req.user.id, result.places);
    const { id: runId, createdAt } = await saveSearchRun(req.user.id, { source, type, city, area, result, more: Boolean(token) });
    res.json({
      ...result,
      runId,
      createdAt,
      saved,
      portalLinks: directPortalLinks({ type, city, area }),
    });
  } catch (e) {
    res.status(e.status || 502).json({ error: e.message, code: e.code });
  }
});

api.get('/searches', async (req, res) => {
  const runs = await query(
    `SELECT id, source, business_type, city, area, query_text, result_count, created_at
     FROM search_runs WHERE user_id = ? AND demo = 0 ORDER BY id DESC LIMIT 20`,
    [req.user.id]
  );
  res.json({ searches: runs });
});

api.get('/searches/:id', async (req, res) => {
  const out = await savedSearch(req.user.id, Number(req.params.id));
  if (!out) return res.status(404).json({ error: 'Saved search not found.' });
  res.json(out);
});

api.delete('/searches', async (req, res) => {
  await execute('DELETE FROM search_runs WHERE user_id = ?', [req.user.id]);
  res.json({ ok: true });
});

api.delete('/searches/:id', async (req, res) => {
  await execute('DELETE FROM search_runs WHERE id = ? AND user_id = ?', [Number(req.params.id), req.user.id]);
  res.json({ ok: true });
});

api.post('/searches/:id/enrich', async (req, res) => {
  const uid = req.user.id;
  const runId = Number(req.params.id);
  const run = await queryOne('SELECT * FROM search_runs WHERE id = ? AND user_id = ? AND demo = 0', [runId, uid]);
  if (!run) return res.status(404).json({ error: 'Saved search not found.' });

  const placesList = runPlaces(run);

  const hunterKey = req.user._keys?.hunter || config.hunterApiKey;
  const hunterIsPlatform = !req.user._keys?.hunter && Boolean(config.hunterApiKey);
  let enrichedCount = 0;

  await Promise.allSettled(
    placesList.map(async (p) => {
      if (!p.website || (p.email && p.phone)) return;
      const web = await enrichLeadFromWebsite(p.website);
      let email = p.email || web.email;
      const phone = p.phone || web.phone;
      if (!email && hunterKey) {
        const allowed = !hunterIsPlatform || (await consumePlatform(uid, 'hunter').then(() => true, () => false));
        if (allowed) {
          const h = await enrichLeadFromHunter(p.website, hunterKey);
          email = h.email || email;
        }
      }
      if ((email && email !== p.email) || (phone && phone !== p.phone)) {
        enrichedCount += 1;
        p.email = email;
        p.phone = phone;
        if (p.id) {
          await execute(
            "UPDATE leads SET email = CASE WHEN email = '' THEN ? ELSE email END, phone = CASE WHEN phone = '' THEN ? ELSE phone END, updated_at = ? WHERE user_id = ? AND place_id = ?",
            [email || '', phone || '', now(), uid, p.id]
          );
        }
      }
    })
  );

  await execute('UPDATE search_runs SET results_json = ? WHERE id = ? AND user_id = ?', [JSON.stringify(placesList), runId, uid]);
  const saved = await savedMapFor(uid, placesList);
  res.json({ ok: true, places: placesList, saved, enrichedCount });
});

// Google details for saved leads. Pages get what earlier searches saved; only ?live=1 (a click) asks Google.
api.get('/details', async (req, res) => {
  const limit = req.user.page_size || config.pageSize;
  const ids = String(req.query.ids || '').split(',');
  try {
    if (req.query.live !== '1') return res.json({ places: await savedDetails(req.user.id, ids.slice(0, 1000)) });
    res.json({ places: await fetchDetails(req.user.id, req.user._keys?.places, ids.slice(0, limit)) });
  } catch (e) {
    res.status(e.status || 502).json({ error: e.message, code: e.code });
  }
});

const LEAD_FIELDS = ['label', 'contact_name', 'phone', 'email', 'city', 'area', 'business_type', 'designation', 'external_url', 'listings', 'personal_line', 'notes', 'source'];

/** Start of today in the tenant's own timezone, as a UTC timestamp. */
const startOfToday = (tz) => zonedToUtc(localNow(tz).date, '00:00', tz).toISOString();

async function filters(req) {
  const where = ['user_id = ?'];
  const args = [req.user.id];
  const rawLeadId = q(req, 'lead_id').replace(/^ld/i, '').trim();
  if (/^\d+$/.test(rawLeadId)) {
    where.push('id = ?');
    args.push(Number(rawLeadId));
  }
  if (q(req, 'city')) { where.push('city = ?'); args.push(q(req, 'city')); }
  if (q(req, 'area')) { where.push('area LIKE ?'); args.push(`%${q(req, 'area')}%`); }
  if (STATUSES.includes(q(req, 'status'))) { where.push('status = ?'); args.push(q(req, 'status')); }
  if ([...VALID_SOURCES, 'manual'].includes(q(req, 'source_type'))) {
    where.push('source_type = ?');
    args.push(q(req, 'source_type'));
  }
  const lc = q(req, 'last_contacted');
  if (lc === 'day') {
    where.push('last_contacted_at >= ?');
    args.push(startOfToday((await loadSettings(req.user.id)).timezone));
  } else if (lc === 'ever') {
    where.push("last_contacted_at <> ''");
  } else if (lc === 'never') {
    where.push("(last_contacted_at IS NULL OR last_contacted_at = '')");
  } else if (lc === 'today') {
    where.push('last_contacted_at >= ?');
    args.push(new Date(Date.now() - 86400000).toISOString());
  } else if (lc === '7d') {
    where.push('last_contacted_at >= ?');
    args.push(new Date(Date.now() - 7 * 86400000).toISOString());
  } else if (lc === '30d') {
    where.push('last_contacted_at >= ?');
    args.push(new Date(Date.now() - 30 * 86400000).toISOString());
  } else if (lc === 'gt7d') {
    where.push("last_contacted_at IS NOT NULL AND last_contacted_at <> '' AND last_contacted_at <= ?");
    args.push(new Date(Date.now() - 7 * 86400000).toISOString());
  } else if (lc === 'gt30d') {
    where.push("last_contacted_at IS NOT NULL AND last_contacted_at <> '' AND last_contacted_at <= ?");
    args.push(new Date(Date.now() - 30 * 86400000).toISOString());
  }
  const sh = q(req, 'shortlisted');
  if (sh === 'today') {
    where.push('created_at >= ?');
    args.push(new Date(Date.now() - 86400000).toISOString());
  } else if (sh === '7d') {
    where.push('created_at >= ?');
    args.push(new Date(Date.now() - 7 * 86400000).toISOString());
  } else if (sh === '30d') {
    where.push('created_at >= ?');
    args.push(new Date(Date.now() - 30 * 86400000).toISOString());
  }
  if (q(req, 'has_phone') === 'yes') where.push("phone <> ''");
  if (q(req, 'has_phone') === 'no') where.push("phone = ''");
  if (q(req, 'has_email') === 'yes') where.push("email <> ''");
  if (q(req, 'has_email') === 'no') where.push("email = ''");
  if (q(req, 'replied') === 'yes') where.push("replied_at IS NOT NULL AND replied_at <> ''");
  if (q(req, 'replied') === 'no') where.push("(replied_at IS NULL OR replied_at = '')");
  const dfMap = { created: 'created_at', contacted: 'last_contacted_at', updated: 'updated_at' };
  const dfCol = dfMap[q(req, 'date_field')] || 'created_at';
  if (/^\d{4}-\d{2}-\d{2}$/.test(q(req, 'date_from'))) {
    where.push(`${dfCol} >= ?`);
    args.push(`${q(req, 'date_from')}T00:00:00.000Z`);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q(req, 'date_to'))) {
    where.push(`${dfCol} <= ?`);
    args.push(`${q(req, 'date_to')}T23:59:59.999Z`);
  }
  if (Object.keys(FLAG_LABELS).includes(q(req, 'flag'))) {
    where.push('FIND_IN_SET(?, flags) > 0');
    args.push(q(req, 'flag'));
  }
  if (parseInt(q(req, 'min_score'), 10) > 0) {
    where.push('score >= ?');
    args.push(parseInt(q(req, 'min_score'), 10));
  }
  if (q(req, 'q')) {
    const term = q(req, 'q');
    const idMatch = /^(?:ld)?(\d+)$/i.exec(term);
    if (idMatch) {
      where.push('(id = ? OR label LIKE ? OR contact_name LIKE ? OR area LIKE ? OR city LIKE ? OR notes LIKE ? OR phone LIKE ? OR email LIKE ? OR business_type LIKE ? OR designation LIKE ?)');
      args.push(Number(idMatch[1]), ...Array(9).fill(`%${term}%`));
    } else {
      where.push('(label LIKE ? OR contact_name LIKE ? OR area LIKE ? OR city LIKE ? OR notes LIKE ? OR phone LIKE ? OR email LIKE ? OR business_type LIKE ? OR designation LIKE ?)');
      args.push(...Array(9).fill(`%${term}%`));
    }
  }
  return { where, args };
}

const SORT_MAP = {
  score: 'score DESC, updated_at DESC',
  newest: 'id DESC',
  oldest: 'id ASC',
  contacted_desc: 'last_contacted_at DESC, updated_at DESC',
  contacted_asc: 'last_contacted_at ASC, updated_at DESC',
};

api.get('/leads', async (req, res) => {
  const uid = req.user.id;
  const reqLimit = parseInt(req.query.per_page, 10);
  const pageSize = (reqLimit >= 5 && reqLimit <= 100) ? reqLimit : (req.user.page_size || config.pageSize);
  const followupDays = req.user.followup_days ?? config.followupDays;
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  let where, args, order;
  if (req.query.mode === 'followups') {
    const cutoff = new Date(Date.now() - followupDays * 86400000).toISOString();
    where = [
      'user_id = ?',
      "((status = 'Messaged' AND last_contacted_at IS NOT NULL AND last_contacted_at <= ?) OR next_followup_at <> '')",
    ];
    args = [uid, cutoff];
    if (q(req, 'city')) { where.push('city = ?'); args.push(q(req, 'city')); }
    if (q(req, 'q')) {
      where.push('(label LIKE ? OR contact_name LIKE ? OR phone LIKE ? OR followup_note LIKE ?)');
      args.push(...Array(4).fill(`%${q(req, 'q')}%`));
    }
    order = "(next_followup_at = '') ASC, next_followup_at ASC, last_contacted_at ASC";
  } else {
    ({ where, args } = await filters(req));
    order = SORT_MAP[req.query.sort] || 'updated_at DESC';
  }
  const w = 'WHERE ' + where.join(' AND ');
  const totalRow = await queryOne(`SELECT COUNT(*) AS n FROM leads ${w}`, args);
  const total = Number(totalRow?.n ?? 0);
  const leads = await query(
    `SELECT * FROM leads ${w} ORDER BY ${order} LIMIT ? OFFSET ?`,
    [...args, pageSize, (page - 1) * pageSize]
  );
  const cityRows = await query("SELECT DISTINCT city FROM leads WHERE user_id = ? AND city <> '' ORDER BY city", [uid]);
  const cities = cityRows.map((r) => r.city);
  const [statRow] = await query(
    `SELECT COUNT(*) AS total,
       SUM(last_contacted_at IS NOT NULL OR status <> 'New') AS contacted,
       SUM(replied_at IS NOT NULL OR status IN ('Replied','Demo booked','Trial','Paid')) AS replied,
       SUM(status = 'New') AS new_count
     FROM leads WHERE user_id = ?`,
    [uid]
  );
  res.json({ leads, total, page, pageSize, cities, stats: statRow });
});

api.get('/followups', async (req, res) => {
  const uid = req.user.id;
  const pageSize = req.user.page_size || config.pageSize;
  const followupDays = req.user.followup_days ?? config.followupDays;
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const tab = ['all', 'today', 'overdue', 'upcoming', 'completed'].includes(req.query.tab) ? req.query.tab : 'all';

  const autoCutoff = new Date(Date.now() - followupDays * 86400000).toISOString();
  const nowIso = now();
  const todayStart = `${nowIso.slice(0, 10)}T00:00:00.000Z`;
  const todayEnd = `${nowIso.slice(0, 10)}T23:59:59.999Z`;

  const isAutoDue = "(status = 'Messaged' AND last_contacted_at IS NOT NULL AND last_contacted_at <= ?)";
  const isManual = "next_followup_at <> ''";
  const isDueToday = `((next_followup_at >= ? AND next_followup_at <= ?) OR (${isAutoDue} AND next_followup_at = '' AND last_contacted_at >= ?))`;
  const isOverdue = `((next_followup_at <> '' AND next_followup_at < ?) OR (${isAutoDue} AND next_followup_at = '' AND last_contacted_at < ?))`;
  const isUpcoming = "(next_followup_at > ?)";
  const isCompleted = "(status IN ('Replied','Demo booked','Trial','Paid') OR (replied_at IS NOT NULL AND replied_at <> ''))";

  const [cntRow] = await query(
    `SELECT
       SUM((${isAutoDue} OR ${isManual})) AS all_count,
       SUM(${isDueToday}) AS today_count,
       SUM(${isOverdue}) AS overdue_count,
       SUM(${isUpcoming}) AS upcoming_count,
       SUM(${isCompleted}) AS completed_count
     FROM leads WHERE user_id = ?`,
    [
      autoCutoff,
      todayStart, todayEnd, autoCutoff, todayStart,
      todayStart, autoCutoff, todayStart,
      todayEnd,
      uid,
    ]
  );

  const where = ['user_id = ?'];
  const args = [uid];
  if (tab === 'today') {
    where.push(isDueToday);
    args.push(todayStart, todayEnd, autoCutoff, todayStart);
  } else if (tab === 'overdue') {
    where.push(isOverdue);
    args.push(todayStart, autoCutoff, todayStart);
  } else if (tab === 'upcoming') {
    where.push(isUpcoming);
    args.push(todayEnd);
  } else if (tab === 'completed') {
    where.push(isCompleted);
  } else {
    where.push(`(${isAutoDue} OR ${isManual})`);
    args.push(autoCutoff);
  }

  if (q(req, 'city')) { where.push('city = ?'); args.push(q(req, 'city')); }
  if (q(req, 'area')) { where.push('area LIKE ?'); args.push(`%${q(req, 'area')}%`); }
  if (STATUSES.includes(q(req, 'status'))) { where.push('status = ?'); args.push(q(req, 'status')); }
  if ([...VALID_SOURCES, 'manual'].includes(q(req, 'source_type'))) { where.push('source_type = ?'); args.push(q(req, 'source_type')); }
  const rawLeadId = q(req, 'lead_id').replace(/^ld/i, '').trim();
  if (/^\d+$/.test(rawLeadId)) { where.push('id = ?'); args.push(Number(rawLeadId)); }
  if (q(req, 'has_phone') === 'yes') where.push("phone <> ''");
  if (q(req, 'has_email') === 'yes') where.push("email <> ''");
  if (q(req, 'q')) {
    const term = q(req, 'q');
    where.push('(label LIKE ? OR contact_name LIKE ? OR phone LIKE ? OR email LIKE ? OR followup_note LIKE ?)');
    args.push(...Array(5).fill(`%${term}%`));
  }

  const w = 'WHERE ' + where.join(' AND ');
  const totalRow = await queryOne(`SELECT COUNT(*) AS n FROM leads ${w}`, args);
  const total = Number(totalRow?.n ?? 0);
  const leads = await query(
    `SELECT * FROM leads ${w} ORDER BY (next_followup_at = '') ASC, next_followup_at ASC, last_contacted_at ASC LIMIT ? OFFSET ?`,
    [...args, pageSize, (page - 1) * pageSize]
  );
  const cityRows = await query("SELECT DISTINCT city FROM leads WHERE user_id = ? AND city <> '' ORDER BY city", [uid]);
  res.json({
    leads,
    total,
    page,
    pageSize,
    cities: cityRows.map((r) => r.city),
    counts: {
      all: Number(cntRow?.all_count || 0),
      today: Number(cntRow?.today_count || 0),
      overdue: Number(cntRow?.overdue_count || 0),
      upcoming: Number(cntRow?.upcoming_count || 0),
      completed: Number(cntRow?.completed_count || 0),
    },
  });
});

api.get('/leads/:id', async (req, res) => {
  const lead = await queryOne('SELECT * FROM leads WHERE id = ? AND user_id = ?', [Number(req.params.id), req.user.id]);
  if (!lead) return res.status(404).json({ error: 'That lead no longer exists.' });
  const activities = await query('SELECT * FROM activities WHERE lead_id = ? AND user_id = ? ORDER BY id DESC', [lead.id, req.user.id]);
  res.json({ lead, activities });
});

api.post('/leads', async (req, res) => {
  const uid = req.user.id;
  const b = req.body || {};
  if (b.place_id !== undefined && b.place_id !== '') {
    if (!validLeadRef(b.place_id)) return res.status(400).json({ error: 'Invalid lead reference ID' });
    const existing = await queryOne('SELECT id FROM leads WHERE user_id = ? AND place_id = ?', [uid, b.place_id]);
    if (existing) return res.json({ id: existing.id, existing: true });

    const sourceType = VALID_SOURCES.includes(b.source_type) ? b.source_type : 'google';
    const sourceLabel = SOURCE_META[sourceType]?.label || 'Google Maps';
    const out = await insertLead(uid, {
      place_id: b.place_id, source_type: sourceType, external_url: str(b.external_url, 500), designation: str(b.designation, 200),
      label: str(b.label, 200), contact_name: str(b.contact_name, 200), phone: str(b.phone, 100), email: str(b.email, 255),
      city: str(b.city, 200), area: str(b.area, 200), business_type: str(b.business_type, 200),
      source: sourceLabel, status: 'New', fetched_at: str(b.fetched_at, 40),
    }, {
      activity: `From ${sourceLabel}: ${str(b.business_type)} in ${[str(b.area), str(b.city)].filter(Boolean).join(', ')}`,
      signals: { website: str(b.website, 500), rating: b.rating, reviews: b.reviews, status: str(b.business_status, 40) },
      allowDuplicate: b.allow_duplicate === true,
    });
    if (out.duplicate) {
      const name = out.existing.label || out.existing.contact_name || `lead #${out.id}`;
      return res.json({ id: out.id, existing: true, duplicate: true, message: `Already in your leads as "${name}" (same phone, email or website).` });
    }
    return res.json({ id: out.id });
  }
  const status = STATUSES.includes(b.status) ? b.status : 'New';
  const sourceType = [...VALID_SOURCES, 'manual'].includes(b.source_type) ? b.source_type : 'manual';
  const data = Object.fromEntries(LEAD_FIELDS.map((f) => [f, str(b[f])]));
  const out = await insertLead(uid, { ...data, source_type: sourceType, status }, { activity: 'Added manually', allowDuplicate: b.allow_duplicate === true });
  if (out.duplicate) {
    const name = out.existing.label || out.existing.contact_name || `lead #${out.id}`;
    return res.status(409).json({ id: out.id, duplicate: true, error: `This looks like a lead you already have: "${name}" (same phone, email or website).` });
  }
  res.json({ id: out.id });
});

api.put('/leads/:id', async (req, res) => {
  const uid = req.user.id;
  const id = Number(req.params.id);
  const old = await queryOne('SELECT status FROM leads WHERE id = ? AND user_id = ?', [id, uid]);
  if (!old) return res.status(404).json({ error: 'That lead no longer exists.' });
  const b = req.body || {};
  const status = STATUSES.includes(b.status) ? b.status : old.status;
  await execute(
    `UPDATE leads SET ${LEAD_FIELDS.map((f) => `${f} = ?`).join(', ')}, status = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
    [...LEAD_FIELDS.map((f) => str(b[f])), status, now(), id, uid]
  );
  await refreshLeadKeys(uid, id);
  if (old.status !== status) {
    await logActivity(uid, id, 'status', `Status set to ${status}`);
    fireWebhook(uid, 'lead.status_changed', { lead_id: id, from: old.status, to: status });
  }
  res.json({ ok: true });
});

api.post('/leads/:id/enrich', async (req, res) => {
  const uid = req.user.id;
  const id = Number(req.params.id);
  const lead = await queryOne('SELECT * FROM leads WHERE id = ? AND user_id = ?', [id, uid]);
  if (!lead) return res.status(404).json({ error: 'That lead no longer exists.' });

  let targetUrl = str(req.body?.url, 500) || lead.external_url;
  if (!targetUrl && lead.source_type === 'google' && lead.place_id) {
    const det = await fetchDetails(uid, req.user._keys?.places, [lead.place_id]).catch((e) => {
      if (e.status === 429) throw e; // a daily limit: say so
      return {};
    });
    targetUrl = det[lead.place_id]?.website || '';
  }
  if (!targetUrl) {
    return res.status(400).json({ error: 'Add a website URL on this lead first so we can search for contact details.' });
  }

  const web = await enrichLeadFromWebsite(targetUrl);
  let email = lead.email || web.email;
  const phone = lead.phone || web.phone;
  let contactName = lead.contact_name;

  const hunterKey = req.user._keys?.hunter || config.hunterApiKey;
  const hunterAllowed = req.user._keys?.hunter
    || !config.hunterApiKey
    || (await consumePlatform(uid, 'hunter').then(() => true, () => false));
  if (!email && hunterKey && hunterAllowed) {
    const h = await enrichLeadFromHunter(targetUrl, hunterKey);
    email = h.email || email;
    contactName = contactName || h.contactName;
  }

  await execute(
    'UPDATE leads SET email = ?, phone = ?, contact_name = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    [email, phone, contactName, now(), id, uid]
  );
  const foundParts = [];
  if (web.email || (email && !lead.email)) foundParts.push(`email ${email}`);
  if (web.phone && !lead.phone) foundParts.push(`phone ${phone}`);
  await refreshLeadKeys(uid, id);
  await logActivity(uid, id, 'enrich', foundParts.length ? `Enriched: ${foundParts.join(', ')}` : 'Checked website — no new public contact found');
  const updated = await queryOne('SELECT * FROM leads WHERE id = ? AND user_id = ?', [id, uid]);
  res.json({ ok: true, lead: updated, found: foundParts });
});

api.delete('/leads/:id', async (req, res) => {
  await execute('DELETE FROM leads WHERE id = ? AND user_id = ?', [Number(req.params.id), req.user.id]);
  res.json({ ok: true });
});

api.post('/leads/:id/status', async (req, res) => {
  const uid = req.user.id;
  const id = Number(req.params.id);
  const status = req.body?.status;
  if (!STATUSES.includes(status)) return res.status(400).json({ error: 'Unknown status' });
  const r = await execute('UPDATE leads SET status = ?, updated_at = ? WHERE id = ? AND user_id = ?', [status, now(), id, uid]);
  if (r.affectedRows) {
    await logActivity(uid, id, 'status', `Status set to ${status}`);
    fireWebhook(uid, 'lead.status_changed', { lead_id: id, to: status });
  }
  res.json({ ok: true });
});

api.post('/leads/bulk-send', async (req, res) => {
  const uid = req.user.id;
  const b = req.body || {};
  const leadIds = Array.isArray(b.leadIds) ? b.leadIds.map(Number).filter((n) => n > 0).slice(0, 100) : [];
  const channels = Array.isArray(b.channels) ? b.channels.filter((c) => c === 'whatsapp' || c === 'email') : [];
  if (!leadIds.length) return res.status(400).json({ error: 'Select at least one lead.' });
  if (!channels.length) return res.status(400).json({ error: 'Select WhatsApp, Email, or both.' });

  const s = await loadSettings(uid);
  const connections = await loadConnections(uid);
  const user = await queryOne('SELECT id, name, company_name, email, booking_link FROM users WHERE id = ?', [uid]);

  if (channels.includes('email') && !smtpReady(s)) {
    return res.status(400).json({ error: 'SMTP is not configured. Connect your email in Settings → WhatsApp & Email (SMTP) first.' });
  }
  const hasWa = connections.some(connectionReady) || whatsappReady(s);
  if (channels.includes('whatsapp') && !hasWa) {
    return res.status(400).json({ error: 'No WhatsApp connection is ready. Connect Cloud API or Personal QR in Settings → WhatsApp & Email (SMTP) first.' });
  }

  const waTpl = b.waTemplateId
    ? await queryOne('SELECT * FROM templates WHERE id = ? AND user_id = ? AND channel = ?', [Number(b.waTemplateId), uid, 'whatsapp'])
    : await queryOne('SELECT * FROM templates WHERE user_id = ? AND channel = ? ORDER BY is_followup, id LIMIT 1', [uid, 'whatsapp']);
  const emTpl = b.emTemplateId
    ? await queryOne('SELECT * FROM templates WHERE id = ? AND user_id = ? AND channel = ?', [Number(b.emTemplateId), uid, 'email'])
    : await queryOne('SELECT * FROM templates WHERE user_id = ? AND channel = ? ORDER BY is_followup, id LIMIT 1', [uid, 'email']);

  const fill = (tplText, lead) => {
    const vals = {
      name: lead.contact_name || lead.label || 'there',
      business: lead.label || lead.business_type || 'your business',
      city: lead.city || '',
      area: lead.area || '',
      personal_line: lead.personal_line || '',
      my_name: user?.name || '',
      company: user?.company_name || '',
      booking_link: user?.booking_link || '',
    };
    let t = tplText || '';
    if (!vals.personal_line) t = t.replace(/\{personal_line\}\n{0,2}/g, '');
    return t.replace(/\{(name|business|city|area|personal_line|my_name|company|booking_link)\}/g, (_, k) => vals[k] ?? '');
  };

  const leads = await query(
    `SELECT * FROM leads WHERE user_id = ? AND id IN (${leadIds.map(() => '?').join(',')})`,
    [uid, ...leadIds]
  );

  let sent = 0;
  let skipped = 0;
  let failed = 0;
  const errors = [];

  for (const lead of leads) {
    if (lead.opted_out) { skipped += 1; continue; }

    for (const ch of channels) {
      if (ch === 'email') {
        if (!lead.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lead.email) || !emTpl) {
          skipped += 1;
          continue;
        }
        try {
          const subject = fill(emTpl.subject, lead).slice(0, 500);
          const body = fill(emTpl.body, lead);
          const providerId = await sendEmail(s, { to: lead.email, subject, text: body });
          const ts = now();
          await execute(
            `INSERT INTO outreach_messages (user_id, lead_id, channel, kind, status, template_id, to_addr, subject, body, scheduled_at, sent_at, provider_id, created_at, updated_at)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            [uid, lead.id, 'email', 'initial', 'sent', emTpl.id, lead.email, subject, body, ts, ts, providerId || '', ts, ts]
          );
          await execute(
            `UPDATE leads SET last_contacted_at = ?, updated_at = ?, status = CASE WHEN status = 'New' THEN 'Messaged' ELSE status END WHERE id = ? AND user_id = ?`,
            [ts, ts, lead.id, uid]
          );
          await logActivity(uid, lead.id, 'email', `Bulk sent email "${emTpl.name}" to ${lead.email}`);
          sent += 1;
        } catch (e) {
          failed += 1;
          errors.push(`LD${lead.id} email: ${e.message}`);
        }
      } else if (ch === 'whatsapp') {
        const phone = normalizePhone(lead.phone);
        if (!phone || !waTpl) {
          skipped += 1;
          continue;
        }
        try {
          const body = fill(waTpl.body, lead);
          const forcedConnId = Number(b.connectionId) || 0;
          const conn = forcedConnId
            ? connections.find((c) => c.id === forcedConnId && connectionReady(c))
            : pickConnectionForLead(connections, lead);
          let providerId = '';
          if (conn) {
            const templateName = conn.cloud_template;
            const params = String(conn.cloud_params || 'name').split(',').map((k) => {
              const map = {
                name: lead.contact_name || lead.label || 'there',
                business: lead.label || lead.business_type || 'your business',
                city: lead.city || '',
                area: lead.area || '',
                personal_line: lead.personal_line || '',
                my_name: user?.name || '',
                company: user?.company_name || '',
              };
              return map[k.trim()] ?? '';
            });
            providerId = await sendViaConnection(conn, phone, { text: body, templateName, params });
          } else {
            providerId = await sendLeadWhatsApp(s, phone, { text: body, templateName: s.wa_cloud_template, params: [lead.contact_name || lead.label || 'there'] });
          }
          const ts = now();
          await execute(
            `INSERT INTO outreach_messages (user_id, lead_id, channel, connection_id, kind, status, template_id, to_addr, subject, body, scheduled_at, sent_at, provider_id, created_at, updated_at)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            [uid, lead.id, 'whatsapp', conn?.id || null, 'initial', 'sent', waTpl.id, phone, '', body, ts, ts, providerId || '', ts, ts]
          );
          await execute(
            `UPDATE leads SET last_contacted_at = ?, updated_at = ?, status = CASE WHEN status = 'New' THEN 'Messaged' ELSE status END WHERE id = ? AND user_id = ?`,
            [ts, ts, lead.id, uid]
          );
          await logActivity(uid, lead.id, 'whatsapp', `Bulk sent WhatsApp "${waTpl.name}" to +${phone}`);
          sent += 1;
        } catch (e) {
          failed += 1;
          errors.push(`LD${lead.id} WhatsApp: ${e.message}`);
        }
      }
    }
  }

  res.json({ ok: true, sent, skipped, failed, error: errors[0] || '' });
});

api.post('/leads/:id/contact', async (req, res) => {
  const uid = req.user.id;
  const id = Number(req.params.id);
  const channel = req.body?.channel === 'email' ? 'email' : 'whatsapp';
  const tpl = await queryOne('SELECT name FROM templates WHERE id = ? AND user_id = ?', [Number(req.body?.template_id) || 0, uid]);
  await execute(
    `UPDATE leads SET last_contacted_at = ?, updated_at = ?,
     status = CASE WHEN status = 'New' THEN 'Messaged' ELSE status END WHERE id = ? AND user_id = ?`,
    [now(), now(), id, uid]
  );
  await logActivity(uid, id, channel, `Opened ${channel === 'email' ? 'email' : 'WhatsApp'}${tpl ? ` with "${tpl.name}"` : ''}`);
  const updated = await queryOne('SELECT status, last_contacted_at FROM leads WHERE id = ? AND user_id = ?', [id, uid]);
  res.json({ ok: true, ...updated });
});

api.post('/leads/:id/followup', async (req, res) => {
  const uid = req.user.id;
  const id = Number(req.params.id);
  const lead = await queryOne('SELECT id FROM leads WHERE id = ? AND user_id = ?', [id, uid]);
  if (!lead) return res.status(404).json({ error: 'That lead no longer exists.' });
  const rawDate = str(req.body?.date, 40);
  const note = str(req.body?.note, 500);
  const nextAt = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? `${rawDate}T09:00:00.000Z` : rawDate;
  await execute(
    'UPDATE leads SET next_followup_at = ?, followup_note = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    [nextAt, nextAt ? note : '', now(), id, uid]
  );
  await logActivity(uid, id, 'followup', nextAt ? `Scheduled follow-up for ${rawDate}${note ? `: ${note}` : ''}` : 'Cleared manual follow-up');
  res.json({ ok: true, next_followup_at: nextAt, followup_note: nextAt ? note : '' });
});

api.post('/leads/:id/notes', async (req, res) => {
  const uid = req.user.id;
  const id = Number(req.params.id);
  const lead = await queryOne('SELECT id FROM leads WHERE id = ? AND user_id = ?', [id, uid]);
  if (!lead) return res.status(404).json({ error: 'That lead no longer exists.' });
  const note = str(req.body?.note);
  if (note) await logActivity(uid, id, 'note', note);
  res.json({ ok: true });
});

// ---------- automation (Auto-Pilot) ----------
api.get('/automation', async (req, res) => {
  const uid = req.user.id;
  let rule = await queryOne('SELECT * FROM automation_rules WHERE user_id = ?', [uid]);
  if (!rule) {
    rule = {
      enabled: 0,
      sources: JSON.stringify(['google', 'indiamart', 'justdial']),
      business_type: req.user.business_type || 'real estate agent',
      city: req.user.target_city || 'Gurgaon',
      area: req.user.target_area || '',
      frequency: 'daily',
      run_time: '08:00',
      areas: '',
      areas_per_run: 3,
      ai_personal_line: 0,
      max_per_run: 20,
      auto_enrich: 1,
      last_run_at: null,
      next_run_at: null,
    };
  }
  let sources = [];
  try { sources = JSON.parse(rule.sources || '[]'); } catch { sources = ['google']; }
  const runs = await query('SELECT * FROM automation_runs WHERE user_id = ? ORDER BY id DESC LIMIT 15', [uid]);
  const since7d = new Date(Date.now() - 7 * 86400 * 1000).toISOString();
  const [discRow, sentRow, repRow, wonRow, disc7Row, sent7Row, rep7Row, won7Row] = await Promise.all([
    queryOne('SELECT COUNT(*) AS c FROM leads WHERE user_id = ?', [uid]),
    queryOne("SELECT COUNT(*) AS c FROM outreach_messages WHERE user_id = ? AND status = 'sent'", [uid]),
    queryOne("SELECT COUNT(*) AS c FROM leads WHERE user_id = ? AND status IN ('replied', 'demo', 'trial', 'won')", [uid]),
    queryOne("SELECT COUNT(*) AS c FROM leads WHERE user_id = ? AND status = 'won'", [uid]),
    queryOne('SELECT COUNT(*) AS c FROM leads WHERE user_id = ? AND created_at >= ?', [uid, since7d]),
    queryOne("SELECT COUNT(*) AS c FROM outreach_messages WHERE user_id = ? AND status = 'sent' AND created_at >= ?", [uid, since7d]),
    queryOne("SELECT COUNT(*) AS c FROM leads WHERE user_id = ? AND status IN ('replied', 'demo', 'trial', 'won') AND updated_at >= ?", [uid, since7d]),
    queryOne("SELECT COUNT(*) AS c FROM leads WHERE user_id = ? AND status = 'won' AND updated_at >= ?", [uid, since7d]),
  ]);
  const stats = {
    discovered: Number(discRow?.c || 0),
    messagesSent: Number(sentRow?.c || 0),
    replies: Number(repRow?.c || 0),
    won: Number(wonRow?.c || 0),
    discovered7d: Number(disc7Row?.c || 0),
    messagesSent7d: Number(sent7Row?.c || 0),
    replies7d: Number(rep7Row?.c || 0),
    won7d: Number(won7Row?.c || 0),
  };
  const os = await loadSettings(uid);
  const send = {
    from: os.window_start, until: os.window_end, enabled: Boolean(os.enabled), review: Boolean(os.review_mode),
    whatsapp: Boolean(os.whatsapp_enabled), email: Boolean(os.email_enabled),
  };
  res.json({ send, google: await googleUsage(uid), rule: { ...rule, run_times: parseTimes(rule.run_times, rule.run_time), google_manual_limit: rule.google_manual_limit ?? null, areas: rule.areas || '', enabled: Boolean(rule.enabled), auto_enrich: Boolean(rule.auto_enrich), ai_personal_line: Boolean(rule.ai_personal_line), sources }, runs, stats });
});

api.put('/automation', async (req, res) => {
  const uid = req.user.id;
  const b = req.body || {};
  const sources = Array.isArray(b.sources) ? b.sources.filter((s) => VALID_SOURCES.includes(s)) : ['google'];
  if (!sources.length) return res.status(400).json({ error: 'Select at least one lead source.' });
  const frequency = ['daily', 'every_3_days', 'weekly'].includes(b.frequency) ? b.frequency : 'daily';
  const maxPerRun = Math.min(50, Math.max(1, parseInt(b.max_per_run, 10) || 20));
  const enabled = b.enabled ? 1 : 0;
  const autoEnrich = b.auto_enrich ? 1 : 0;
  const businessType = str(b.business_type, 200) || req.user.business_type;
  const city = str(b.city, 200) || req.user.target_city;
  const area = str(b.area, 200);
  const times = parseTimes(b.run_times, b.run_time);
  const manualLimit = b.google_manual_limit === null || b.google_manual_limit === undefined || b.google_manual_limit === ''
    ? null : Math.min(1000, Math.max(0, parseInt(b.google_manual_limit, 10) || 0));
  const send = b.send && validHm(b.send.from) && validHm(b.send.until) ? b.send : null;
  if (send && send.until <= send.from) return res.status(400).json({ error: 'Sending must stop after it starts.' });
  const areas = parseAreas(b.areas).join('\n');
  const areasPerRun = Math.min(10, Math.max(1, parseInt(b.areas_per_run, 10) || 3));
  const aiLine = b.ai_personal_line ? 1 : 0;
  const ts = now();

  const existing = await queryOne('SELECT enabled, frequency, run_time, run_times, next_run_at FROM automation_rules WHERE user_id = ?', [uid]);
  // Saving other settings must not bring the next run forward.
  const sameSchedule = existing?.enabled && existing.frequency === frequency && existing.next_run_at > ts
    && parseTimes(existing.run_times, existing.run_time).join() === times.join();
  const nextAt = !enabled ? null : sameSchedule ? existing.next_run_at : nextRunIso(frequency, times, await tenantTimezone(uid));
  if (existing) {
    await execute(
      `UPDATE automation_rules SET enabled=?, sources=?, business_type=?, city=?, area=?, frequency=?, run_time=?, run_times=?, google_manual_limit=?, areas=?, areas_per_run=?, ai_personal_line=?, max_per_run=?, auto_enrich=?, next_run_at=?, updated_at=? WHERE user_id=?`,
      [enabled, JSON.stringify(sources), businessType, city, area, frequency, times[0], times.join(','), manualLimit, areas, areasPerRun, aiLine, maxPerRun, autoEnrich, nextAt, ts, uid]
    );
  } else {
    await execute(
      `INSERT INTO automation_rules (user_id, enabled, sources, business_type, city, area, frequency, run_time, run_times, google_manual_limit, areas, areas_per_run, ai_personal_line, max_per_run, auto_enrich, next_run_at, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [uid, enabled, JSON.stringify(sources), businessType, city, area, frequency, times[0], times.join(','), manualLimit, areas, areasPerRun, aiLine, maxPerRun, autoEnrich, nextAt, ts, ts]
    );
  }
  if (send) {
    await execute(
      `INSERT INTO outreach_settings (user_id, window_start, window_end, created_at, updated_at) VALUES (?,?,?,?,?)
       ON DUPLICATE KEY UPDATE window_start = VALUES(window_start), window_end = VALUES(window_end), updated_at = VALUES(updated_at)`,
      [uid, send.from, send.until, ts, ts]
    );
  }
  res.json({ ok: true });
});

api.post('/automation/run', async (req, res) => {
  try {
    const result = await runAutomationForUser(req.user.id, { manual: true });
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---------- outreach (automatic email + WhatsApp) ----------
registerOutreachRoutes(api);

// ---------- templates ----------
api.get('/templates', async (req, res) => {
  const templates = await query(
    `SELECT t.*,
       (SELECT COUNT(*) FROM outreach_messages m WHERE m.template_id = t.id AND m.user_id = t.user_id AND m.status = 'sent') AS used_count
     FROM templates t WHERE t.user_id = ? ORDER BY t.channel DESC, t.is_followup, t.id`,
    [req.user.id]
  );
  res.json({ templates });
});

function templateRow(b) {
  return [
    str(b.name, 200) || 'Untitled',
    b.channel === 'email' ? 'email' : 'whatsapp',
    str(b.subject, 500),
    str(b.body, 10000),
    b.is_followup ? 1 : 0,
    b.active === undefined ? 1 : (b.active ? 1 : 0),
  ];
}
api.post('/templates', async (req, res) => {
  const row = templateRow(req.body || {});
  if (!row[3]) return res.status(400).json({ error: 'A template needs some text.' });
  const r = await execute('INSERT INTO templates (user_id, name, channel, subject, body, is_followup, active) VALUES (?,?,?,?,?,?,?)', [req.user.id, ...row]);
  res.json({ id: Number(r.insertId) });
});
api.put('/templates/:id', async (req, res) => {
  const row = templateRow(req.body || {});
  if (!row[3]) return res.status(400).json({ error: 'A template needs some text.' });
  await execute('UPDATE templates SET name=?, channel=?, subject=?, body=?, is_followup=?, active=? WHERE id=? AND user_id=?', [...row, Number(req.params.id), req.user.id]);
  res.json({ ok: true });
});
api.delete('/templates/:id', async (req, res) => {
  await execute('DELETE FROM templates WHERE id = ? AND user_id = ?', [Number(req.params.id), req.user.id]);
  res.json({ ok: true });
});

// ---------- CSV export ----------
api.get('/export.csv', async (req, res) => {
  const { where, args } = await filters(req);
  const rows = await query(`SELECT * FROM leads WHERE ${where.join(' AND ')} ORDER BY id`, args);
  const cols = ['label', 'contact_name', 'designation', 'phone', 'email', 'city', 'area', 'business_type', 'source_type', 'status', 'listings',
    'personal_line', 'notes', 'source', 'external_url', 'score', 'flags', 'email_status', 'last_contacted_at', 'replied_at', 'created_at', 'place_id', 'google_maps_link'];
  const cell = (v) => {
    let s = v == null ? '' : String(v);
    const isPhone = /^\+?[0-9 ()-]+$/.test(s);
    if (!isPhone && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [cols.join(',')];
  for (const r of rows) {
    r.google_maps_link = r.source_type === 'google' && r.place_id ? `https://www.google.com/maps/place/?q=place_id:${r.place_id}` : '';
    lines.push(cols.map((c) => cell(r[c])).join(','));
  }
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="leads-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send('\uFEFF' + lines.join('\r\n') + '\r\n');
});

app.use('/api', api);
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// ---------- React app ----------
if (config.production) {
  const dist = path.join(ROOT, 'client', 'dist');
  if (!fs.existsSync(path.join(dist, 'index.html'))) {
    console.error('client/dist is missing. Run "npm run build" first.');
    process.exit(1);
  }
  app.use(express.static(dist, { index: false, maxAge: '1h' }));
  app.get('/{*any}', (req, res) => res.sendFile(path.join(dist, 'index.html')));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({ configFile: path.join(ROOT, 'vite.config.js'), server: { middlewareMode: true }, appType: 'spa' });
  app.use(vite.middlewares);
}

app.use((err, req, res, next) => {
  if (err.status === 429) return res.status(429).json({ error: err.message });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

startScheduler();
backfillLeadKeys().catch((e) => console.error('Lead backfill failed:', e.message));
query("SELECT user_id, session_key FROM whatsapp_connections WHERE mode = 'personal' AND enabled = 1 AND session_key <> ''")
  .then((rows) => resumePersonalSessions(rows.map((r) => ({ sessionKey: r.session_key, userId: r.user_id }))))
  .catch((e) => console.error('Could not resume WhatsApp sessions:', e.message));

app.listen(config.port, config.host, () => {
  console.log(`Lead Finder SaaS Portal running at http://${config.host}:${config.port}`);
});
