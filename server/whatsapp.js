// WhatsApp for each tenant, in one of two modes:
//  - 'cloud':    Meta's official WhatsApp Cloud API (business number, approved templates, webhook for replies)
//  - 'personal': the tenant's own WhatsApp, linked by scanning a QR code (unofficial; ban risk on cold messages)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import makeWASocket, { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, Browsers, normalizeMessageContent } from 'baileys';
import { ROOT } from './config.js';

const GRAPH = 'https://graph.facebook.com/v21.0';
const SESSIONS_DIR = path.join(ROOT, 'data', 'wa-sessions');

// ---------- phone numbers ----------
/** Digits with country code, e.g. "919812345678". 10-digit Indian numbers get 91 in front. */
export function normalizePhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 11 && d[0] === '0') d = d.slice(1);
  if (d.length === 10 && /^[6-9]/.test(d)) d = '91' + d;
  return d.length >= 11 && d.length <= 15 ? d : '';
}

// ---------- incoming message hook (set by outreach.js) ----------
let onIncoming = async () => {};
export function setIncomingHandler(fn) {
  onIncoming = fn;
}
let onDelivery = async () => {};
export function setDeliveryHandler(fn) {
  onDelivery = fn;
}

const withCaption = (label, caption) => (caption ? `[${label}] ${caption}` : `[${label}]`);

// ---------- Cloud API ----------
async function graph(token, url, body) {
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error('WhatsApp Cloud API: ' + (json?.error?.message || `HTTP ${res.status}`));
  return json;
}

export async function verifyCloud(s) {
  if (!s.wa_cloud_phone_id || !s.waCloudToken) throw new Error('Enter the Phone number ID and access token first.');
  const j = await graph(s.waCloudToken, `${GRAPH}/${encodeURIComponent(s.wa_cloud_phone_id)}?fields=display_phone_number,verified_name`);
  return `${j.verified_name || 'Business number'} (${j.display_phone_number || s.wa_cloud_phone_id})`;
}

async function cloudSend(s, to, payload) {
  const j = await graph(s.waCloudToken, `${GRAPH}/${encodeURIComponent(s.wa_cloud_phone_id)}/messages`, {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to,
    ...payload,
  });
  return j?.messages?.[0]?.id || '';
}

function cloudTemplatePayload(name, lang, params) {
  return {
    type: 'template',
    template: {
      name,
      language: { code: lang || 'en' },
      components: params.length
        ? [{ type: 'body', parameters: params.map((t) => ({ type: 'text', text: String(t || '-').slice(0, 1000) })) }]
        : [],
    },
  };
}

/** Check Meta's X-Hub-Signature-256 header on webhook calls. */
export function validCloudSignature(appSecret, rawBody, header) {
  // Without the app secret anyone who guesses the URL could fake "replies", so it is required.
  if (!appSecret || !header || !rawBody) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(header));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** What a Cloud API message says, as text. Files are shown as a label. '' means nothing to show. */
function cloudText(m) {
  switch (m.type) {
    case 'text': return m.text?.body || '';
    case 'button': return m.button?.text || '';
    case 'interactive': return m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || '[Form reply]';
    case 'image': return withCaption('Photo', m.image?.caption);
    case 'video': return withCaption('Video', m.video?.caption);
    case 'document': return withCaption('Document', m.document?.caption || m.document?.filename);
    case 'audio': return '[Voice message]';
    case 'sticker': return '[Sticker]';
    case 'location': return withCaption('Location', m.location?.name || m.location?.address);
    case 'contacts': return '[Contact card]';
    case 'reaction': return m.reaction?.emoji ? `Reacted ${m.reaction.emoji}` : '';
    case 'system': return '';
    default: return '[Unsupported message]';
  }
}

