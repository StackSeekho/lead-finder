// One place to create leads: duplicate detection across sources, a simple quality score with
// "opportunity" flags, an email domain check, and the tenant's outgoing webhook.
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import { query, queryOne, execute, now, logActivity } from './db.js';
import { normalizePhone } from './whatsapp.js';
import { safeFetch } from './netguard.js';

const DIRECTORY_HOSTS = /(^|\.)(google\.[a-z.]+|goo\.gl|indiamart\.com|tradeindia\.com|linkedin\.com|justdial\.com|sulekha\.com|apollo\.io|facebook\.com|instagram\.com|wa\.me|whatsapp\.com|youtube\.com|twitter\.com|x\.com)$/i;

/** The business's own domain from a website URL, or '' for directory/social links. */
export function businessDomain(url) {
  if (!url || !/^https?:\/\//i.test(url)) return '';
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    return DIRECTORY_HOSTS.test(host) ? '' : host;
  } catch {
    return '';
  }
}

/** Directory listings don't say whether the business has its own website. */
export const websiteUnknownFor = (source) => ['indiamart', 'tradeindia', 'linkedin', 'justdial', 'sulekha'].includes(source);

export const FLAG_LABELS = {
  no_website: 'No website',
  low_rating: 'Rating under 4',
  few_reviews: 'Under 20 reviews',
  has_phone: 'Has phone',
  has_email: 'Has email',
  closed: 'Closed',
};

/**
 * Score 0–100 for how contactable and established a lead is, plus flags.
 * Flags like "no website" or "low rating" are opportunities for tenants who sell
 * websites, SEO, reviews or marketing.
 */
export function scoreLead({ phone, email, contactName, website, domain, rating, reviews, status, websiteUnknown }) {
  const flags = [];
  let score = 0;
  if (phone) { score += 25; flags.push('has_phone'); }
  if (email) { score += 25; flags.push('has_email'); }
  if (contactName) score += 10;
  if (website || domain) score += 10;
  else if (!websiteUnknown) flags.push('no_website');
  if (rating != null && rating !== '') {
    const r = Number(rating);
    if (r >= 4) score += 10;
    else flags.push('low_rating');
  }
  if (reviews != null && reviews !== '') {
    const n = Number(reviews);
    if (n >= 100) score += 15;
    else if (n >= 20) score += 10;
    else flags.push('few_reviews');
  }
  if (status && !['OPERATIONAL', ''].includes(status)) {
    flags.push('closed');
    score = Math.max(0, score - 50);
  }
  return { score: Math.min(100, score), flags: flags.join(',') };
}

const mxCache = new Map();

/** 'valid' if the email's domain accepts mail (has MX or A records), 'invalid' if not, 'unknown' on DNS trouble. */
export async function checkEmail(email) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || '')) return email ? 'invalid' : '';
  const domain = email.split('@')[1].toLowerCase();
  const hit = mxCache.get(domain);
  if (hit && hit.at > Date.now() - 6 * 3600 * 1000) return hit.status;
  let status = 'unknown';
  try {
    const mx = await Promise.race([
      dns.resolveMx(domain),
      new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'ETIMEOUT' })), 5000)),
    ]);
    status = mx?.length ? 'valid' : 'invalid';
  } catch (e) {
    if (['ENOTFOUND', 'ENODATA', 'ESERVFAIL'].includes(e.code)) {
      // No MX: mail can still go to the domain's A record (RFC 5321), so check that before saying no.
      status = await dns.resolve4(domain).then((a) => (a.length ? 'valid' : 'invalid'), () => 'invalid');
    }
  }
  mxCache.set(domain, { status, at: Date.now() });
  return status;
}

/** An existing lead of this tenant with the same phone, email or website domain. */
export async function findDuplicate(userId, { phoneNorm, email, domain }) {
  const ors = [];
  const args = [userId];
  if (phoneNorm) { ors.push('phone_norm = ?'); args.push(phoneNorm); }
  if (email) { ors.push('LOWER(email) = ?'); args.push(email.toLowerCase()); }
  if (domain) { ors.push('domain = ?'); args.push(domain); }
  if (!ors.length) return null;
  return queryOne(`SELECT id, label, contact_name, source_type FROM leads WHERE user_id = ? AND (${ors.join(' OR ')}) ORDER BY id LIMIT 1`, args);
}

const LEAD_COLS = ['place_id', 'source_type', 'external_url', 'designation', 'label', 'contact_name', 'phone', 'email',
  'city', 'area', 'business_type', 'listings', 'personal_line', 'notes', 'source', 'status', 'fetched_at'];

/**
 * Insert a lead unless it duplicates one the tenant already has.
 * `signals` (website, rating, reviews, status) only feed the score and flags; they are not stored.
 * Returns { id, duplicate: boolean }.
 */
