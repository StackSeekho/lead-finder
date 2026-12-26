import crypto from 'node:crypto';
import express from 'express';
import { config } from './config.js';
import { encryptSecret, maskSecret } from './crypto.js';
import { query, queryOne, execute, now } from './db.js';
import { validTimezone, validHm } from './tz.js';
import { smtpReady, verifySmtp, sendEmail, verifyImap } from './mailer.js';
import {
  normalizePhone, verifyCloud, sendOwnerWhatsApp, ownerSettings, startPersonal, stopPersonal, personalStatus,
  validCloudSignature, handleCloudWebhook, whatsappReady, connectionReady,
} from './whatsapp.js';
import {
  LIMITS, whatsappCapacity, loadSettings, loadConnections, buildQueue, approveMessages, dailyStats, checkEmailReplies, sendSummary, suppress,
} from './outreach.js';

const str = (v, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const int = (v, d, min, max) => Math.min(max, Math.max(min, Number.isFinite(parseInt(v, 10)) ? parseInt(v, 10) : d));
const bit = (v) => (v ? 1 : 0);
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

function webhookUrl(req, userId) {
  const base = config.publicUrl || `${req.protocol}://${req.get('host')}`;
  return `${base}/webhooks/whatsapp/${userId}`;
}

function publicSettings(s, req) {
  const {
    smtp_pass, imap_pass, wa_cloud_token, wa_cloud_app_secret,
    smtpPass, imapPass, waCloudToken, waCloudAppSecret, ...rest
  } = s;
  return {
    ...rest,
    smtp_pass_set: Boolean(smtpPass),
    imap_pass_set: Boolean(imapPass),
    wa_cloud_token_preview: maskSecret(waCloudToken),
    wa_cloud_app_secret_set: Boolean(waCloudAppSecret),
    webhook_url: webhookUrl(req, s.user_id),
    limits: LIMITS,
  };
}

function publicConnection(c, req) {
  const { cloud_token, cloud_app_secret, cloudToken, cloudAppSecret, ...rest } = c;
  return {
    ...rest,
    enabled: Boolean(c.enabled),
    is_default: Boolean(c.is_default),
    cloud_token_preview: maskSecret(cloudToken),
    cloud_app_secret_set: Boolean(cloudAppSecret),
    webhook_url: webhookUrl(req, c.user_id),
    personal: c.mode === 'personal' ? personalStatus(c.session_key || `conn-${c.id}`) : null,
    ready: connectionReady(c),
  };
}

/** Routes behind login. */
export function registerOutreachRoutes(api) {
  api.get('/outreach', async (req, res) => {
    const s = await loadSettings(req.user.id);
    const conns = await loadConnections(req.user.id);
    const templates = await query('SELECT id, name, channel, is_followup FROM templates WHERE user_id = ? ORDER BY channel, is_followup, id', [req.user.id]);
    res.json({
      settings: publicSettings(s, req),
      connections: conns.map((c) => publicConnection(c, req)),
      templates,
      stats: await dailyStats(req.user.id, s),
      whatsapp: s.wa_mode === 'personal' ? personalStatus(req.user.id) : null,
      ready: { email: smtpReady(s), whatsapp: conns.some(connectionReady) || whatsappReady(s) },
    });
  });

  api.put('/outreach', async (req, res) => {
    const uid = req.user.id;
    const b = req.body || {};
    const cur = await loadSettings(uid);
    const waMode = ['none', 'cloud', 'personal'].includes(b.wa_mode) ? b.wa_mode : cur.wa_mode;
    const tz = validTimezone(str(b.timezone, 60)) ? str(b.timezone, 60) : cur.timezone;
    const windowStart = validHm(b.window_start) ? b.window_start : cur.window_start;
    const windowEnd = validHm(b.window_end) ? b.window_end : cur.window_end;
    if (windowEnd <= windowStart) return res.status(400).json({ error: 'The sending window must end after it starts.' });
    const fromEmail = str(b.from_email, 255).toLowerCase();
    if (fromEmail && !validEmail(fromEmail)) return res.status(400).json({ error: 'Enter a valid "From" email address.' });
    const notifyPhone = str(b.notify_phone, 30);
    if (notifyPhone && !normalizePhone(notifyPhone)) return res.status(400).json({ error: 'Enter your WhatsApp number with country code, e.g. +91 98xxxxxxxx.' });
    const tplId = async (v, channel) => {
      const id = parseInt(v, 10);
      if (!id) return null;
      const t = await queryOne('SELECT id FROM templates WHERE id = ? AND user_id = ? AND channel = ?', [id, uid, channel]);
      return t ? id : null;
    };

    // Count every enabled number, connected or not, so saving while a phone is offline keeps the limit.
    const waCapacity = whatsappCapacity((await loadConnections(uid)).filter((c) => c.enabled), waMode) || LIMITS.whatsapp.personal;

    // Secrets: keep the saved value unless a new one is typed, or the clear flag is sent.
    const secret = (field, plainKey, current) => {
      if (b[`clear_${field}`]) return '';
      const v = str(b[field], 2000);
      return v ? encryptSecret(v) : (current || '');
    };

    const row = {
      enabled: bit(b.enabled),
      review_mode: bit(b.review_mode),
      timezone: tz,
      window_start: windowStart,
      window_end: windowEnd,
      email_enabled: bit(b.email_enabled),
      email_daily_limit: int(b.email_daily_limit, 40, 1, LIMITS.email),
      email_template_id: await tplId(b.email_template_id, 'email'),
      email_followup_template_id: await tplId(b.email_followup_template_id, 'email'),
      whatsapp_enabled: bit(b.whatsapp_enabled),
      whatsapp_daily_limit: int(b.whatsapp_daily_limit, 20, 1, waCapacity),
      whatsapp_template_id: await tplId(b.whatsapp_template_id, 'whatsapp'),
      whatsapp_followup_template_id: await tplId(b.whatsapp_followup_template_id, 'whatsapp'),
      followup_enabled: bit(b.followup_enabled),
      followup_after_days: int(b.followup_after_days, 3, 1, 30),
      notify_phone: notifyPhone,
      notify_daily_summary: bit(b.notify_daily_summary),
      notify_replies: bit(b.notify_replies),
      smtp_host: str(b.smtp_host, 255),
      smtp_port: int(b.smtp_port, 587, 1, 65535),
      smtp_secure: bit(b.smtp_secure),
      smtp_user: str(b.smtp_user, 255),
      smtp_pass: secret('smtp_pass', 'smtpPass', cur.smtp_pass),
      from_name: str(b.from_name, 200),
      from_email: fromEmail,
      imap_enabled: bit(b.imap_enabled),
      imap_host: str(b.imap_host, 255),
      imap_port: int(b.imap_port, 993, 1, 65535),
      imap_secure: bit(b.imap_secure),
      imap_user: str(b.imap_user, 255),
      imap_pass: secret('imap_pass', 'imapPass', cur.imap_pass),
      wa_mode: waMode,
      wa_cloud_phone_id: str(b.wa_cloud_phone_id, 60).replace(/\D/g, ''),
      wa_cloud_token: secret('wa_cloud_token', 'waCloudToken', cur.wa_cloud_token),
      wa_cloud_app_secret: secret('wa_cloud_app_secret', 'waCloudAppSecret', cur.wa_cloud_app_secret),
      wa_cloud_verify_token: cur.wa_cloud_verify_token || crypto.randomBytes(16).toString('hex'),
      wa_cloud_template: str(b.wa_cloud_template, 200),
      wa_cloud_followup_template: str(b.wa_cloud_followup_template, 200),
      wa_cloud_notify_template: str(b.wa_cloud_notify_template, 200),
      wa_cloud_lang: str(b.wa_cloud_lang, 20) || 'en',
      wa_cloud_params: str(b.wa_cloud_params, 200).replace(/[^a-z_,\s]/gi, ''),
      updated_at: now(),
    };
    // A new IMAP server or account means starting the reply check from the current inbox again.
    if (row.imap_host !== cur.imap_host || row.imap_user !== cur.imap_user) {
      row.imap_uidvalidity = '';
      row.imap_last_uid = 0;
    }

    const cols = Object.keys(row);
    if (cur.exists) {
      await execute(`UPDATE outreach_settings SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE user_id = ?`, [...cols.map((c) => row[c]), uid]);
    } else {
      await execute(
        `INSERT INTO outreach_settings (user_id, ${cols.join(', ')}, created_at) VALUES (?, ${cols.map(() => '?').join(', ')}, ?)`,
        [uid, ...cols.map((c) => row[c]), now()]
      );
    }
    if (cur.wa_mode === 'personal' && waMode !== 'personal') await stopPersonal(uid);
    res.json({ ok: true });
  });

  // ---- tests ----
  api.post('/outreach/test-email', async (req, res) => {
    const s = await loadSettings(req.user.id);
    if (!smtpReady(s)) return res.status(400).json({ error: 'Save your SMTP server and From address first.' });
    try {
      await verifySmtp(s);
      await sendEmail(s, {
        to: req.user.email,
        subject: 'Lead Finder: SMTP test',
        text: `This is a test email from Lead Finder.\n\nIf you can read this, automatic emails will be sent from ${s.from_email}.`,
      });
      res.json({ ok: true, message: `SMTP works. A test email was sent to ${req.user.email}.` });
    } catch (e) {
      res.status(400).json({ error: `SMTP test failed: ${e.message}` });
    }
  });

  api.post('/outreach/test-imap', async (req, res) => {
    const s = await loadSettings(req.user.id);
    if (!s.imap_host || !s.imap_user || !s.imapPass) return res.status(400).json({ error: 'Save your IMAP server, username and password first.' });
    try {
      await verifyImap(s);
      if (s.imap_enabled) await checkEmailReplies(req.user.id);
      res.json({ ok: true, message: 'IMAP works. Replies to your emails will be detected automatically.' });
    } catch (e) {
      res.status(400).json({ error: `IMAP test failed: ${e.message}` });
    }
  });

  api.post('/outreach/test-whatsapp', async (req, res) => {
    const s = await loadSettings(req.user.id);
    const phone = normalizePhone(s.notify_phone);
    if (!phone) return res.status(400).json({ error: 'Save your own WhatsApp number (for notifications) first.' });
    try {
      let label = '';
      if (s.wa_mode === 'cloud') label = await verifyCloud(s);
      else if (s.wa_mode !== 'personal') return res.status(400).json({ error: 'Choose a WhatsApp mode first.' });
      await sendOwnerWhatsApp(s, phone, 'Lead Finder: WhatsApp test. Notifications will arrive here.');
      res.json({ ok: true, message: `Test message sent to +${phone}${label ? ` from ${label}` : ''}.` });
    } catch (e) {
      res.status(400).json({ error: `WhatsApp test failed: ${e.message}` });
    }
  });

  api.post('/outreach/test-summary', async (req, res) => {
    try {
      const via = await sendSummary(req.user.id);
      if (!via) {
        const s = await loadSettings(req.user.id);
        return res.status(400).json({
          error: normalizePhone(s.notify_phone)
            ? 'No WhatsApp number is connected right now, and email is not set up. Connect one in Settings → WhatsApp & Email.'
            : 'Enter your WhatsApp number under Notifications & Alerts, or set up email in Settings → WhatsApp & Email.',
        });
      }
      res.json({ ok: true, message: `Today's report was sent by ${via}.` });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // ---- multi-connection WhatsApp management ----
  api.get('/outreach/connections', async (req, res) => {
    const conns = await loadConnections(req.user.id);
    res.json({ connections: conns.map((c) => publicConnection(c, req)) });
  });

  api.post('/outreach/connections', async (req, res) => {
    const uid = req.user.id;
    const b = req.body || {};
    const mode = ['cloud', 'personal'].includes(b.mode) ? b.mode : 'personal';
    const label = str(b.label, 120) || (mode === 'cloud' ? 'Cloud API Number' : 'Personal WhatsApp');
    const dailyLimit = int(b.daily_limit, mode === 'cloud' ? 50 : 20, 1, LIMITS.whatsapp[mode]);
    const ts = now();

    const ins = await execute(
      `INSERT INTO whatsapp_connections (user_id, label, mode, enabled, is_default, cities, industries, daily_limit, session_key, cloud_phone_id, cloud_token, cloud_app_secret, cloud_verify_token, cloud_template, cloud_followup_template, cloud_notify_template, cloud_lang, cloud_params, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        uid,
        label,
        mode,
        b.enabled === false ? 0 : 1,
        bit(b.is_default),
        str(b.cities, 1000),
        str(b.industries, 1000),
        dailyLimit,
        '',
        mode === 'cloud' ? str(b.cloud_phone_id, 60).replace(/\D/g, '') : '',
        mode === 'cloud' && str(b.cloud_token, 2000) ? encryptSecret(str(b.cloud_token, 2000)) : '',
        mode === 'cloud' && str(b.cloud_app_secret, 2000) ? encryptSecret(str(b.cloud_app_secret, 2000)) : '',
        crypto.randomBytes(16).toString('hex'),
        str(b.cloud_template, 200),
        str(b.cloud_followup_template, 200),
        str(b.cloud_notify_template, 200),
        str(b.cloud_lang, 20) || 'en',
        str(b.cloud_params, 200).replace(/[^a-z_,\s]/gi, '') || 'name',
        ts,
        ts,
      ]
    );
    const id = Number(ins.insertId);
    if (mode === 'personal') {
      await execute('UPDATE whatsapp_connections SET session_key = ? WHERE id = ?', [`conn-${id}`, id]);
    }
    const conns = await loadConnections(uid);
    const created = conns.find((c) => c.id === id);
    res.json({ connection: publicConnection(created, req) });
  });

  api.put('/outreach/connections/:id', async (req, res) => {
    const uid = req.user.id;
    const id = Number(req.params.id);
    const cur = await queryOne('SELECT * FROM whatsapp_connections WHERE id = ? AND user_id = ?', [id, uid]);
    if (!cur) return res.status(404).json({ error: 'Connection not found.' });
    const b = req.body || {};
    const dailyLimit = int(b.daily_limit, cur.daily_limit, 1, LIMITS.whatsapp[cur.mode] || 30);
    const cloudToken = b.clear_cloud_token ? '' : (str(b.cloud_token, 2000) ? encryptSecret(str(b.cloud_token, 2000)) : cur.cloud_token);
    const cloudSecret = b.clear_cloud_app_secret ? '' : (str(b.cloud_app_secret, 2000) ? encryptSecret(str(b.cloud_app_secret, 2000)) : cur.cloud_app_secret);

    await execute(
      `UPDATE whatsapp_connections SET label=?, enabled=?, is_default=?, cities=?, industries=?, daily_limit=?,
       cloud_phone_id=?, cloud_token=?, cloud_app_secret=?, cloud_template=?, cloud_followup_template=?,
       cloud_notify_template=?, cloud_lang=?, cloud_params=?, updated_at=? WHERE id=? AND user_id=?`,
      [
        str(b.label, 120) || cur.label,
        bit(b.enabled),
        bit(b.is_default),
        str(b.cities, 1000),
        str(b.industries, 1000),
        dailyLimit,
        cur.mode === 'cloud' ? str(b.cloud_phone_id, 60).replace(/\D/g, '') : '',
        cloudToken,
        cloudSecret,
        str(b.cloud_template, 200),
        str(b.cloud_followup_template, 200),
        str(b.cloud_notify_template, 200),
        str(b.cloud_lang, 20) || 'en',
        str(b.cloud_params, 200).replace(/[^a-z_,\s]/gi, '') || 'name',
        now(),
        id,
        uid,
      ]
    );
    const conns = await loadConnections(uid);
    res.json({ connection: publicConnection(conns.find((c) => c.id === id), req) });
  });

  api.delete('/outreach/connections/:id', async (req, res) => {
    const uid = req.user.id;
    const id = Number(req.params.id);
    const cur = await queryOne('SELECT * FROM whatsapp_connections WHERE id = ? AND user_id = ?', [id, uid]);
    if (!cur) return res.status(404).json({ error: 'Connection not found.' });
    if (cur.mode === 'personal' && cur.session_key) {
      await stopPersonal(cur.session_key, { logout: true }).catch(() => {});
    }
    await execute('DELETE FROM whatsapp_connections WHERE id = ? AND user_id = ?', [id, uid]);
    res.json({ ok: true });
  });

  api.post('/outreach/connections/:id/connect', async (req, res) => {
    const cur = await queryOne('SELECT * FROM whatsapp_connections WHERE id = ? AND user_id = ?', [Number(req.params.id), req.user.id]);
    if (!cur || cur.mode !== 'personal') return res.status(404).json({ error: 'Personal WhatsApp connection not found.' });
    const key = cur.session_key || `conn-${cur.id}`;
    try {
      res.json(await startPersonal(key, req.user.id));
    } catch (e) {
      res.status(500).json({ error: `Could not start WhatsApp: ${e.message}` });
    }
  });

  api.get('/outreach/connections/:id/status', async (req, res) => {
    const cur = await queryOne('SELECT * FROM whatsapp_connections WHERE id = ? AND user_id = ?', [Number(req.params.id), req.user.id]);
    if (!cur || cur.mode !== 'personal') return res.status(404).json({ error: 'Personal WhatsApp connection not found.' });
    const st = personalStatus(cur.session_key || `conn-${cur.id}`);
    if (st.me && st.me !== cur.phone_number) {
      await execute('UPDATE whatsapp_connections SET phone_number = ? WHERE id = ?', [st.me, cur.id]).catch(() => {});
    }
    res.json(st);
  });

  api.post('/outreach/connections/:id/logout', async (req, res) => {
    const cur = await queryOne('SELECT * FROM whatsapp_connections WHERE id = ? AND user_id = ?', [Number(req.params.id), req.user.id]);
    if (!cur || cur.mode !== 'personal') return res.status(404).json({ error: 'Personal WhatsApp connection not found.' });
    const key = cur.session_key || `conn-${cur.id}`;
    await stopPersonal(key, { logout: true });
    await execute("UPDATE whatsapp_connections SET phone_number = '' WHERE id = ?", [cur.id]);
    res.json(personalStatus(key));
  });

  api.post('/outreach/connections/:id/test', async (req, res) => {
    const s = await loadSettings(req.user.id);
    const phone = normalizePhone(s.notify_phone);
    if (!phone) return res.status(400).json({ error: 'Set your notification WhatsApp number in Outreach → Notifications first.' });
    const conns = await loadConnections(req.user.id);
    const conn = conns.find((c) => c.id === Number(req.params.id));
    if (!conn) return res.status(404).json({ error: 'Connection not found.' });
    try {
      let label = conn.label;
      if (conn.mode === 'cloud') {
        label = await verifyCloud({ wa_cloud_phone_id: conn.cloud_phone_id, waCloudToken: conn.cloudToken });
      }
      await sendOwnerWhatsApp(ownerSettings(conn), phone, `Lead Finder: test from "${conn.label}".`);
      res.json({ ok: true, message: `Test message sent to +${phone} via ${label}.` });
    } catch (e) {
      res.status(400).json({ error: `Test failed: ${e.message}` });
    }
  });

  // ---- personal WhatsApp linking ----
  api.post('/outreach/whatsapp/connect', async (req, res) => {
    const s = await loadSettings(req.user.id);
    if (s.wa_mode !== 'personal') return res.status(400).json({ error: 'Choose "Personal WhatsApp" and save first.' });
    try {
      res.json(await startPersonal(req.user.id));
    } catch (e) {
      res.status(500).json({ error: `Could not start WhatsApp: ${e.message}` });
    }
  });

  api.get('/outreach/whatsapp/status', async (req, res) => {
    res.json(personalStatus(req.user.id));
  });

  api.post('/outreach/whatsapp/logout', async (req, res) => {
    await stopPersonal(req.user.id, { logout: true });
    res.json({ ok: true, ...personalStatus(req.user.id) });
  });

  // ---- queue ----
  api.post('/outreach/queue-now', async (req, res) => {
    try {
      const out = await buildQueue(req.user.id, { force: true });
      res.json({ ok: true, ...out });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  api.get('/outreach/messages', async (req, res) => {
    const status = ['pending_review', 'queued', 'sent', 'failed', 'skipped', 'cancelled'].includes(req.query.status) ? req.query.status : '';
    const rows = await query(
      `SELECT m.id, m.lead_id, m.channel, m.kind, m.status, m.to_addr, m.subject, m.body, m.scheduled_at, m.sent_at, m.error,
              l.label, l.contact_name, l.city
       FROM outreach_messages m JOIN leads l ON l.id = m.lead_id
       WHERE m.user_id = ? ${status ? 'AND m.status = ?' : ''}
       ORDER BY ${status === 'sent' ? 'm.sent_at DESC' : 'm.scheduled_at DESC'} LIMIT 200`,
      status ? [req.user.id, status] : [req.user.id]
    );
    const counts = await query('SELECT status, COUNT(*) AS n FROM outreach_messages WHERE user_id = ? GROUP BY status', [req.user.id]);
    res.json({ messages: rows, counts: Object.fromEntries(counts.map((c) => [c.status, Number(c.n)])) });
  });

  api.post('/outreach/messages/approve', async (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Boolean).slice(0, 1000) : null;
    const n = await approveMessages(req.user.id, ids);
    res.json({ ok: true, approved: n });
  });

  api.put('/outreach/messages/:id', async (req, res) => {
    const r = await execute(
      "UPDATE outreach_messages SET subject = ?, body = ?, updated_at = ? WHERE id = ? AND user_id = ? AND status IN ('pending_review','queued')",
      [str(req.body?.subject, 500), str(req.body?.body, 10000), now(), Number(req.params.id), req.user.id]
    );
    if (!r.affectedRows) return res.status(400).json({ error: 'Only messages that are not sent yet can be edited.' });
    res.json({ ok: true });
  });

  api.post('/outreach/messages/cancel', async (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Boolean).slice(0, 1000) : [];
    const all = req.body?.all === true;
    if (!ids.length && !all) return res.status(400).json({ error: 'Nothing selected.' });
    const r = await execute(
      `UPDATE outreach_messages SET status = 'cancelled', error = 'Cancelled by you', updated_at = ?
       WHERE user_id = ? AND status IN ('pending_review','queued') ${all ? '' : `AND id IN (${ids.map(() => '?').join(',')})`}`,
      [now(), req.user.id, ...(all ? [] : ids)]
    );
    res.json({ ok: true, cancelled: r.affectedRows });
  });

  // ---- do-not-contact list ----
  api.get('/outreach/suppression', async (req, res) => {
    res.json({ items: await query('SELECT id, value, reason, created_at FROM suppression_list WHERE user_id = ? ORDER BY id DESC LIMIT 500', [req.user.id]) });
  });
  api.post('/outreach/suppression', async (req, res) => {
    const raw = str(req.body?.value, 255);
    const value = validEmail(raw) ? raw.toLowerCase() : normalizePhone(raw);
    if (!value) return res.status(400).json({ error: 'Enter an email address or a phone number with country code.' });
    await suppress(req.user.id, value, 'Added by you');
    res.json({ ok: true });
  });
  api.delete('/outreach/suppression/:id', async (req, res) => {
    await execute('DELETE FROM suppression_list WHERE id = ? AND user_id = ?', [Number(req.params.id), req.user.id]);
    res.json({ ok: true });
  });
}

/** Public webhook for Meta's WhatsApp Cloud API (no login: Meta calls it). */
export function registerWebhooks(app) {
  const router = express.Router();

  router.get('/whatsapp/:uid', async (req, res) => {
    const uid = Number(req.params.uid);
    // Each Cloud number has its own verify token; the old single-number settings may have one too.
    const rows = uid ? await query(
      `SELECT cloud_verify_token AS t FROM whatsapp_connections WHERE user_id = ? AND mode = 'cloud'
       UNION SELECT wa_cloud_verify_token FROM outreach_settings WHERE user_id = ?`, [uid, uid]) : [];
    const token = Buffer.from(String(req.query['hub.verify_token'] || ''));
    const known = rows.map((r) => Buffer.from(r.t || '')).some((t) => t.length > 0 && t.length === token.length && crypto.timingSafeEqual(t, token));
    if (req.query['hub.mode'] === 'subscribe' && known) {
      return res.type('text/plain').send(String(req.query['hub.challenge'] || ''));
    }
    res.sendStatus(403);
  });

  router.post('/whatsapp/:uid', express.raw({ type: 'application/json', limit: '1mb' }), async (req, res) => {
    const uid = Number(req.params.uid);
    const s = uid ? await loadSettings(uid) : null;
    const secrets = uid ? (await loadConnections(uid)).filter((c) => c.mode === 'cloud' && c.enabled).map((c) => c.cloudAppSecret) : [];
    if (s?.wa_mode === 'cloud') secrets.push(s.waCloudAppSecret);
    if (!secrets.length) return res.sendStatus(404);
    if (!secrets.some((x) => validCloudSignature(x, req.body, req.get('X-Hub-Signature-256')))) return res.sendStatus(401);
    res.sendStatus(200); // answer Meta quickly, then process
    try {
      await handleCloudWebhook(uid, JSON.parse(req.body.toString('utf8')));
    } catch (e) {
      console.error('WhatsApp webhook error for user', uid, e.message);
    }
  });

  app.use('/webhooks', router);
}
