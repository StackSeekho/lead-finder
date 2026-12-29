// WhatsApp inbox storage. Automatic and bulk messages already live in outreach_messages; this file
// keeps everything else said in a conversation with a lead: their replies, replies typed in the
// inbox, and messages the owner sent from the linked phone. The inbox shows both tables together.
import { query, queryOne, execute, now } from './db.js';

/** Provider timestamp (seconds or ms) as ISO. Missing or future times become "now". */
export function messageTime(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return now();
  const ms = n < 1e12 ? n * 1000 : n;
  return new Date(Math.min(ms, Date.now())).toISOString();
}

/** Save one message. Returns false if it was already saved (WhatsApp can deliver the same one twice). */
export async function saveInboxMessage(userId, leadId, { connectionId, direction, source, phone, text, providerId, sentAt }) {
  const r = await execute(
    `INSERT IGNORE INTO inbox_messages (user_id, lead_id, connection_id, direction, source, phone, body, provider_id, sent_at, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [userId, leadId, connectionId || null, direction, source, phone, String(text || '').slice(0, 10000), providerId || null, sentAt || now(), now()]
  );
  return r.affectedRows === 1;
}

export async function isOutreachMessage(userId, providerId) {
  if (!providerId) return false;
  return Boolean(await queryOne('SELECT id FROM outreach_messages WHERE user_id = ? AND provider_id = ? LIMIT 1', [userId, providerId]));
}

export async function unreadCount(userId) {
  const r = await queryOne(
    "SELECT COUNT(DISTINCT lead_id) AS n FROM inbox_messages WHERE user_id = ? AND direction = 'in' AND read_at IS NULL",
    [userId]
  );
  return Number(r?.n || 0);
}

// Receipts can arrive out of order, so a message only ever moves forward through these.
const EARLIER = { delivered: [''], read: ['', 'delivered'], failed: [''] };

/** Record a delivery receipt on a message we sent. */
export async function setDelivery(userId, providerId, state, error = '') {
  const from = EARLIER[state];
  if (!from || !providerId) return;
  const apply = async () => {
    let hits = 0;
    for (const table of ['inbox_messages', 'outreach_messages']) {
      const r = await execute(
        `UPDATE ${table} SET delivery = ?, error = CASE WHEN ? = '' THEN error ELSE ? END
         WHERE user_id = ? AND provider_id = ? AND delivery IN (${from.map(() => '?').join(',')})`,
        [state, error, error.slice(0, 1000), userId, providerId, ...from]
      );
      hits += r.affectedRows;
    }
    return hits;
  };
  // A receipt can beat our own INSERT by a moment, so try once more.
  if (!(await apply())) {
    setTimeout(() => apply().catch((e) => console.error('Delivery receipt failed:', e.message)), 3000).unref();
  }
}

// Sent messages from both tables plus replies, for one user.
const ALL_MESSAGES = `
  SELECT id, 'outreach' AS origin, lead_id, 'out' AS direction, kind AS source, body, sent_at, connection_id, delivery
    FROM outreach_messages WHERE user_id = ? AND channel = 'whatsapp' AND status = 'sent'
  UNION ALL
  SELECT id, 'inbox', lead_id, direction, source, body, sent_at, connection_id, delivery
    FROM inbox_messages WHERE user_id = ?`;

/** One row per lead with WhatsApp messages, newest first. */
export async function listConversations(userId, { filter = 'all', search = '', limit = 50 } = {}) {
  const where = ['r.rn = 1'];
  const args = [];
  if (filter === 'unread') where.push('u.unread > 0');
  if (filter === 'replied') where.push('u.lead_id IS NOT NULL');
  if (search) {
    const like = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
    const digits = search.replace(/\D/g, '').slice(-10); // phone_norm holds the last 10 digits
    where.push(`(l.label LIKE ? OR l.contact_name LIKE ? OR l.city LIKE ?${digits.length >= 3 ? ' OR l.phone_norm LIKE ? OR l.phone LIKE ?' : ''})`);
    args.push(like, like, like);
    if (digits.length >= 3) args.push(`%${digits}%`, `%${digits}%`);
  }
  const rows = await query(
    `WITH m AS (${ALL_MESSAGES}),
          r AS (SELECT m.*, ROW_NUMBER() OVER (PARTITION BY lead_id ORDER BY sent_at DESC, id DESC) AS rn FROM m),
          u AS (SELECT lead_id, SUM(read_at IS NULL) AS unread FROM inbox_messages WHERE user_id = ? AND direction = 'in' GROUP BY lead_id)
     SELECT l.id AS lead_id, l.label, l.contact_name, l.phone, l.city, l.status, l.opted_out,
            r.direction, r.delivery, LEFT(r.body, 160) AS preview, r.sent_at, COALESCE(u.unread, 0) AS unread
     FROM r JOIN leads l ON l.id = r.lead_id AND l.user_id = ? LEFT JOIN u ON u.lead_id = r.lead_id
     WHERE ${where.join(' AND ')}
     ORDER BY r.sent_at DESC LIMIT ?`,
    [userId, userId, userId, userId, ...args, limit + 1]
  );
  return { items: rows.slice(0, limit).map((r) => ({ ...r, unread: Number(r.unread) })), more: rows.length > limit };
}

/** The newest messages with one lead, oldest first. Includes automatic messages that failed. */
export async function conversation(userId, leadId, limit = 300) {
  const rows = await query(
    `SELECT id, 'outreach' AS origin, 'out' AS direction, kind AS source, body, COALESCE(sent_at, updated_at) AS sent_at,
            connection_id, to_addr AS phone, CASE WHEN status = 'failed' THEN 'failed' ELSE delivery END AS delivery, error
       FROM outreach_messages WHERE user_id = ? AND lead_id = ? AND channel = 'whatsapp' AND status IN ('sent','failed')
     UNION ALL
     SELECT id, 'inbox', direction, source, body, sent_at, connection_id, phone, delivery, error
       FROM inbox_messages WHERE user_id = ? AND lead_id = ?
     ORDER BY sent_at DESC, id DESC LIMIT ?`,
    [userId, leadId, userId, leadId, limit]
  );
  return rows.reverse();
}

export async function markRead(userId, leadId) {
  await execute("UPDATE inbox_messages SET read_at = ? WHERE user_id = ? AND lead_id = ? AND direction = 'in' AND read_at IS NULL", [now(), userId, leadId]);
}