/** Pull incoming messages and delivery receipts out of a Cloud API webhook body and pass them on. */
export async function handleCloudWebhook(userId, body) {
  for (const entry of body?.entry || []) {
    for (const change of entry.changes || []) {
      const value = change.value || {};
      for (const m of value.messages || []) {
        const text = cloudText(m);
        if (!text) continue;
        const name = value.contacts?.find((c) => c.wa_id === m.from)?.profile?.name || '';
        await onIncoming(userId, {
          phone: normalizePhone(m.from), text, name, via: 'cloud',
          id: m.id, timestamp: m.timestamp, cloudPhoneId: value.metadata?.phone_number_id,
        });
      }
      for (const st of value.statuses || []) {
        const err = st.errors?.[0];
        await onDelivery(userId, st.id, st.status, err ? (err.error_data?.details || err.message || err.title || 'Not delivered') : '');
      }
    }
  }
}

// ---------- personal WhatsApp (linked device) ----------
const silentLogger = {
  level: 'silent',
  child() { return silentLogger; },
  trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {},
};

// sessionKey -> { sock, status, qr, me, error, retries, starting, stopping, userId }
const sessions = new Map();

function normKey(sessionKey) {
  if (typeof sessionKey === 'number' || /^\d+$/.test(String(sessionKey))) return `user-${sessionKey}`;
  return String(sessionKey || '').replace(/[^a-zA-Z0-9_-]/g, '');
}

function sessionDir(sessionKey) {
  return path.join(SESSIONS_DIR, normKey(sessionKey));
}

export function personalStatus(sessionKey) {
  const k = normKey(sessionKey);
  const s = sessions.get(k);
  if (!s) {
    const linked = fs.existsSync(path.join(sessionDir(k), 'creds.json'));
    return { status: linked ? 'disconnected' : 'not_linked', qr: '', me: '' };
  }
  return { status: s.status, qr: s.qr, me: s.me, error: s.error || '' };
}

/** What a personal WhatsApp message says, as text. '' for things that aren't messages (edits, deletes, key exchange). */
function personalText(message) {
  const c = normalizeMessageContent(message);
  if (!c) return '';
  if (c.conversation) return c.conversation;
  if (c.extendedTextMessage) return c.extendedTextMessage.text || '';
  if (c.buttonsResponseMessage) return c.buttonsResponseMessage.selectedDisplayText || '';
  if (c.templateButtonReplyMessage) return c.templateButtonReplyMessage.selectedDisplayText || '';
  if (c.listResponseMessage) return c.listResponseMessage.title || '';
  if (c.imageMessage) return withCaption('Photo', c.imageMessage.caption);
  if (c.videoMessage) return withCaption('Video', c.videoMessage.caption);
  if (c.documentMessage) return withCaption('Document', c.documentMessage.caption || c.documentMessage.fileName);
  if (c.audioMessage) return '[Voice message]';
  if (c.stickerMessage) return '[Sticker]';
  if (c.locationMessage || c.liveLocationMessage) return '[Location]';
  if (c.contactMessage || c.contactsArrayMessage) return '[Contact card]';
  if (c.reactionMessage) return c.reactionMessage.text ? `Reacted ${c.reactionMessage.text}` : '';
  return '';
}

async function pnFromKey(sock, key) {
  const candidates = [key.remoteJid, key.remoteJidAlt, key.participant, key.participantAlt].filter(Boolean);
  const pn = candidates.find((j) => j.endsWith('@s.whatsapp.net'));
  if (pn) return pn.split('@')[0].split(':')[0];
  const lid = candidates.find((j) => j.endsWith('@lid'));
  if (lid) {
    try {
      const mapped = await sock.signalRepository?.lidMapping?.getPNForLID(lid);
      if (mapped) return String(mapped).split('@')[0].split(':')[0];
    } catch {
      // no mapping known
    }
  }
  return '';
}

