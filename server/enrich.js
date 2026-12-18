import { safeFetch } from './netguard.js';

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const PHONE_RE = /(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}|0\d{2,4}[\s-]?\d{6,8}/g;
const SKIP_EMAILS = ['example.com', 'sentry.io', 'wixpress.com', 'wordpress.com', 'schema.org'];

function extractContacts(html) {
  const emails = new Set();
  const phones = new Set();

  for (const m of html.matchAll(/mailto:([^"'\s?>]+)/gi)) {
    const e = m[1].trim().toLowerCase();
    if (e.includes('@') && !SKIP_EMAILS.some((s) => e.endsWith(s))) emails.add(e);
  }
  for (const m of html.matchAll(EMAIL_RE)) {
    const e = m[0].trim().toLowerCase();
    if (!SKIP_EMAILS.some((s) => e.endsWith(s)) && !/\.(png|jpg|jpeg|svg|webp|css|js)$/i.test(e)) {
      emails.add(e);
    }
  }
  for (const m of html.matchAll(/tel:([^"'\s?>]+)/gi)) {
    const p = m[1].trim();
    if (p.replace(/\D/g, '').length >= 8) phones.add(p);
  }
  for (const m of html.matchAll(PHONE_RE)) {
    phones.add(m[0].trim());
  }

  return {
    email: [...emails][0] || '',
    phone: [...phones][0] || '',
  };
}

async function fetchHtml(url) {
  const res = await safeFetch(url, {
    headers: { 'User-Agent': 'LeadFinderBot/1.0 (+contact-enrichment)' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return '';
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('text/html')) return '';
  return (await res.text()).slice(0, 350000);
}

export async function enrichLeadFromWebsite(rawUrl) {
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return { email: '', phone: '' };
  let base;
  try {
    base = new URL(rawUrl);
  } catch {
    return { email: '', phone: '' };
  }

  // Skip directory domains — we want the business's own website.
  if (/(google\.com|indiamart\.com|tradeindia\.com|linkedin\.com|justdial\.com|sulekha\.com|apollo\.io)/i.test(base.hostname)) {
    return { email: '', phone: '' };
  }

  try {
    const homeHtml = await fetchHtml(base.href);
    let found = extractContacts(homeHtml);
    if (!found.email || !found.phone) {
      const contactUrl = `${base.origin}/contact`;
      const contactHtml = await fetchHtml(contactUrl).catch(() => '');
      if (contactHtml) {
        const cFound = extractContacts(contactHtml);
        found = {
          email: found.email || cFound.email,
          phone: found.phone || cFound.phone,
        };
      }
    }
    return found;
  } catch {
    return { email: '', phone: '' };
  }
}

export async function enrichLeadFromHunter(rawUrl, hunterKey) {
  if (!hunterKey || !rawUrl || !/^https?:\/\//i.test(rawUrl)) return { email: '', contactName: '' };
  let domain;
  try {
    domain = new URL(rawUrl).hostname.replace(/^www\./, '');
  } catch {
    return { email: '', contactName: '' };
  }
  if (/(google\.com|indiamart\.com|tradeindia\.com|linkedin\.com|justdial\.com|sulekha\.com)/i.test(domain)) {
    return { email: '', contactName: '' };
  }

  try {
    const res = await fetch(
      `https://api.hunter.io/v2/domain-search?domain=${encodeURIComponent(domain)}&limit=1&api_key=${encodeURIComponent(hunterKey)}`,
      { signal: AbortSignal.timeout(12000) }
    );
    const json = await res.json().catch(() => ({}));
    const first = json?.data?.emails?.[0];
    if (!first?.value) return { email: '', contactName: '' };
    return {
      email: first.value,
      contactName: [first.first_name, first.last_name].filter(Boolean).join(' '),
    };
  } catch {
    return { email: '', contactName: '' };
  }
}
