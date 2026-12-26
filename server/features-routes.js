import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { config, STATUSES } from './config.js';
import { query, queryOne, execute, now } from './db.js';
import { hashPassword, verifyPassword } from './auth.js';
import { insertLead, fireWebhook } from './leads-core.js';
import { writePersonalLine } from './ai.js';
import { VALID_SOURCES } from './sources.js';

const str = (v, max = 5000) => (typeof v === 'string' ? v.trim().slice(0, max) : (typeof v === 'number' ? String(v) : ''));
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

// ---------- password reset (no login needed) ----------
let platformMailer = null;
function mailer() {
  const s = config.platformSmtp;
  if (!s.host || !s.from) return null;
  platformMailer ||= nodemailer.createTransport({
    host: s.host, port: s.port, secure: s.secure,
    auth: s.user ? { user: s.user, pass: s.pass } : undefined,
  });
  return platformMailer;
}

const resetTries = new Map();
function tooManyResets(ip) {
  const t = resetTries.get(ip);
  if (!t || t.until < Date.now()) {
    resetTries.set(ip, { count: 1, until: Date.now() + 3600 * 1000 });
    return false;
  }
  t.count += 1;
  return t.count > 5;
}

export function registerPublicRoutes(api) {
  api.post('/forgot', async (req, res) => {
    const email = str(req.body?.email, 255).toLowerCase();
    if (tooManyResets(req.ip)) return res.status(429).json({ error: 'Too many requests. Try again in an hour.' });
    const m = mailer();
    if (!m) return res.status(503).json({ error: 'Password reset by email is not set up on this server yet. Ask the administrator.' });
    const ok = { ok: true, message: 'If an account exists for that email, a reset link is on its way. It works for 1 hour.' };
    if (!validEmail(email)) return res.json(ok);
    const user = await queryOne('SELECT id, name FROM users WHERE email = ?', [email]);
    if (!user) return res.json(ok);
    const token = crypto.randomBytes(32).toString('hex');
    await execute('DELETE FROM password_resets WHERE user_id = ? OR expires_at < ?', [user.id, Date.now()]);
    await execute('INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?,?,?)', [sha256(token), user.id, Date.now() + 3600 * 1000]);
    const base = config.publicUrl || `${req.protocol}://${req.get('host')}`;
    const link = `${base}/#/reset?token=${token}`;
    try {
      await m.sendMail({
        from: config.platformSmtp.from,
        to: email,
        subject: 'Reset your Lead Finder password',
        text: `Hi ${user.name},\n\nSomeone (hopefully you) asked to reset your Lead Finder password. Open this link within 1 hour to choose a new one:\n\n${link}\n\nIf you didn't ask for this, ignore this email; your password stays the same.`,
      });
    } catch (e) {
      console.error('Password reset email failed:', e.message);
      return res.status(502).json({ error: 'Could not send the email right now. Try again later.' });
    }
    res.json(ok);
  });

  api.post('/reset', async (req, res) => {
    const token = str(req.body?.token, 200);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length < 8) return res.status(400).json({ error: 'Choose a password of at least 8 characters.' });
    const row = token ? await queryOne('SELECT * FROM password_resets WHERE token_hash = ?', [sha256(token)]) : null;
    if (!row || row.used || row.expires_at < Date.now()) {
      return res.status(400).json({ error: 'This reset link has expired or was already used. Ask for a new one.' });
    }
    await execute('UPDATE users SET password_hash = ? WHERE id = ?', [hashPassword(password), row.user_id]);
    await execute('UPDATE password_resets SET used = 1 WHERE token_hash = ?', [row.token_hash]);
    await execute('DELETE FROM sessions WHERE user_id = ?', [row.user_id]);
    res.json({ ok: true, message: 'Password changed. Log in with your new password.' });
  });
}

// ---------- logged-in routes ----------
function isAdmin(user) {
  return config.adminEmails.includes(String(user?.email || '').toLowerCase());
}