export async function insertLead(userId, data, { activity = '', signals = {}, allowDuplicate = false } = {}) {
  const phoneNorm = normalizePhone(data.phone);
  const email = (data.email || '').trim().toLowerCase();
  const domain = businessDomain(signals.website) || businessDomain(data.external_url);
  if (!allowDuplicate) {
    const dup = await findDuplicate(userId, { phoneNorm, email, domain });
    if (dup) return { id: dup.id, duplicate: true, existing: dup };
  }
  const emailStatus = email ? await checkEmail(email) : '';
  const { score, flags } = scoreLead({
    phone: phoneNorm, email: emailStatus === 'invalid' ? '' : email, contactName: data.contact_name,
    // a Maps/directory/social link is not the business's own website
    website: domain ? signals.website : '', domain, rating: signals.rating, reviews: signals.reviews, status: signals.status,
    websiteUnknown: websiteUnknownFor(data.source_type),
  });
  const ts = now();
  const row = {
    place_id: data.place_id || null,
    source_type: data.source_type || 'manual',
    external_url: data.external_url || '',
    designation: data.designation || '',
    label: data.label || '',
    contact_name: data.contact_name || '',
    phone: data.phone || '',
    email,
    city: data.city || '',
    area: data.area || '',
    business_type: data.business_type || '',
    listings: data.listings || '',
    personal_line: data.personal_line || '',
    notes: data.notes || '',
    source: data.source || '',
    status: data.status || 'New',
    fetched_at: data.fetched_at || ts,
  };
  const r = await execute(
    `INSERT INTO leads (user_id, ${LEAD_COLS.join(', ')}, phone_norm, domain, score, flags, email_status, created_at, updated_at)
     VALUES (?, ${LEAD_COLS.map(() => '?').join(', ')}, ?, ?, ?, ?, ?, ?, ?)`,
    [userId, ...LEAD_COLS.map((c) => row[c]), phoneNorm, domain, score, flags, emailStatus, ts, ts]
  );
  const id = Number(r.insertId);
  if (activity) await logActivity(userId, id, 'saved', activity);
  fireWebhook(userId, 'lead.created', { lead: { id, ...row, score, flags } });
  return { id, duplicate: false };
}

/** Recompute phone_norm, domain, email status and score after a lead is edited. */
export async function refreshLeadKeys(userId, leadId) {
  const l = await queryOne('SELECT * FROM leads WHERE id = ? AND user_id = ?', [leadId, userId]);
  if (!l) return;
  const phoneNorm = normalizePhone(l.phone);
  const domain = l.domain || businessDomain(l.external_url);
  const emailStatus = l.email ? (l.email_status && l.email_status !== 'unknown' ? l.email_status : await checkEmail(l.email)) : '';
  const prev = new Set((l.flags || '').split(',').filter(Boolean));
  const { score, flags } = scoreLead({
    phone: phoneNorm, email: emailStatus === 'invalid' ? '' : l.email, contactName: l.contact_name, domain,
    websiteUnknown: websiteUnknownFor(l.source_type),
    // keep rating-based flags computed when the lead was found
    rating: prev.has('low_rating') ? 3 : null, reviews: prev.has('few_reviews') ? 5 : null,
  });
  await execute('UPDATE leads SET phone_norm = ?, domain = ?, email_status = ?, score = GREATEST(score, ?), flags = ? WHERE id = ?',
    [phoneNorm, domain, emailStatus, score, flags, leadId]);
}

/** Fill phone_norm/domain/score for leads saved before these columns existed. */
export async function backfillLeadKeys() {
  const rows = await query(
    "SELECT id, user_id FROM leads WHERE (phone <> '' AND phone_norm = '') OR (score = 0 AND flags = '') LIMIT 5000"
  );
  for (const r of rows) await refreshLeadKeys(r.user_id, r.id).catch(() => {});
  if (rows.length) console.log(`Updated quality score for ${rows.length} existing leads.`);
}

// ---------- tenant webhooks ----------
/** POST an event to the tenant's webhook URL (if set), signed with HMAC-SHA256. Never throws. */
export async function fireWebhook(userId, event, data) {
  try {
    const u = await queryOne('SELECT webhook_url, webhook_secret FROM users WHERE id = ?', [userId]);
    if (!u?.webhook_url) return;
    const body = JSON.stringify({ event, sent_at: now(), data });
    const sig = crypto.createHmac('sha256', u.webhook_secret || '').update(body).digest('hex');
    const res = await safeFetch(u.webhook_url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'LeadFinder-Webhook/1.0', 'X-LF-Event': event, 'X-LF-Signature': `sha256=${sig}` },
      body,
      signal: AbortSignal.timeout(10000),
    }, 0);
    if (!res.ok) console.warn(`Webhook ${event} for user ${userId} got HTTP ${res.status}`);
  } catch (e) {
    console.warn(`Webhook ${event} for user ${userId} failed: ${e.message}`);
  }
}
