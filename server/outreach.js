// Automatic outreach: each day build a queue of emails and WhatsApp messages for new leads,
// send them spread out over the tenant's sending window, detect replies, and notify the owner.
import { decryptSecret } from './crypto.js';
import { query, queryOne, execute, now, logActivity } from './db.js';
import { localNow, zonedToUtc, validTimezone } from './tz.js';
import { checkEmail, fireWebhook } from './leads-core.js';
import { smtpReady, sendEmail, imapReady, fetchNewMail } from './mailer.js';
import {
  normalizePhone, whatsappReady, sendLeadWhatsApp, sendOwnerWhatsApp, ownerSettings, setIncomingHandler, setDeliveryHandler,
  connectionReady, pickConnectionForLead, sendViaConnection,
} from './whatsapp.js';
import { saveInboxMessage, isOutreachMessage, setDelivery, messageTime } from './inbox.js';

export const LIMITS = {
  email: 200,
  whatsapp: { cloud: 1000, personal: 30, none: 0 },
};

const STOP_RE = /^\s*(stop|unsubscribe|remove me|not interested|don'?t (message|contact|email))\b/i;

// ---------- settings ----------
export const DEFAULT_SETTINGS = {
  enabled: 0, review_mode: 1, timezone: 'Asia/Kolkata', window_start: '10:00', window_end: '13:00',
  email_enabled: 0, email_daily_limit: 40, email_template_id: null, email_followup_template_id: null,
  whatsapp_enabled: 0, whatsapp_daily_limit: 20, whatsapp_template_id: null, whatsapp_followup_template_id: null,
  followup_enabled: 1, followup_after_days: 3,
  notify_phone: '', notify_daily_summary: 1, notify_replies: 1,
  smtp_host: '', smtp_port: 587, smtp_secure: 0, smtp_user: '', smtp_pass: '', from_name: '', from_email: '',
  imap_enabled: 0, imap_host: '', imap_port: 993, imap_secure: 1, imap_user: '', imap_pass: '',
  imap_uidvalidity: '', imap_last_uid: 0, imap_checked_at: null, imap_error: '',
  wa_mode: 'none', wa_cloud_phone_id: '', wa_cloud_token: '', wa_cloud_app_secret: '', wa_cloud_verify_token: '',
  wa_cloud_template: '', wa_cloud_followup_template: '', wa_cloud_notify_template: '', wa_cloud_lang: 'en',
  wa_cloud_params: 'name', last_queue_date: '', last_summary_date: '',
};

export async function loadConnections(userId) {
  let rows = await query('SELECT * FROM whatsapp_connections WHERE user_id = ? ORDER BY is_default DESC, id ASC', [userId]);
  if (!rows.length) {
    const legacy = await queryOne('SELECT * FROM outreach_settings WHERE user_id = ?', [userId]);
    if (legacy && legacy.wa_mode && legacy.wa_mode !== 'none') {
      const ts = now();
      const ins = await execute(
        `INSERT INTO whatsapp_connections (user_id, label, mode, enabled, is_default, cities, industries, daily_limit, session_key, cloud_phone_id, cloud_token, cloud_app_secret, cloud_verify_token, cloud_template, cloud_followup_template, cloud_notify_template, cloud_lang, cloud_params, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          userId,
          legacy.wa_mode === 'cloud' ? 'Default Cloud API' : 'Default Personal WhatsApp',
          legacy.wa_mode,
          1,
          1,
          '',
          '',
          legacy.whatsapp_daily_limit || 20,
          legacy.wa_mode === 'personal' ? `user-${userId}` : '',
          legacy.wa_cloud_phone_id || '',
          legacy.wa_cloud_token || '',
          legacy.wa_cloud_app_secret || '',
          legacy.wa_cloud_verify_token || '',
          legacy.wa_cloud_template || '',
          legacy.wa_cloud_followup_template || '',
          legacy.wa_cloud_notify_template || '',
          legacy.wa_cloud_lang || 'en',
          legacy.wa_cloud_params || 'name',
          ts,
          ts,
        ]
      );
      if (legacy.wa_mode === 'cloud' || Number(ins.insertId)) {
        rows = await query('SELECT * FROM whatsapp_connections WHERE user_id = ? ORDER BY is_default DESC, id ASC', [userId]);
      }
    }
  }
  return rows.map((r) => ({
    ...r,
    cloudToken: decryptSecret(r.cloud_token),
    cloudAppSecret: decryptSecret(r.cloud_app_secret),
  }));
}

/** Settings row with decrypted secrets attached as smtpPass, imapPass, waCloudToken, waCloudAppSecret. */
export async function loadSettings(userId) {
  const row = await queryOne('SELECT * FROM outreach_settings WHERE user_id = ?', [userId]);
  const s = { ...DEFAULT_SETTINGS, ...(row || {}), user_id: Number(userId), exists: Boolean(row) };
  s.smtpPass = decryptSecret(s.smtp_pass);
  s.imapPass = decryptSecret(s.imap_pass);
  s.waCloudToken = decryptSecret(s.wa_cloud_token);
  s.waCloudAppSecret = decryptSecret(s.wa_cloud_app_secret);
  if (!validTimezone(s.timezone)) s.timezone = 'Asia/Kolkata';
  return s;
}

// ---------- templates ----------
function leadVars(lead, user) {
  return {
    name: lead.contact_name || lead.label || '',
    business: lead.label || '',
    city: lead.city || '',
    area: lead.area || '',
    personal_line: lead.personal_line || '',
    my_name: user?.name || '',
    company: user?.company_name || '',
    booking_link: user?.booking_link || '',
  };
}

export function fillTemplate(text, lead, user) {
  const vals = leadVars(lead, user);
  let t = text || '';
  if (!vals.name) t = t.replace(/ ?\{name\}/g, '');
  if (!vals.personal_line) t = t.replace(/\{personal_line\}\n{0,2}/g, '');
  return t.replace(/\{(name|business|city|area|personal_line|my_name|company|booking_link)\}/g, (_, k) => vals[k]);
}

function cloudParams(s, lead, user) {
  const vals = leadVars(lead, user);
  return String(s.wa_cloud_params || '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean)
    .map((k) => vals[k] ?? k);
}

async function pickTemplate(userId, channel, id, followup) {
  if (id) {
    const t = await queryOne('SELECT * FROM templates WHERE id = ? AND user_id = ? AND channel = ?', [id, userId, channel]);
    if (t) return t;
  }
  const list = await query('SELECT * FROM templates WHERE user_id = ? AND channel = ? ORDER BY id', [userId, channel]);
  return list.find((t) => Boolean(t.is_followup) === followup) || list[0] || null;
}

// ---------- suppression ----------
async function isSuppressed(userId, value) {
  if (!value) return false;
  return Boolean(await queryOne('SELECT id FROM suppression_list WHERE user_id = ? AND value = ?', [userId, value.toLowerCase()]));
}

export async function suppress(userId, value, reason) {
  if (!value) return;
  await execute('INSERT IGNORE INTO suppression_list (user_id, value, reason, created_at) VALUES (?,?,?,?)', [userId, value.toLowerCase(), reason.slice(0, 200), now()]);
}

// ---------- queue ----------
function windowFor(s, date) {
  const start = zonedToUtc(date, s.window_start, s.timezone).getTime();
  let end = zonedToUtc(date, s.window_end, s.timezone).getTime();
  if (end <= start) end = start + 3 * 3600 * 1000;
  return { start, end };
}

/** n send times between from and to, evenly spaced with random jitter, at least minGap apart. */
function spreadTimes(n, from, to, minGapMs) {
  if (n <= 0) return [];
  const span = Math.max(to - from, n * minGapMs);
  const step = span / n;
  return Array.from({ length: n }, (_, i) => {
    const jitter = Math.random() * step * 0.6;
    return new Date(from + i * step + jitter).toISOString();
  });
}

function minGap(s, channel, connections) {
  // Slower for personal numbers: quick bursts are what gets them banned.
  const personal = connections.length ? connections.some((c) => c.enabled && c.mode === 'personal') : s.wa_mode === 'personal';
  if (channel === 'whatsapp' && personal) return 3 * 60 * 1000;
  return 60 * 1000;
}

async function countToday(userId, channel, fromIso) {
  const r = await queryOne(
    `SELECT COUNT(*) AS n FROM outreach_messages
     WHERE user_id = ? AND channel = ? AND status IN ('queued','sent','pending_review') AND scheduled_at >= ?`,
    [userId, channel, fromIso]
  );
  return Number(r?.n || 0);
}

/** Most WhatsApp messages a day these numbers may send together (or the old single-number mode's limit). */
export function whatsappCapacity(connections, waMode) {
  if (!connections.length) return LIMITS.whatsapp[waMode] ?? 0;
  return connections.reduce((sum, c) => sum + Math.min(LIMITS.whatsapp[c.mode] || 30, Number(c.daily_limit) || 20), 0);
}

function channelLimit(s, channel, readyConns = []) {
  if (channel === 'email') return Math.min(LIMITS.email, Number(s.email_daily_limit) || 0);
  return Math.min(whatsappCapacity(readyConns, s.wa_mode), Number(s.whatsapp_daily_limit) || 0);
}

async function contactFor(lead, channel) {
  if (channel === 'email') {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lead.email || '')) return '';
    // Don't send to domains that can't receive mail: bounces hurt the sender's reputation.
    let status = lead.email_status;
    if (!status) {
      status = await checkEmail(lead.email);
      await execute('UPDATE leads SET email_status = ? WHERE id = ?', [status, lead.id]);
    }
    return status === 'invalid' ? '' : lead.email.toLowerCase();
  }
  return normalizePhone(lead.phone);
}

/**
 * Build today's queue for one tenant. Follow-ups go first (warmer leads), then first messages to
 * "New" leads that were never contacted. Respects daily limits, opt-outs and the sending window.
 */
export async function buildQueue(userId, { force = false } = {}) {
  const s = await loadSettings(userId);
  const user = await queryOne('SELECT id, name, company_name, email, booking_link FROM users WHERE id = ?', [userId]);
  if (!user) return { queued: 0 };
  const today = localNow(s.timezone).date;
  let { start, end } = windowFor(s, today);
  const nowMs = Date.now();
  if (nowMs > start) start = nowMs + 60 * 1000;
  if (start >= end) {
    if (!force) return { queued: 0, reason: 'The sending window for today has passed.' };
    end = start + 2 * 3600 * 1000;
  }
  const dayStartIso = zonedToUtc(today, '00:00', s.timezone).toISOString();
  const status = s.review_mode ? 'pending_review' : 'queued';
  const result = { email: 0, whatsapp: 0, skipped: [] };

  const connections = await loadConnections(userId);
  const readyConns = connections.filter(connectionReady);
  const channels = [];
  if (s.email_enabled && smtpReady(s)) channels.push('email');
  else if (s.email_enabled) result.skipped.push('Email is on but SMTP is not set up.');
  if (s.whatsapp_enabled && (readyConns.length > 0 || s.wa_mode !== 'none')) channels.push('whatsapp');
  else if (s.whatsapp_enabled) result.skipped.push('WhatsApp is on but no WhatsApp connection is active.');

  for (const channel of channels) {
    let remaining = channelLimit(s, channel, readyConns) - (await countToday(userId, channel, dayStartIso));
    if (remaining <= 0) continue;
    const picks = [];

    if (s.followup_enabled) {
      const cutoff = new Date(nowMs - Math.max(1, Number(s.followup_after_days) || 3) * 86400000).toISOString();
      const tpl = await pickTemplate(userId, channel, s[`${channel}_followup_template_id`], true);
      const rows = tpl ? await query(
        `SELECT l.* FROM leads l
         WHERE l.user_id = ? AND l.opted_out = 0 AND l.replied_at IS NULL AND l.status = 'Messaged'
           AND EXISTS (SELECT 1 FROM outreach_messages m WHERE m.lead_id = l.id AND m.channel = ? AND m.kind = 'initial' AND m.status = 'sent' AND m.sent_at <= ?)
           AND NOT EXISTS (SELECT 1 FROM outreach_messages m WHERE m.lead_id = l.id AND m.channel = ? AND m.kind = 'followup')
         ORDER BY l.last_contacted_at ASC LIMIT ?`,
        [userId, channel, cutoff, channel, remaining * 3]
      ) : [];
      for (const lead of rows) {
        if (picks.length >= remaining) break;
        const to = await contactFor(lead, channel);
        if (!to || (await isSuppressed(userId, to))) continue;
        const conn = channel === 'whatsapp' && connections.length ? pickConnectionForLead(connections, lead) : null;
        if (channel === 'whatsapp' && connections.length && !conn) continue;
        picks.push({ lead, to, tpl, kind: 'followup', connectionId: conn?.id || null });
      }
    }

    const tpl = await pickTemplate(userId, channel, s[`${channel}_template_id`], false);
    if (tpl && picks.length < remaining) {
      const rows = await query(
        `SELECT l.* FROM leads l
         WHERE l.user_id = ? AND l.opted_out = 0 AND l.status = 'New' AND l.last_contacted_at IS NULL
           AND ${channel === 'email' ? "l.email <> ''" : "l.phone <> ''"}
           AND NOT EXISTS (SELECT 1 FROM outreach_messages m WHERE m.lead_id = l.id AND m.channel = ?)
         ORDER BY l.created_at DESC LIMIT ?`,
        [userId, channel, (remaining - picks.length) * 4]
      );
      for (const lead of rows) {
        if (picks.length >= remaining) break;
        const to = await contactFor(lead, channel);
        if (!to || (await isSuppressed(userId, to))) continue;
        const conn = channel === 'whatsapp' && connections.length ? pickConnectionForLead(connections, lead) : null;
        if (channel === 'whatsapp' && connections.length && !conn) continue;
        picks.push({ lead, to, tpl, kind: 'initial', connectionId: conn?.id || null });
      }
    }

    const times = spreadTimes(picks.length, start, end, minGap(s, channel, connections));
    for (let i = 0; i < picks.length; i += 1) {
      const { lead, to, tpl: t, kind, connectionId } = picks[i];
      await execute(
        `INSERT INTO outreach_messages (user_id, lead_id, channel, connection_id, kind, status, template_id, to_addr, subject, body, scheduled_at, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [userId, lead.id, channel, connectionId, kind, status, t.id, to,
          channel === 'email' ? fillTemplate(t.subject, lead, user).slice(0, 500) : '',
          fillTemplate(t.body, lead, user), times[i], now(), now()]
      );
      remaining -= 1;
    }
    result[channel] = picks.length;
  }

  await execute('UPDATE outreach_settings SET last_queue_date = ? WHERE user_id = ?', [today, userId]);
  result.queued = result.email + result.whatsapp;
  result.reviewMode = Boolean(s.review_mode);
  return result;
}

/** Approve messages waiting for review and spread them over the rest of today's window (or the next 2 hours). */
export async function approveMessages(userId, ids) {
  const s = await loadSettings(userId);
  const where = ids?.length ? `AND id IN (${ids.map(() => '?').join(',')})` : '';
  const rows = await query(
    `SELECT id, channel FROM outreach_messages WHERE user_id = ? AND status = 'pending_review' ${where} ORDER BY id`,
    [userId, ...(ids || [])]
  );
  const today = localNow(s.timezone).date;
  const { end } = windowFor(s, today);
  const from = Date.now() + 30 * 1000;
  const to = end > from + 30 * 60 * 1000 ? end : from + 2 * 3600 * 1000;
  const connections = await loadConnections(userId);
  for (const channel of ['email', 'whatsapp']) {
    const list = rows.filter((r) => r.channel === channel);
    const times = spreadTimes(list.length, from, to, minGap(s, channel, connections));
    for (let i = 0; i < list.length; i += 1) {
      await execute("UPDATE outreach_messages SET status = 'queued', scheduled_at = ?, updated_at = ? WHERE id = ?", [times[i], now(), list[i].id]);
    }
  }
  return rows.length;
}

// ---------- sending ----------
class NotReady extends Error {}

async function sendOne(msg, s, user) {
  const lead = await queryOne('SELECT * FROM leads WHERE id = ? AND user_id = ?', [msg.lead_id, msg.user_id]);
  const finish = (status, extra = {}) => execute(
    'UPDATE outreach_messages SET status = ?, sent_at = ?, provider_id = ?, error = ?, updated_at = ? WHERE id = ?',
    [status, extra.sentAt || null, extra.providerId || '', extra.error || null, now(), msg.id]
  );
  if (!lead) return finish('cancelled', { error: 'Lead deleted' });
  if (lead.opted_out) return finish('skipped', { error: 'Lead opted out' });
  if (lead.replied_at) return finish('skipped', { error: 'Lead already replied' });
  if (await isSuppressed(msg.user_id, msg.to_addr)) return finish('skipped', { error: 'On do-not-contact list' });

  try {
    let providerId;
    if (msg.channel === 'email') {
      if (!smtpReady(s)) throw new NotReady('SMTP not set up');
      providerId = await sendEmail(s, { to: msg.to_addr, subject: msg.subject, text: msg.body });
    } else {
      const connections = await loadConnections(msg.user_id);
      const conn = (msg.connection_id && connections.find((c) => c.id === msg.connection_id && connectionReady(c)))
        || pickConnectionForLead(connections, lead);
      if (conn) {
        const templateName = msg.kind === 'followup'
          ? (conn.cloud_followup_template || conn.cloud_template)
          : conn.cloud_template;
        const params = String(conn.cloud_params || 'name').split(',').map((k) => {
          const v = {
            name: lead.contact_name || lead.label || 'there',
            business: lead.label || lead.business_type || 'your business',
            city: lead.city || '',
            area: lead.area || '',
            personal_line: lead.personal_line || '',
            my_name: user?.name || '',
            company: user?.company_name || '',
          };
          return v[k.trim()] ?? '';
        });
        providerId = await sendViaConnection(conn, msg.to_addr, { text: msg.body, templateName, params });
      } else {
        if (!whatsappReady(s)) throw new NotReady('WhatsApp not connected');
        const templateName = msg.kind === 'followup'
          ? (s.wa_cloud_followup_template || s.wa_cloud_template)
          : s.wa_cloud_template;
        providerId = await sendLeadWhatsApp(s, msg.to_addr, { text: msg.body, templateName, params: cloudParams(s, lead, user) });
      }
    }
    const ts = now();
    await finish('sent', { sentAt: ts, providerId });
    await execute(
      `UPDATE leads SET last_contacted_at = ?, updated_at = ?, status = CASE WHEN status = 'New' THEN 'Messaged' ELSE status END
       WHERE id = ? AND user_id = ?`,
      [ts, ts, lead.id, msg.user_id]
    );
    await logActivity(msg.user_id, lead.id, msg.channel,
      `Auto-sent ${msg.channel === 'email' ? 'email' : 'WhatsApp'}${msg.kind === 'followup' ? ' follow-up' : ''} to ${msg.to_addr}`);
  } catch (e) {
    if (e instanceof NotReady) throw e;
    await finish('failed', { error: String(e.message || e).slice(0, 1000) });
    await logActivity(msg.user_id, lead.id, msg.channel, `Auto-send failed: ${String(e.message || e).slice(0, 200)}`);
  }
}

const notReadyWarned = new Map();

/** Send at most one due message per tenant per channel on each tick, so sends stay spread out. */
export async function sendDue() {
  const due = await query(
    `SELECT m.* FROM outreach_messages m
     JOIN outreach_settings s ON s.user_id = m.user_id AND s.enabled = 1
     WHERE m.status = 'queued' AND m.scheduled_at <= ?
     ORDER BY m.scheduled_at ASC LIMIT 500`,
    [now()]
  );
  const picked = new Map();
  for (const m of due) {
    const k = `${m.user_id}:${m.channel}`;
    if (!picked.has(k)) picked.set(k, m);
  }
  for (const msg of picked.values()) {
    const s = await loadSettings(msg.user_id);
    const user = await queryOne('SELECT id, name, company_name, email, booking_link FROM users WHERE id = ?', [msg.user_id]);
    try {
      await sendOne(msg, s, user);
    } catch (e) {
      if (!(e instanceof NotReady)) throw e;
      const k = `${msg.user_id}:${msg.channel}`;
      if (!notReadyWarned.get(k)) {
        notReadyWarned.set(k, true);
        console.warn(`Outreach for user ${msg.user_id}: ${e.message}; ${msg.channel} messages stay queued.`);
      }
      continue;
    }
    notReadyWarned.delete(`${msg.user_id}:${msg.channel}`);
  }
}

// ---------- notifications to the owner ----------
export async function notifyOwner(userId, text, s = null) {
  s = s || (await loadSettings(userId));
  const phone = normalizePhone(s.notify_phone);
  let waError = null;
  if (phone) {
    // Any connected number can carry the notice. Try the ones sure to deliver first: a Cloud number
    // without a notification template only reaches the owner within 24 hours of their last message.
    const ready = (await loadConnections(userId)).filter(connectionReady);
    const sure = (c) => c.mode === 'personal' || Boolean(c.cloud_notify_template);
    const routes = [...ready.filter(sure), ...ready.filter((c) => !sure(c))].map(ownerSettings);
    if (!routes.length && whatsappReady(s)) routes.push(s);
    for (const route of routes) {
      try {
        await sendOwnerWhatsApp(route, phone, text);
        return 'whatsapp';
      } catch (e) {
        waError = e;
      }
    }
  }
  const user = await queryOne('SELECT email FROM users WHERE id = ?', [userId]);
  if (smtpReady(s) && user?.email) {
    await sendEmail(s, { to: user.email, subject: text.split('\n')[0].slice(0, 120), text });
    return 'email';
  }
  if (waError) throw waError;
  return '';
}

export async function dailyStats(userId, s) {
  const today = localNow(s.timezone).date;
  const from = zonedToUtc(today, '00:00', s.timezone).toISOString();
  const rows = await query(
    `SELECT channel, status, COUNT(*) AS n FROM outreach_messages
     WHERE user_id = ? AND (sent_at >= ? OR (status IN ('failed','pending_review','queued') AND updated_at >= ?))
     GROUP BY channel, status`,
    [userId, from, from]
  );
  const get = (c, st) => Number(rows.find((r) => r.channel === c && r.status === st)?.n || 0);
  const found = await queryOne('SELECT COUNT(*) AS n FROM leads WHERE user_id = ? AND created_at >= ?', [userId, from]);
  const replies = await queryOne("SELECT COUNT(DISTINCT lead_id) AS n FROM activities WHERE user_id = ? AND kind = 'reply' AND created_at >= ?", [userId, from]);
  return {
    date: today,
    found: Number(found?.n || 0),
    emailSent: get('email', 'sent'),
    emailFailed: get('email', 'failed'),
    waSent: get('whatsapp', 'sent'),
    waFailed: get('whatsapp', 'failed'),
    pendingReview: get('email', 'pending_review') + get('whatsapp', 'pending_review'),
    queued: get('email', 'queued') + get('whatsapp', 'queued'),
    replies: Number(replies?.n || 0),
  };
}

function summaryText(st) {
  const d = new Date(st.date + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const lines = [
    `Lead Finder daily report (${d})`,
    `New leads found: ${st.found}`,
    `Emails sent: ${st.emailSent}${st.emailFailed ? ` (${st.emailFailed} failed)` : ''}`,
    `WhatsApp sent: ${st.waSent}${st.waFailed ? ` (${st.waFailed} failed)` : ''}`,
    `Replies today: ${st.replies}`,
  ];
  if (st.queued) lines.push(`Still queued: ${st.queued}`);
  if (st.pendingReview) lines.push(`Waiting for your approval: ${st.pendingReview}`);
  return lines.join('\n');
}

export async function sendSummary(userId) {
  const s = await loadSettings(userId);
  const st = await dailyStats(userId, s);
  return notifyOwner(userId, summaryText(st), s);
}

// ---------- replies ----------
async function markReplied(userId, lead, channel, detail, text, stop) {
  const s = await loadSettings(userId);
  const ts = now();
  const firstInWhile = !lead.replied_at || Date.now() - new Date(lead.replied_at).getTime() > 12 * 3600 * 1000;

  await execute(
    `UPDATE leads SET replied_at = ?, updated_at = ?,
       status = CASE WHEN ? THEN 'Not interested' WHEN status IN ('New','Messaged') THEN 'Replied' ELSE status END,
       opted_out = CASE WHEN ? THEN 1 ELSE opted_out END
     WHERE id = ? AND user_id = ?`,
    [ts, ts, stop ? 1 : 0, stop ? 1 : 0, lead.id, userId]
  );
  await execute(
    "UPDATE outreach_messages SET status = 'cancelled', error = 'Lead replied', updated_at = ? WHERE lead_id = ? AND user_id = ? AND status IN ('queued','pending_review')",
    [ts, lead.id, userId]
  );
  await logActivity(userId, lead.id, 'reply', detail);
  fireWebhook(userId, stop ? 'lead.opted_out' : 'lead.replied', { lead_id: lead.id, channel, detail });
  if (stop) {
    await suppress(userId, normalizePhone(lead.phone), 'Asked to stop');
    await suppress(userId, lead.email, 'Asked to stop');
    await logActivity(userId, lead.id, 'status', 'Opted out: added to do-not-contact list');
  }

  if (s.notify_replies && firstInWhile) {
    const who = lead.contact_name || lead.label || lead.email || lead.phone;
    const via = channel === 'email' ? 'email' : 'WhatsApp';
    const preview = (text || '').replace(/\s+/g, ' ').trim().slice(0, 140);
    const msg = stop
      ? `${who} asked to stop (${via}). They are now on your do-not-contact list.`
      : `A customer replied on ${via}: ${who}${lead.city ? ` (${lead.city})` : ''}${preview ? `\n"${preview}"` : ''}`;
    await notifyOwner(userId, msg, s).catch((e) => console.error('Reply notification failed:', e.message));
  }
}

async function onWhatsAppIncoming(userId, { phone, text, name, id, timestamp, fromMe, sessionKey, cloudPhoneId }) {
  if (!phone) return;
  const s = await loadSettings(userId);
  if (normalizePhone(s.notify_phone) === phone) return; // the owner's own chat
  const last10 = phone.slice(-10);
  const lead = await queryOne(
    `SELECT * FROM leads WHERE user_id = ? AND phone <> ''
       AND REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(phone,' ',''),'-',''),'+',''),'(',''),')','') LIKE ?
     ORDER BY (last_contacted_at IS NULL), last_contacted_at DESC LIMIT 1`,
    [userId, `%${last10}`]
  );
  if (!lead) return; // not one of this tenant's leads: an ordinary chat

  if (fromMe && (await isOutreachMessage(userId, id))) return; // the same phone linked twice: already saved when sent
  const conn = (await loadConnections(userId)).find((c) => (sessionKey
    ? c.mode === 'personal' && (c.session_key || `conn-${c.id}`) === sessionKey
    : c.mode === 'cloud' && cloudPhoneId && c.cloud_phone_id === String(cloudPhoneId)));
  const isNew = await saveInboxMessage(userId, lead.id, {
    connectionId: conn?.id, direction: fromMe ? 'out' : 'in', source: fromMe ? 'phone' : 'customer',
    phone, text, providerId: id, sentAt: messageTime(timestamp),
  });
  if (!isNew || fromMe) return;
  await markReplied(userId, lead, 'whatsapp', `Replied on WhatsApp${name ? ` (${name})` : ''}: ${text.slice(0, 500)}`, text, STOP_RE.test(text));
}
setIncomingHandler(onWhatsAppIncoming);
setDeliveryHandler(setDelivery);

export async function checkEmailReplies(userId) {
  const s = await loadSettings(userId);
  if (!imapReady(s)) return { checked: false };
  let res;
  try {
    res = await fetchNewMail(s);
  } catch (e) {
    await execute('UPDATE outreach_settings SET imap_checked_at = ?, imap_error = ? WHERE user_id = ?', [now(), String(e.message).slice(0, 500), userId]);
    throw e;
  }
  await execute(
    'UPDATE outreach_settings SET imap_uidvalidity = ?, imap_last_uid = ?, imap_checked_at = ?, imap_error = NULL WHERE user_id = ?',
    [res.uidvalidity, res.lastUid, now(), userId]
  );
  let matched = 0;
  for (const m of res.messages) {
    if (m.autoReply || /^(mailer-daemon|postmaster|no-?reply)@/i.test(m.from)) continue;
    const ids = `${m.inReplyTo} ${m.references}`.match(/<[^<>\s]+>/g) || [];
    let lead = null;
    if (ids.length) {
      const hit = await queryOne(
        `SELECT lead_id FROM outreach_messages WHERE user_id = ? AND channel = 'email' AND provider_id IN (${ids.map(() => '?').join(',')}) LIMIT 1`,
        [userId, ...ids]
      );
      if (hit) lead = await queryOne('SELECT * FROM leads WHERE id = ? AND user_id = ?', [hit.lead_id, userId]);
    }
    if (!lead && m.from) {
      lead = await queryOne('SELECT * FROM leads WHERE user_id = ? AND LOWER(email) = ? ORDER BY id DESC LIMIT 1', [userId, m.from]);
    }
    if (!lead) continue;
    matched += 1;
    // Only the subject decides an opt-out: the body quotes our own email, which mentions unsubscribing.
    const stop = /^\s*(re:\s*)?(unsubscribe|stop|remove me)\b/i.test(m.subject);
    await markReplied(userId, lead, 'email', `Replied by email: "${m.subject.slice(0, 200)}"`, `Subject: ${m.subject}`, stop);
  }
  return { checked: true, newMail: res.messages.length, matched };
}

// ---------- the daily clock ----------
function addMinutes(hm, mins) {
  const [h, m] = hm.split(':').map(Number);
  const t = Math.min(23 * 60 + 59, h * 60 + m + mins);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

/** Called every minute: builds each tenant's queue at the start of their window and sends the summary after it. */
export async function outreachTick() {
  const rows = await query('SELECT user_id, timezone, window_start, window_end, last_queue_date, last_summary_date, notify_daily_summary FROM outreach_settings WHERE enabled = 1');
  for (const r of rows) {
    const tz = validTimezone(r.timezone) ? r.timezone : 'Asia/Kolkata';
    const local = localNow(tz);
    try {
      if (local.hm >= r.window_start && local.hm < r.window_end && r.last_queue_date !== local.date) {
        const claim = await execute(
          'UPDATE outreach_settings SET last_queue_date = ? WHERE user_id = ? AND last_queue_date <> ?',
          [local.date, r.user_id, local.date]
        );
        if (claim.affectedRows === 1) {
          const out = await buildQueue(r.user_id);
          if (out.queued && out.reviewMode) {
            await notifyOwner(r.user_id, `Lead Finder: ${out.queued} messages are ready for today (${out.email} email, ${out.whatsapp} WhatsApp). Open Outreach to approve them.`)
              .catch((e) => console.error('Review notification failed:', e.message));
          }
        }
      }
      const summaryAt = addMinutes(r.window_end, 30);
      if (r.notify_daily_summary && local.hm >= summaryAt && r.last_summary_date !== local.date && r.last_queue_date === local.date) {
        const claim = await execute(
          'UPDATE outreach_settings SET last_summary_date = ? WHERE user_id = ? AND last_summary_date <> ?',
          [local.date, r.user_id, local.date]
        );
        if (claim.affectedRows === 1) await sendSummary(r.user_id);
      }
    } catch (e) {
      console.error('Outreach tick error for user', r.user_id, e.message);
    }
  }
}

export async function imapTick() {
  const rows = await query("SELECT user_id FROM outreach_settings WHERE enabled = 1 AND imap_enabled = 1 AND imap_host <> ''");
  for (const r of rows) {
    await checkEmailReplies(r.user_id).catch((e) => console.error('IMAP check failed for user', r.user_id, e.message));
  }
}
