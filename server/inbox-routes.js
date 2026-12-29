import { queryOne, execute, now, logActivity } from './db.js';
import { listConversations, conversation, markRead, unreadCount, saveInboxMessage } from './inbox.js';
import { loadConnections } from './outreach.js';
import { connectionReady, normalizePhone, pickConnectionForLead, sendTextViaConnection } from './whatsapp.js';

const DAY = 24 * 3600 * 1000;

function requireInbox(req, res, next) {
  const p = req.user.permissions || [];
  if (p.includes('*') || p.includes('inbox')) return next();
  res.status(403).json({ error: 'Your role does not include the Inbox.' });
}

/** Which number a reply goes out from, where to, and why it can't be sent (if it can't). */
function replyRoute(lead, messages, connections) {
  if (lead.opted_out) return { reason: 'This customer asked not to be contacted, so replies are off.' };
  // Answer from the number the customer is already talking to, not from another one.
  const newest = [...messages].reverse();
  const lastIn = newest.find((m) => m.direction === 'in');
  const usedId = (lastIn?.connection_id ? lastIn : newest.find((m) => m.connection_id))?.connection_id;
  const conn = connections.find((c) => c.id === usedId) || pickConnectionForLead(connections, lead);
  if (!conn) return { reason: 'No WhatsApp number is connected. Connect one in Settings → WhatsApp & Email.' };
  const via = { id: conn.id, label: conn.label, mode: conn.mode };
  if (!connectionReady(conn)) return { via, reason: `"${conn.label}" is not connected right now. Reconnect it in Settings → WhatsApp & Email.` };
  const phone = lastIn?.phone || normalizePhone(lead.phone) || newest.find((m) => m.phone)?.phone;
  if (!phone) return { via, reason: 'This lead has no phone number.' };
  if (conn.mode === 'cloud') {
    // Meta only delivers free text within 24 hours of the customer's last message to this number.
    const last = newest.find((m) => m.direction === 'in' && (!m.connection_id || m.connection_id === conn.id));
    const until = last ? new Date(last.sent_at).getTime() + DAY : 0;
    if (until <= Date.now()) {
      return { via, reason: 'WhatsApp Cloud API only allows typed replies within 24 hours of the customer’s last message. To write to them now, send an approved template from the Leads page.' };
    }
    return { conn, phone, via, until: new Date(until).toISOString() };
  }
  return { conn, phone, via };
}

export function registerInboxRoutes(api) {
  api.use('/inbox', requireInbox);

  api.get('/inbox/unread', async (req, res) => {
    res.json({ unread: await unreadCount(req.user.id) });
  });

  api.get('/inbox', async (req, res) => {
    const filter = ['unread', 'replied'].includes(req.query.filter) ? req.query.filter : 'all';
    const search = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
    const limit = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const out = await listConversations(req.user.id, { filter, search, limit });
    res.json({ ...out, unread: await unreadCount(req.user.id) });
  });

  const findLead = (req) => queryOne(
    'SELECT id, label, contact_name, phone, city, area, status, opted_out, business_type, source_type FROM leads WHERE id = ? AND user_id = ?',
    [Number(req.params.leadId) || 0, req.user.id]
  );

  api.get('/inbox/:leadId', async (req, res) => {
    const lead = await findLead(req);
    if (!lead) return res.status(404).json({ error: 'That lead no longer exists.' });
    const messages = await conversation(req.user.id, lead.id);
    const connections = await loadConnections(req.user.id);
    const { via, until, reason } = replyRoute(lead, messages, connections);
    const byId = new Map(connections.map((c) => [c.id, c]));
    res.json({
      lead,
      messages: messages.map((m) => ({ ...m, via: byId.get(m.connection_id)?.label || '', mode: byId.get(m.connection_id)?.mode || '' })),
      reply: { allowed: !reason, reason: reason || '', via: via || null, until: until || null },
    });
  });

  api.post('/inbox/:leadId/read', async (req, res) => {
    await markRead(req.user.id, Number(req.params.leadId) || 0);
    res.json({ unread: await unreadCount(req.user.id) });
  });

  api.post('/inbox/:leadId/reply', async (req, res) => {
    const uid = req.user.id;
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text) return res.status(400).json({ error: 'Type a message first.' });
    if (text.length > 4096) return res.status(400).json({ error: 'WhatsApp messages can be at most 4,096 characters.' });
    const lead = await findLead(req);
    if (!lead) return res.status(404).json({ error: 'That lead no longer exists.' });
    const route = replyRoute(lead, await conversation(uid, lead.id), await loadConnections(uid));
    if (route.reason) return res.status(400).json({ error: route.reason });

    let providerId;
    try {
      providerId = await sendTextViaConnection(route.conn, route.phone, text);
    } catch (e) {
      return res.status(400).json({ error: `Not sent: ${e.message}` });
    }
    const ts = now();
    await saveInboxMessage(uid, lead.id, {
      connectionId: route.conn.id, direction: 'out', source: 'reply', phone: route.phone, text, providerId, sentAt: ts,
    });
    await execute('UPDATE leads SET last_contacted_at = ?, updated_at = ? WHERE id = ? AND user_id = ?', [ts, ts, lead.id, uid]);
    await logActivity(uid, lead.id, 'whatsapp', `Replied from the inbox: ${text.slice(0, 500)}`);
    res.json({ ok: true });
  });
}