export async function startPersonal(sessionKey, ownerUserId = null) {
  const k = normKey(sessionKey);
  const userId = ownerUserId != null ? Number(ownerUserId) : (Number(String(sessionKey).replace(/\D/g, '')) || 0);
  const existing = sessions.get(k);
  // Check for a live socket, not the status: while waiting to reconnect (always once right after
  // a QR scan) the status is already 'connecting' but there is no socket yet.
  if (existing && (existing.sock || existing.starting)) return personalStatus(k);

  const entry = existing || { status: 'connecting', qr: '', me: '', error: '', retries: 0, userId };
  entry.status = 'connecting';
  entry.stopping = false;
  entry.starting = true;
  if (userId) entry.userId = userId;
  sessions.set(k, entry);
  try {
    await openSocket(k, entry);
  } catch (e) {
    entry.status = 'disconnected';
    entry.error = e.message;
    throw e;
  } finally {
    entry.starting = false;
  }
  return personalStatus(k);
}

/** Reconnect later, unless the session was unlinked or replaced in the meantime. */
function reconnectLater(k, entry, ms) {
  setTimeout(() => {
    if (entry.stopping || sessions.get(k) !== entry) return;
    startPersonal(k, entry.userId).catch((e) => console.error(`[WhatsApp ${k}] reconnect failed: ${e.message}`));
  }, ms);
}

