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
import { nextRunIso, runAutomationForUser, startScheduler } from './scheduler.js';
import {
  getSessionUser, startSession, endSession, hashPassword, verifyPassword,
  requireAuth, requireAppHeader, tooManyFailures, recordFailure,
} from './auth.js';

const app = express();
app.set('trust proxy', 'loopback');
app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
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
  validPlaceId(id) || /^(DEMO_)?(indiamart|tradeindia|linkedin|justdial|sulekha|apollo)_[A-Za-z0-9_-]{1,64}$/.test(id);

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
  res.json({
    loggedIn: !!safeUser,
    user: safeUser,
    integrations: safeUser?.integrations || null,
    demo: !hasPlaces && !hasSerper,
    hasPlaces,
    hasSerper,
    settings: userSettings(safeUser),
    statuses: STATUSES,
    cities: INDIAN_CITIES,
    industries: INDUSTRIES,
    businessTypes: ALL_BUSINESS_TYPES,
    sources: SOURCE_META,
  });
});

api.post('/signup', async (req, res) => {
  const b = req.body || {};
  const name = str(b.name, 120);
  const email = str(b.email, 255).toLowerCase();
  const password = typeof b.password === 'string' ? b.password : '';
  const companyName = str(b.company_name, 200);
  const industryObj = INDUSTRIES.find((i) => i.id === b.industry) || INDUSTRIES[0];
  const businessType = str(b.business_type, 200) || industryObj.defaultType;
  const targetCity = str(b.target_city, 200) || config.defaultCity;
  const targetArea = str(b.target_area, 200);

  if (!name) return res.status(400).json({ error: 'Please enter your name.' });
  if (!validEmail(email)) return res.status(400).json({ error: 'Please enter a valid work email.' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });

  const existing = await queryOne('SELECT id FROM users WHERE email = ?', [email]);
  if (existing) return res.status(409).json({ error: 'An account with this email already exists.' });

  const passwordHash = hashPassword(password);
  const r = await execute(
    `INSERT INTO users (name, email, password_hash, company_name, industry, business_type, target_city, target_area, followup_days, auto_load_details, page_size, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [name, email, passwordHash, companyName, industryObj.id, businessType, targetCity, targetArea, 2, 1, 25, now()]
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
  const user = email ? await queryOne('SELECT id, password_hash FROM users WHERE email = ?', [email]) : null;
  if (user && verifyPassword(password, user.password_hash)) {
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

api.use(requireAuth);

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

  await execute(
    `UPDATE users SET name=?, company_name=?, industry=?, business_type=?, target_city=?, target_area=?,
     followup_days=?, auto_load_details=?, page_size=? WHERE id=?`,
    [name, companyName, industryObj.id, businessType, targetCity, targetArea, followupDays, autoLoadDetails, pageSize, req.user.id]
  );
  res.json({ ok: true });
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
    res.status(400).json({ error: 'Unknown provider.' });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---------- dashboard ----------
api.get('/dashboard', async (req, res) => {
  const uid = req.user.id;
  const cutoff = new Date(Date.now() - (req.user.followup_days ?? 2) * 86400000).toISOString();
  const [summary] = await query(
    `SELECT
       COUNT(*) AS total,
       SUM(status = 'New') AS new_count,
       SUM(status = 'Messaged') AS messaged_count,
       SUM(status IN ('Demo booked', 'Trial', 'Paid')) AS active_count,
       SUM(status = 'Paid') AS won_count,
       SUM(status = 'Messaged' AND last_contacted_at IS NOT NULL AND last_contacted_at <= ?) AS followups_due
     FROM leads WHERE user_id = ?`,
    [cutoff, uid]
  );
  const bySource = await query(
    `SELECT source_type, COUNT(*) AS count FROM leads WHERE user_id = ? GROUP BY source_type`,
    [uid]
  );
  const byStatus = await query(
    `SELECT status, COUNT(*) AS count FROM leads WHERE user_id = ? GROUP BY status`,
    [uid]
  );
  const recent = await query(
    `SELECT id, label, contact_name, city, area, source_type, status, updated_at
     FROM leads WHERE user_id = ? ORDER BY updated_at DESC LIMIT 6`,
    [uid]
  );
  res.json({ summary, bySource, byStatus, recent });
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

api.get('/search', async (req, res) => {
  const source = VALID_SOURCES.includes(q(req, 'source')) ? q(req, 'source') : 'google';
  const type = q(req, 'type');
  const city = q(req, 'city');
  const area = q(req, 'area');
  if (!type || !city) return res.status(400).json({ error: 'Pick a business type and a city.' });
  try {
    const result = await searchSource({
      source,
      type,
      city,
      area,
      token: str(req.query.token, 4000) || null,
      keys: req.user._keys,
    });
    const saved = await savedMapFor(req.user.id, result.places);
    const createdAt = now();
    const ins = await execute(
      `INSERT INTO search_runs (user_id, source, business_type, city, area, query_text, demo, next_token, result_count, results_json, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [
        req.user.id,
        source,
        type,
        city,
        area,
        result.query,
        result.demo ? 1 : 0,
        result.next || '',
        result.places.length,
        JSON.stringify(result.places),
        createdAt,
      ]
    );
    res.json({
      ...result,
      runId: Number(ins.insertId),
      createdAt,
      saved,
      portalLinks: directPortalLinks({ type, city, area }),
    });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

api.get('/searches', async (req, res) => {
  const runs = await query(
    `SELECT id, source, business_type, city, area, query_text, demo, result_count, created_at
     FROM search_runs WHERE user_id = ? ORDER BY id DESC LIMIT 20`,
    [req.user.id]
  );
  res.json({ searches: runs });
});

api.get('/searches/:id', async (req, res) => {
  const run = await queryOne('SELECT * FROM search_runs WHERE id = ? AND user_id = ?', [Number(req.params.id), req.user.id]);
  if (!run) return res.status(404).json({ error: 'Saved search not found.' });
  let placesList = [];
  try {
    placesList = JSON.parse(run.results_json || '[]');
  } catch {
    placesList = [];
  }
  const saved = await savedMapFor(req.user.id, placesList);
  res.json({
    runId: run.id,
    createdAt: run.created_at,
    source: run.source,
    type: run.business_type,
    city: run.city,
    area: run.area,
    query: run.query_text,
    demo: Boolean(run.demo),
    next: run.next_token || null,
    places: placesList,
    saved,
    portalLinks: directPortalLinks({ type: run.business_type, city: run.city, area: run.area }),
  });
});

api.delete('/searches/:id', async (req, res) => {
  await execute('DELETE FROM search_runs WHERE id = ? AND user_id = ?', [Number(req.params.id), req.user.id]);
  res.json({ ok: true });
});

api.post('/searches/:id/enrich', async (req, res) => {
  const uid = req.user.id;
  const runId = Number(req.params.id);
  const run = await queryOne('SELECT * FROM search_runs WHERE id = ? AND user_id = ?', [runId, uid]);
  if (!run) return res.status(404).json({ error: 'Saved search not found.' });

  let placesList = [];
  try {
    placesList = JSON.parse(run.results_json || '[]');
  } catch {
    placesList = [];
  }

  const hunterKey = req.user._keys?.hunter || config.hunterApiKey;
  let enrichedCount = 0;

  await Promise.allSettled(
    placesList.map(async (p) => {
      if (!p.website || (p.email && p.phone)) return;
      const web = await enrichLeadFromWebsite(p.website);
      let email = p.email || web.email;
      const phone = p.phone || web.phone;
      if (!email && hunterKey) {
        const h = await enrichLeadFromHunter(p.website, hunterKey);
        email = h.email || email;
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

// Live Google details for saved Google leads.
api.get('/details', async (req, res) => {
  const limit = req.user.page_size || config.pageSize;
  const ids = String(req.query.ids || '').split(',').slice(0, limit);
  const places = new Places(req.user._keys?.places || config.placesApiKey);
  try {
    res.json({ places: await places.details(ids) });
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
});

// ---------- leads ----------
const LEAD_FIELDS = ['label', 'contact_name', 'phone', 'email', 'city', 'area', 'business_type', 'designation', 'external_url', 'listings', 'personal_line', 'notes', 'source'];

function filters(req) {
  const where = ['user_id = ?'];
  const args = [req.user.id];
  if (q(req, 'city')) { where.push('city = ?'); args.push(q(req, 'city')); }
  if (STATUSES.includes(q(req, 'status'))) { where.push('status = ?'); args.push(q(req, 'status')); }
  if ([...VALID_SOURCES, 'manual'].includes(q(req, 'source_type'))) {
    where.push('source_type = ?');
    args.push(q(req, 'source_type'));
  }
  if (q(req, 'q')) {
    where.push('(label LIKE ? OR contact_name LIKE ? OR area LIKE ? OR notes LIKE ? OR phone LIKE ? OR email LIKE ? OR business_type LIKE ?)');
    args.push(...Array(7).fill(`%${q(req, 'q')}%`));
  }
  return { where, args };
}

api.get('/leads', async (req, res) => {
  const uid = req.user.id;
  const pageSize = req.user.page_size || config.pageSize;
  const followupDays = req.user.followup_days ?? config.followupDays;
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  let where, args, order;
  if (req.query.mode === 'followups') {
    const cutoff = new Date(Date.now() - followupDays * 86400000).toISOString();
    where = ['user_id = ?', "status = 'Messaged'", 'last_contacted_at IS NOT NULL', 'last_contacted_at <= ?'];
    args = [uid, cutoff];
    if (q(req, 'city')) { where.push('city = ?'); args.push(q(req, 'city')); }
    order = 'last_contacted_at ASC';
  } else {
    ({ where, args } = filters(req));
    order = 'updated_at DESC';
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
  res.json({ leads, total, page, pageSize, cities });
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
    const r = await execute(
      `INSERT INTO leads (user_id, place_id, source_type, external_url, designation, label, contact_name, phone, email, city, area, business_type, listings, personal_line, notes, source, status, fetched_at, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        uid, b.place_id, sourceType, str(b.external_url, 500), str(b.designation, 200),
        str(b.label, 200), str(b.contact_name, 200), str(b.phone, 100), str(b.email, 255),
        str(b.city, 200), str(b.area, 200), str(b.business_type, 200),
        '', '', '', sourceLabel, 'New', str(b.fetched_at, 40) || now(), now(), now(),
      ]
    );
    const id = Number(r.insertId);
    await logActivity(uid, id, 'saved', `From ${sourceLabel}: ${str(b.business_type)} in ${[str(b.area), str(b.city)].filter(Boolean).join(', ')}`);
    return res.json({ id });
  }
  const status = STATUSES.includes(b.status) ? b.status : 'New';
  const sourceType = [...VALID_SOURCES, 'manual'].includes(b.source_type) ? b.source_type : 'manual';
  const r = await execute(
    `INSERT INTO leads (user_id, source_type, ${LEAD_FIELDS.join(', ')}, status, created_at, updated_at)
     VALUES (?,?,${LEAD_FIELDS.map(() => '?').join(',')},?,?,?)`,
    [uid, sourceType, ...LEAD_FIELDS.map((f) => str(b[f])), status, now(), now()]
  );
  const id = Number(r.insertId);
  await logActivity(uid, id, 'saved', 'Added manually');
  res.json({ id });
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
  if (old.status !== status) await logActivity(uid, id, 'status', `Status set to ${status}`);
  res.json({ ok: true });
});

api.post('/leads/:id/enrich', async (req, res) => {
  const uid = req.user.id;
  const id = Number(req.params.id);
  const lead = await queryOne('SELECT * FROM leads WHERE id = ? AND user_id = ?', [id, uid]);
  if (!lead) return res.status(404).json({ error: 'That lead no longer exists.' });

  let targetUrl = str(req.body?.url, 500) || lead.external_url;
  if (!targetUrl && lead.source_type === 'google' && lead.place_id) {
    const places = new Places(req.user._keys?.places || config.placesApiKey);
    if (!places.demo) {
      const det = await places.details([lead.place_id]).catch(() => ({}));
      targetUrl = det[lead.place_id]?.website || '';
    }
  }
  if (!targetUrl) {
    return res.status(400).json({ error: 'Add a website URL on this lead first so we can search for contact details.' });
  }

  const web = await enrichLeadFromWebsite(targetUrl);
  let email = lead.email || web.email;
  const phone = lead.phone || web.phone;
  let contactName = lead.contact_name;

  const hunterKey = req.user._keys?.hunter || config.hunterApiKey;
  if (!email && hunterKey) {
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
  if (r.affectedRows) await logActivity(uid, id, 'status', `Status set to ${status}`);
  res.json({ ok: true });
});

api.post('/leads/:id/contact', async (req, res) => {
  const uid = req.user.id;
  const id = Number(req.params.id);
  const channel = req.body?.channel === 'email' ? 'email' : 'whatsapp';
  const tpl = await queryOne('SELECT name FROM templates WHERE id = ? AND user_id = ?', [Number(req.body?.template_id), uid]);
  await execute(
    `UPDATE leads SET last_contacted_at = ?, updated_at = ?,
     status = CASE WHEN status = 'New' THEN 'Messaged' ELSE status END WHERE id = ? AND user_id = ?`,
    [now(), now(), id, uid]
  );
  await logActivity(uid, id, channel, `Opened ${channel === 'email' ? 'email' : 'WhatsApp'}${tpl ? ` with "${tpl.name}"` : ''}`);
  const updated = await queryOne('SELECT status, last_contacted_at FROM leads WHERE id = ? AND user_id = ?', [id, uid]);
  res.json({ ok: true, ...updated });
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
      max_per_run: 20,
      auto_enrich: 1,
      last_run_at: null,
      next_run_at: null,
    };
  }
  let sources = [];
  try { sources = JSON.parse(rule.sources || '[]'); } catch { sources = ['google']; }
  const runs = await query('SELECT * FROM automation_runs WHERE user_id = ? ORDER BY id DESC LIMIT 15', [uid]);
  res.json({ rule: { ...rule, enabled: Boolean(rule.enabled), auto_enrich: Boolean(rule.auto_enrich), sources }, runs });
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
  const ts = now();
  const nextAt = enabled ? nextRunIso(frequency) : null;

  const existing = await queryOne('SELECT id FROM automation_rules WHERE user_id = ?', [uid]);
  if (existing) {
    await execute(
      `UPDATE automation_rules SET enabled=?, sources=?, business_type=?, city=?, area=?, frequency=?, max_per_run=?, auto_enrich=?, next_run_at=?, updated_at=? WHERE user_id=?`,
      [enabled, JSON.stringify(sources), businessType, city, area, frequency, maxPerRun, autoEnrich, nextAt, ts, uid]
    );
  } else {
    await execute(
      `INSERT INTO automation_rules (user_id, enabled, sources, business_type, city, area, frequency, max_per_run, auto_enrich, next_run_at, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [uid, enabled, JSON.stringify(sources), businessType, city, area, frequency, maxPerRun, autoEnrich, nextAt, ts, ts]
    );
  }
  res.json({ ok: true });
});

api.post('/automation/run', async (req, res) => {
  try {
    const result = await runAutomationForUser(req.user.id);
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---------- templates ----------
api.get('/templates', async (req, res) => {
  res.json({ templates: await query('SELECT * FROM templates WHERE user_id = ? ORDER BY channel DESC, is_followup, id', [req.user.id]) });
});

function templateRow(b) {
  return [str(b.name, 200) || 'Untitled', b.channel === 'email' ? 'email' : 'whatsapp', str(b.subject, 500), str(b.body, 10000), b.is_followup ? 1 : 0];
}
api.post('/templates', async (req, res) => {
  const row = templateRow(req.body || {});
  if (!row[3]) return res.status(400).json({ error: 'A template needs some text.' });
  const r = await execute('INSERT INTO templates (user_id, name, channel, subject, body, is_followup) VALUES (?,?,?,?,?,?)', [req.user.id, ...row]);
  res.json({ id: Number(r.insertId) });
});
api.put('/templates/:id', async (req, res) => {
  const row = templateRow(req.body || {});
  if (!row[3]) return res.status(400).json({ error: 'A template needs some text.' });
  await execute('UPDATE templates SET name=?, channel=?, subject=?, body=?, is_followup=? WHERE id=? AND user_id=?', [...row, Number(req.params.id), req.user.id]);
  res.json({ ok: true });
});
api.delete('/templates/:id', async (req, res) => {
  await execute('DELETE FROM templates WHERE id = ? AND user_id = ?', [Number(req.params.id), req.user.id]);
  res.json({ ok: true });
});

// ---------- CSV export ----------
api.get('/export.csv', async (req, res) => {
  const { where, args } = filters(req);
  const rows = await query(`SELECT * FROM leads WHERE ${where.join(' AND ')} ORDER BY id`, args);
  const cols = ['label', 'contact_name', 'designation', 'phone', 'email', 'city', 'area', 'business_type', 'source_type', 'status', 'listings',
    'personal_line', 'notes', 'source', 'external_url', 'last_contacted_at', 'created_at', 'place_id', 'google_maps_link'];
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
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

startScheduler();

app.listen(config.port, config.host, () => {
  console.log(`Lead Finder SaaS Portal running at http://${config.host}:${config.port}`);
});
