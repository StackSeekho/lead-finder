// Email over the tenant's own SMTP server, and reply detection over their IMAP inbox.
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';

const transports = new Map();

function transportFor(s) {
  const key = crypto.createHash('sha1')
    .update([s.smtp_host, s.smtp_port, s.smtp_secure, s.smtp_user, s.smtpPass].join('|')).digest('hex');
  const cached = transports.get(s.user_id);
  if (cached?.key === key) return cached.t;
  cached?.t.close();
  const t = nodemailer.createTransport({
    host: s.smtp_host,
    port: Number(s.smtp_port) || 587,
    secure: Boolean(s.smtp_secure),
    auth: s.smtp_user ? { user: s.smtp_user, pass: s.smtpPass } : undefined,
    connectionTimeout: 20000,
    greetingTimeout: 15000,
    socketTimeout: 30000,
  });
  transports.set(s.user_id, { key, t });
  return t;
}

export function smtpReady(s) {
  return Boolean(s.smtp_host && s.from_email);
}

export async function verifySmtp(s) {
  await transportFor(s).verify();
}

/** Send one plain-text email. Returns the Message-ID used, so replies can be matched later. */
export async function sendEmail(s, { to, subject, text }) {
  const from = s.from_email;
  const domain = from.split('@')[1] || 'localhost';
  const messageId = `<lf.${Date.now().toString(36)}.${crypto.randomBytes(6).toString('hex')}@${domain}>`;
  await transportFor(s).sendMail({
    from: s.from_name ? { name: s.from_name, address: from } : from,
    to,
    subject,
    text,
    messageId,
    headers: {
      'List-Unsubscribe': `<mailto:${from}?subject=unsubscribe>`,
    },
  });
  return messageId;
}

export function imapReady(s) {
  return Boolean(s.imap_enabled && s.imap_host && s.imap_user && s.imapPass);
}

function imapClient(s) {
  return new ImapFlow({
    host: s.imap_host,
    port: Number(s.imap_port) || 993,
    secure: Boolean(s.imap_secure),
    auth: { user: s.imap_user, pass: s.imapPass },
    logger: false,
    socketTimeout: 60000,
  });
}

export async function verifyImap(s) {
  const client = imapClient(s);
  await client.connect();
  await client.logout();
}

function headerValue(raw, name) {
  const re = new RegExp(`^${name}:\\s*([\\s\\S]*?)(?=\\r?\\n[^\\s]|$)`, 'im');
  const m = re.exec(raw || '');
  return m ? m[1].replace(/\r?\n\s+/g, ' ').trim() : '';
}

/**
 * New messages in INBOX since the last check. On the first check (or if the mailbox was
 * reset) it only records where the inbox is, so old mail is never treated as replies.
 * Returns { messages, uidvalidity, lastUid }.
 */
export async function fetchNewMail(s) {
  const client = imapClient(s);
  await client.connect();
  const out = [];
  let uidvalidity = s.imap_uidvalidity;
  let lastUid = Number(s.imap_last_uid) || 0;
  const lock = await client.getMailboxLock('INBOX');
  try {
    const box = client.mailbox;
    const currentValidity = String(box.uidValidity);
    const firstRun = !uidvalidity || uidvalidity !== currentValidity || !lastUid;
    if (firstRun) {
      uidvalidity = currentValidity;
      lastUid = Math.max(0, Number(box.uidNext) - 1);
      return { messages: [], uidvalidity, lastUid };
    }
    for await (const msg of client.fetch(
      `${lastUid + 1}:*`,
      { uid: true, envelope: true, headers: ['in-reply-to', 'references', 'auto-submitted', 'x-autoreply'], source: { start: 0, maxLength: 6000 } },
      { uid: true }
    )) {
      if (msg.uid <= lastUid) continue;
      lastUid = Math.max(lastUid, msg.uid);
      const headers = msg.headers ? msg.headers.toString('utf8') : '';
      const source = msg.source ? msg.source.toString('utf8') : '';
      const bodyStart = source.search(/\r?\n\r?\n/);
      out.push({
        uid: msg.uid,
        from: (msg.envelope?.from?.[0]?.address || '').toLowerCase(),
        fromName: msg.envelope?.from?.[0]?.name || '',
        subject: msg.envelope?.subject || '',
        inReplyTo: headerValue(headers, 'in-reply-to'),
        references: headerValue(headers, 'references'),
        autoReply: Boolean(headerValue(headers, 'x-autoreply'))
          || /auto-(replied|generated)/i.test(headerValue(headers, 'auto-submitted')),
        snippet: bodyStart >= 0 ? source.slice(bodyStart).replace(/\s+/g, ' ').trim().slice(0, 600) : '',
      });
    }
  } finally {
    lock.release();
    await client.logout().catch(() => {});
  }
  return { messages: out, uidvalidity, lastUid };
}