async function openSocket(k, entry) {
  const dir = sessionDir(k);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const { state, saveCreds } = await useMultiFileAuthState(dir);
  let version;
  try {
    ({ version } = await fetchLatestBaileysVersion());
  } catch {
    version = undefined;
  }

  if (entry.stopping) return; // unlinked while we were getting ready

  const sock = makeWASocket({
    version,
    auth: state,
    logger: silentLogger,
    browser: Browsers.ubuntu('Chrome'),
    markOnlineOnConnect: false,
    syncFullHistory: false,
    printQRInTerminal: false,
    // Messages we send are saved by the code that sends them. Without this they would come back as "sent from the phone".
    emitOwnEvents: false,
  });
  entry.sock = sock;

  let saving = Promise.resolve();
  sock.ev.on('creds.update', () => {
    saving = saving.then(saveCreds).catch((e) => console.error(`[WhatsApp ${k}] could not save login: ${e.message}`));
  });

  sock.ev.on('connection.update', async (u) => {
    if (u.qr) {
      entry.status = 'qr';
      entry.error = '';
      entry.qr = await QRCode.toDataURL(u.qr, {
        margin: 4,
        width: 320,
        errorCorrectionLevel: 'M',
        color: { dark: '#000000', light: '#FFFFFF' },
      }).catch(() => '');
    }
    if (u.connection === 'open') {
      entry.status = 'connected';
      entry.qr = '';
      entry.error = '';
      entry.retries = 0;
      entry.me = (sock.user?.id || '').split('@')[0].split(':')[0];
    }
    if (u.connection === 'close') {
      const code = u.lastDisconnect?.error?.output?.statusCode;
      const errMsg = u.lastDisconnect?.error?.message || '';
      entry.sock = null;
      if (entry.stopping) {
        entry.status = 'disconnected';
        return;
      }
      if (code === DisconnectReason.loggedOut) {
        entry.status = 'not_linked';
        entry.me = '';
        entry.qr = '';
        entry.error = 'WhatsApp was logged out from the phone. Link it again.';
        fs.rmSync(dir, { recursive: true, force: true });
        return;
      }
      if (code === DisconnectReason.restartRequired) {
        // Normal step right after the QR scan: log in again with the credentials just received.
        entry.status = 'connecting';
        entry.qr = '';
        await saving;
        reconnectLater(k, entry, 300);
        return;
      }
      if (entry.qr && !state.creds.me && code === DisconnectReason.timedOut) {
        entry.status = 'not_linked';
        entry.qr = '';
        entry.error = 'The QR code expired. Click Link QR for a new one.';
        return;
      }
      console.warn(`[WhatsApp ${k}] closed (code=${code || 'unknown'}): ${errMsg}`);
      entry.retries += 1;
      if (entry.retries > 6) {
        entry.status = 'disconnected';
        entry.qr = '';
        entry.error = errMsg || 'Connection closed. Click Reconnect to try again.';
        return;
      }
      entry.status = 'connecting';
      entry.qr = '';
      await saving;
      reconnectLater(k, entry, Math.min(60000, 2000 * entry.retries));
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    // 'notify' is live; 'append' is what arrived while this server was offline. Repeats are dropped when saving.
    if (type !== 'notify' && type !== 'append') return;
    for (const m of messages) {
      if (!m.message) continue;
      const jid = m.key.remoteJid || '';
      if (jid.endsWith('@g.us') || jid === 'status@broadcast' || jid.endsWith('@newsletter')) continue;
      const text = personalText(m.message);
      if (!text) continue;
      const phone = await pnFromKey(sock, m.key);
      if (!phone) continue;
      await onIncoming(entry.userId, {
        phone, text, name: m.key.fromMe ? '' : m.pushName || '', via: 'personal',
        id: m.key.id, timestamp: m.messageTimestamp, fromMe: Boolean(m.key.fromMe), sessionKey: k,
      }).catch((e) => console.error('WhatsApp incoming handler error:', e.message));
    }
  });

  sock.ev.on('messages.update', async (updates) => {
    for (const { key, update } of updates) {
      if (!key.fromMe || update.status == null) continue;
      // Baileys: 0 error, 3 delivered, 4 read, 5 played
      const state = update.status === 0 ? 'failed' : update.status >= 4 ? 'read' : update.status === 3 ? 'delivered' : '';
      if (!state) continue;
      await onDelivery(entry.userId, key.id, state, state === 'failed' ? 'WhatsApp did not accept this message' : '').catch((e) =>
        console.error('WhatsApp delivery handler error:', e.message));
    }
  });
}

export async function stopPersonal(sessionKey, { logout = false } = {}) {
  const k = normKey(sessionKey);
  const entry = sessions.get(k);
  if (entry) {
    entry.stopping = true;
    try {
      if (logout) await entry.sock?.logout();
      else entry.sock?.end(undefined);
    } catch {
      // already closed
    }
    sessions.delete(k);
  }
  if (logout) fs.rmSync(sessionDir(k), { recursive: true, force: true });
}

/** Reconnect every tenant/connection that linked personal WhatsApp before the server restarted. */
export async function resumePersonalSessions(items) {
  for (const item of items) {
    const key = typeof item === 'object' ? item.sessionKey : item;
    const uid = typeof item === 'object' ? item.userId : item;
    if (fs.existsSync(path.join(sessionDir(key), 'creds.json'))) {
      await startPersonal(key, uid).catch((e) => console.error('WhatsApp resume failed for', key, e.message));
    }
  }
}

async function personalSend(sessionKey, phone, text) {
  const entry = sessions.get(normKey(sessionKey));
  if (!entry?.sock || entry.status !== 'connected') {
    throw new Error('Personal WhatsApp is not connected. Open Settings → WhatsApp & Email to link it again.');
  }
  const [hit] = await entry.sock.onWhatsApp(phone);
  if (!hit?.exists) throw new Error('This number is not on WhatsApp');
  const sent = await entry.sock.sendMessage(hit.jid, { text });
  return sent?.key?.id || '';
}

// ---------- multi-connection helpers ----------
function splitTokens(str) {
  return String(str || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
}

export function connectionReady(c) {
  if (!c || !c.enabled) return false;
  if (c.mode === 'cloud') return Boolean(c.cloud_phone_id && c.cloudToken);
  if (c.mode === 'personal') return personalStatus(c.session_key || `conn-${c.id}`).status === 'connected';
  return false;
}

/** Pick the best ready WhatsApp connection for a lead based on city/area and industry/business_type. */
export function pickConnectionForLead(connections, lead) {
  const ready = (connections || []).filter(connectionReady);
  if (!ready.length) return null;

  const leadLoc = `${lead.city || ''} ${lead.area || ''}`.toLowerCase();
  const leadInd = `${lead.business_type || ''} ${lead.source_type || ''}`.toLowerCase();

  let best = null;
  let bestScore = -1;

  for (const c of ready) {
    const cities = splitTokens(c.cities);
    const inds = splitTokens(c.industries);
    const cityOk = !cities.length || cities.some((t) => leadLoc.includes(t));
    const indOk = !inds.length || inds.some((t) => leadInd.includes(t));
    if (!cityOk || !indOk) continue;

    const score = (cities.length ? 10 : 0) + (inds.length ? 10 : 0) + (c.is_default ? 2 : 0);
    if (score > bestScore) {
      best = c;
      bestScore = score;
    }
  }

  if (best) return best;
  // Fallback to explicit default or first unscoped ready connection.
  return ready.find((c) => c.is_default) || ready.find((c) => !splitTokens(c.cities).length && !splitTokens(c.industries).length) || null;
}

export async function sendViaConnection(c, phone, { text, templateName, params }) {
  if (!c) throw new Error('No WhatsApp connection available.');
  if (c.mode === 'cloud') {
    const tpl = templateName || c.cloud_template;
    if (!tpl) throw new Error(`Set the approved template name on "${c.label || 'Cloud API'}".`);
    const connLike = { wa_cloud_phone_id: c.cloud_phone_id, waCloudToken: c.cloudToken };
    return cloudSend(connLike, phone, cloudTemplatePayload(tpl, c.cloud_lang, params));
  }
  if (c.mode === 'personal') {
    return personalSend(c.session_key || `conn-${c.id}`, phone, text);
  }
  throw new Error('Unsupported WhatsApp connection mode.');
}

/** Send free text (a reply, not a template). On Cloud API Meta only delivers it within 24 hours of the customer's last message. */
export async function sendTextViaConnection(c, phone, text) {
  if (c.mode === 'cloud') {
    return cloudSend({ wa_cloud_phone_id: c.cloud_phone_id, waCloudToken: c.cloudToken }, phone, { type: 'text', text: { body: text, preview_url: true } });
  }
  return personalSend(c.session_key || `conn-${c.id}`, phone, text);
}

// ---------- one entry point for the rest of the app ----------
export function whatsappReady(s) {
  if (s.wa_mode === 'cloud') return Boolean(s.wa_cloud_phone_id && s.waCloudToken);
  if (s.wa_mode === 'personal') return personalStatus(s.user_id).status === 'connected';
  return false;
}

/**
 * Send a WhatsApp message to a lead.
 * Cloud mode uses an approved template (params filled from the lead); personal mode sends `text`.
 */
export async function sendLeadWhatsApp(s, phone, { text, templateName, params }) {
  if (s.wa_mode === 'cloud') {
    if (!templateName) throw new Error('Set the approved WhatsApp template name in Outreach settings.');
    return cloudSend(s, phone, cloudTemplatePayload(templateName, s.wa_cloud_lang, params));
  }
  if (s.wa_mode === 'personal') return personalSend(s.session_key || s.user_id, phone, text);
  throw new Error('WhatsApp is not set up.');
}

/** The settings shape sendOwnerWhatsApp() expects, built from one saved connection. */
export function ownerSettings(conn) {
  return {
    user_id: conn.user_id,
    wa_mode: conn.mode,
    wa_cloud_phone_id: conn.cloud_phone_id,
    waCloudToken: conn.cloudToken,
    wa_cloud_notify_template: conn.cloud_notify_template,
    wa_cloud_lang: conn.cloud_lang,
    session_key: conn.session_key || `conn-${conn.id}`,
  };
}

/**
 * Send a notification to the tenant's own number.
 * Cloud mode: uses the notification template if set (works any time), else plain text
 * (Meta only delivers that if the owner messaged the business number in the last 24 hours).
 */
export async function sendOwnerWhatsApp(s, phone, text) {
  if (s.wa_mode === 'cloud') {
    if (s.wa_cloud_notify_template) {
      return cloudSend(s, phone, cloudTemplatePayload(s.wa_cloud_notify_template, s.wa_cloud_lang, [text.replace(/\s*\n+\s*/g, ' · ')]));
    }
    return cloudSend(s, phone, { type: 'text', text: { body: text, preview_url: false } });
  }
  if (s.wa_mode === 'personal') return personalSend(s.session_key || s.user_id, phone, text);
  throw new Error('WhatsApp is not set up.');
}