export function registerFeatureRoutes(api) {
  // ---- account extras ----
  api.put('/settings/extras', async (req, res) => {
    const b = req.body || {};
    const booking = str(b.booking_link, 500);
    if (booking && !/^https?:\/\//i.test(booking)) return res.status(400).json({ error: 'The booking link must start with https://' });
    const hook = str(b.webhook_url, 500);
    if (hook && !/^https:\/\//i.test(hook)) return res.status(400).json({ error: 'The webhook URL must start with https://' });
    const cur = await queryOne('SELECT webhook_secret FROM users WHERE id = ?', [req.user.id]);
    const secret = hook ? (cur?.webhook_secret || crypto.randomBytes(24).toString('hex')) : '';
    await execute('UPDATE users SET booking_link = ?, ai_pitch = ?, webhook_url = ?, webhook_secret = ? WHERE id = ?',
      [booking, str(b.ai_pitch, 1000), hook, secret, req.user.id]);
    res.json({ ok: true });
  });

  api.get('/settings/extras', async (req, res) => {
    const u = await queryOne('SELECT booking_link, ai_pitch, webhook_url, webhook_secret FROM users WHERE id = ?', [req.user.id]);
    res.json({ booking_link: u.booking_link, ai_pitch: u.ai_pitch || '', webhook_url: u.webhook_url, webhook_secret: u.webhook_secret });
  });

  api.post('/settings/webhook/test', async (req, res) => {
    const u = await queryOne('SELECT webhook_url FROM users WHERE id = ?', [req.user.id]);
    if (!u?.webhook_url) return res.status(400).json({ error: 'Save a webhook URL first.' });
    await fireWebhook(req.user.id, 'test', { message: 'Webhook test from Lead Finder' });
    res.json({ ok: true, message: 'Test event sent. Check your endpoint (failures are logged on the server).' });
  });

  api.post('/settings/password', async (req, res) => {
    const cur = typeof req.body?.current === 'string' ? req.body.current : '';
    const next = typeof req.body?.password === 'string' ? req.body.password : '';
    if (next.length < 8) return res.status(400).json({ error: 'Choose a new password of at least 8 characters.' });
    const u = await queryOne('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
    if (!verifyPassword(cur, u.password_hash)) return res.status(400).json({ error: 'Your current password is not right.' });
    await execute('UPDATE users SET password_hash = ? WHERE id = ?', [hashPassword(next), req.user.id]);
    res.json({ ok: true, message: 'Password changed.' });
  });

  // ---- AI personal lines ----
  api.post('/leads/:id/ai-line', async (req, res) => {
    try {
      const line = await writePersonalLine(req.user.id, Number(req.params.id));
      res.json({ ok: true, line });
    } catch (e) {
      res.status(e.status || 400).json({ error: e.message });
    }
  });

  api.post('/leads/ai-lines', async (req, res) => {
    const limit = Math.min(20, Math.max(1, parseInt(req.body?.limit, 10) || 10));
    const rows = await query(
      "SELECT id FROM leads WHERE user_id = ? AND status = 'New' AND personal_line = '' AND opted_out = 0 ORDER BY score DESC, id DESC LIMIT ?",
      [req.user.id, limit]
    );
    let done = 0;
    for (const r of rows) {
      try {
        await writePersonalLine(req.user.id, r.id, { onlyIfEmpty: true });
        done += 1;
      } catch (e) {
        return res.status(done ? 200 : 400).json({ ok: done > 0, done, error: e.message });
      }
    }
    res.json({ ok: true, done, message: rows.length ? `Wrote personal lines for ${done} new leads.` : 'Every new lead already has a personal line.' });
  });

  // ---- CSV import ----
  api.post('/leads/import', async (req, res) => {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows.slice(0, 2000) : [];
    if (!rows.length) return res.status(400).json({ error: 'No rows to import.' });
    const defaults = { city: str(req.body?.city, 200), business_type: str(req.body?.business_type, 200) };
    let created = 0;
    let duplicates = 0;
    let skipped = 0;
    for (const r of rows) {
      const lead = {
        label: str(r.label || r.business || r.company, 200),
        contact_name: str(r.contact_name, 200),
        phone: str(r.phone, 100),
        email: str(r.email, 255).toLowerCase(),
        city: str(r.city, 200) || defaults.city,
        area: str(r.area, 200),
        business_type: str(r.business_type, 200) || defaults.business_type,
        designation: str(r.designation, 200),
        external_url: /^https?:\/\//i.test(str(r.website, 500)) ? str(r.website, 500) : '',
        notes: str(r.notes, 2000),
        personal_line: str(r.personal_line, 500),
        source: 'CSV import',
        source_type: 'manual',
        status: STATUSES.includes(r.status) ? r.status : 'New',
      };
      if (!lead.label && !lead.contact_name && !lead.phone && !lead.email) { skipped += 1; continue; }
      if (lead.email && !validEmail(lead.email)) lead.email = '';
      const out = await insertLead(req.user.id, lead, { activity: 'Imported from CSV', signals: { website: lead.external_url } });
      if (out.duplicate) duplicates += 1;
      else created += 1;
    }
    res.json({ ok: true, created, duplicates, skipped });
  });

  // ---- pipeline board ----
  api.get('/pipeline', async (req, res) => {
    const uid = req.user.id;
    const counts = await query('SELECT status, COUNT(*) AS n FROM leads WHERE user_id = ? GROUP BY status', [uid]);
    const columns = [];
    for (const status of STATUSES) {
      const leads = await query(
        `SELECT id, place_id, label, contact_name, city, area, source_type, score, flags, phone, email, last_contacted_at, replied_at, updated_at
         FROM leads WHERE user_id = ? AND status = ? ORDER BY updated_at DESC LIMIT 60`,
        [uid, status]
      );
      columns.push({ status, total: Number(counts.find((c) => c.status === status)?.n || 0), leads });
    }
    res.json({ columns });
  });

  // ---- analytics ----
  api.get('/analytics', async (req, res) => {
    const uid = req.user.id;
    const days = Math.min(365, Math.max(7, parseInt(req.query.days, 10) || 30));
    const since = new Date(Date.now() - days * 86400000).toISOString();

    const funnelRow = await queryOne(
      `SELECT COUNT(*) AS found,
         SUM(last_contacted_at IS NOT NULL) AS contacted,
         SUM(replied_at IS NOT NULL OR status IN ('Replied','Demo booked','Trial','Paid')) AS replied,
         SUM(status IN ('Demo booked','Trial','Paid')) AS meetings,
         SUM(status = 'Paid') AS won
       FROM leads WHERE user_id = ? AND created_at >= ?`,
      [uid, since]
    );
    const funnel = Object.fromEntries(Object.entries(funnelRow || {}).map(([k, v]) => [k, Number(v || 0)]));

    const bySource = (await query(
      `SELECT source_type,
         COUNT(*) AS found,
         SUM(last_contacted_at IS NOT NULL) AS contacted,
         SUM(replied_at IS NOT NULL OR status IN ('Replied','Demo booked','Trial','Paid')) AS replied,
         SUM(status = 'Paid') AS won,
         ROUND(AVG(score)) AS avg_score
       FROM leads WHERE user_id = ? AND created_at >= ?
       GROUP BY source_type ORDER BY found DESC`,
      [uid, since]
    )).map((r) => ({ ...r, found: Number(r.found), contacted: Number(r.contacted || 0), replied: Number(r.replied || 0), won: Number(r.won || 0), avg_score: Number(r.avg_score || 0) }));

    // Reply rate per template: a send counts as replied if the lead replied after it was sent.
    const byTemplate = (await query(
      `SELECT m.template_id, m.channel, m.kind, COALESCE(t.name, 'Deleted template') AS name,
         COUNT(*) AS sent,
         SUM(l.replied_at IS NOT NULL AND l.replied_at >= m.sent_at) AS replied
       FROM outreach_messages m
       JOIN leads l ON l.id = m.lead_id
       LEFT JOIN templates t ON t.id = m.template_id
       WHERE m.user_id = ? AND m.status = 'sent' AND m.sent_at >= ?
       GROUP BY m.template_id, m.channel, m.kind, t.name ORDER BY sent DESC`,
      [uid, since]
    )).map((r) => ({ ...r, sent: Number(r.sent), replied: Number(r.replied || 0) }));

    const byChannel = (await query(
      `SELECT channel, status, COUNT(*) AS n FROM outreach_messages
       WHERE user_id = ? AND created_at >= ? GROUP BY channel, status`,
      [uid, since]
    )).map((r) => ({ ...r, n: Number(r.n) }));

    const daily = (await query(
      `SELECT LEFT(sent_at, 10) AS day, channel, COUNT(*) AS n FROM outreach_messages
       WHERE user_id = ? AND status = 'sent' AND sent_at >= ? GROUP BY day, channel ORDER BY day`,
      [uid, new Date(Date.now() - 14 * 86400000).toISOString()]
    )).map((r) => ({ ...r, n: Number(r.n) }));

    const byFlag = await query(
      `SELECT
         SUM(FIND_IN_SET('no_website', flags) > 0) AS no_website,
         SUM(FIND_IN_SET('low_rating', flags) > 0) AS low_rating,
         SUM(FIND_IN_SET('few_reviews', flags) > 0) AS few_reviews
       FROM leads WHERE user_id = ? AND created_at >= ?`,
      [uid, since]
    );

    const leadTrend = (await query(
      `SELECT LEFT(created_at, 10) AS day,
         COUNT(*) AS found,
         SUM(last_contacted_at IS NOT NULL) AS contacted,
         SUM(replied_at IS NOT NULL OR status IN ('Replied','Demo booked','Trial','Paid')) AS replied,
         SUM(status IN ('Demo booked','Trial','Paid')) AS meetings,
         SUM(status = 'Paid') AS won
       FROM leads WHERE user_id = ? AND created_at >= ?
       GROUP BY day ORDER BY day`,
      [uid, since]
    )).map((r) => ({
      day: r.day,
      found: Number(r.found || 0),
      contacted: Number(r.contacted || 0),
      replied: Number(r.replied || 0),
      meetings: Number(r.meetings || 0),
      won: Number(r.won || 0),
    }));

    res.json({ days, funnel, bySource, byTemplate, byChannel, daily, leadTrend, flags: byFlag[0] });
  });

  // ---- platform admin ----
  api.get('/admin/overview', async (req, res) => {
    if (!isAdmin(req.user)) return res.status(403).json({ error: 'Admins only.' });
    const since30 = new Date(Date.now() - 30 * 86400000).toISOString();
    const today = new Date().toISOString().slice(0, 10);
    const tenants = await query(
      `SELECT u.id, u.name, u.email, u.company_name, u.industry, u.created_at,
         (SELECT COUNT(*) FROM leads l WHERE l.user_id = u.id) AS leads,
         (SELECT COUNT(*) FROM leads l WHERE l.user_id = u.id AND l.created_at >= ?) AS leads_30d,
         (SELECT COUNT(*) FROM outreach_messages m WHERE m.user_id = u.id AND m.status = 'sent' AND m.sent_at >= ?) AS sent_30d,
         (SELECT COUNT(*) FROM leads l WHERE l.user_id = u.id AND l.replied_at >= ?) AS replies_30d,
         (SELECT MAX(created_at) FROM activities a WHERE a.user_id = u.id) AS last_active,
         (SELECT enabled FROM outreach_settings o WHERE o.user_id = u.id) AS outreach_on,
         (SELECT GROUP_CONCAT(DISTINCT c.mode) FROM whatsapp_connections c WHERE c.user_id = u.id AND c.enabled = 1) AS wa_mode,
         (SELECT enabled FROM automation_rules r WHERE r.user_id = u.id) AS autopilot_on,
         (u.places_api_key IS NOT NULL AND u.places_api_key <> '') AS own_places_key
       FROM users u ORDER BY u.id DESC LIMIT 500`,
      [since30, since30, since30]
    );
    const usage = await query('SELECT user_id, kind, count FROM usage_daily WHERE day = ?', [today]);
    const totals = await queryOne(
      `SELECT (SELECT COUNT(*) FROM users) AS tenants,
              (SELECT COUNT(*) FROM users WHERE created_at >= ?) AS new_30d,
              (SELECT COUNT(*) FROM leads) AS leads,
              (SELECT COUNT(*) FROM outreach_messages WHERE status = 'sent' AND sent_at >= ?) AS sent_30d`,
      [since30, since30]
    );
    res.json({
      totals: Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, Number(v || 0)])),
      tenants: tenants.map((t) => ({
        ...t,
        leads: Number(t.leads), leads_30d: Number(t.leads_30d), sent_30d: Number(t.sent_30d), replies_30d: Number(t.replies_30d),
        usage_today: Object.fromEntries(usage.filter((u) => u.user_id === t.id).map((u) => [u.kind, Number(u.count)])),
      })),
      limits: config.platformLimits,
    });
  });
}

export { isAdmin, VALID_SOURCES };
