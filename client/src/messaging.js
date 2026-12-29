// Fill a template for one lead. {name} falls back from contact person to your label to Google's name.
export function fillTemplate(text, lead, google, myName, extra = {}) {
  const vals = {
    name: lead.contact_name || lead.label || google?.name || '',
    business: lead.label || google?.name || '',
    city: lead.city || '',
    area: lead.area || '',
    personal_line: lead.personal_line || '',
    my_name: myName || '',
    company: extra.companyName || '',
    booking_link: extra.bookingLink || '',
  };
  let t = text || '';
  if (!vals.name) t = t.replace(/ ?\{name\}/g, '');
  if (!vals.personal_line) t = t.replace(/\{personal_line\}\n{0,2}/g, '');
  return t.replace(/\{(name|business|city|area|personal_line|my_name|company|booking_link)\}/g, (_, k) => vals[k]);
}

// Digits for wa.me. 10-digit Indian numbers get 91 in front.
export function waNumber(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 11 && d[0] === '0') d = d.slice(1);
  if (d.length === 10) d = '91' + d;
  return d.length >= 11 ? d : '';
}

export function waLink(phone, text) {
  const n = waNumber(phone);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : '';
}

export function mailLink(email, subject, body) {
  return `mailto:${encodeURIComponent(email).replace(/%40/g, '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : '');

export function hostOf(u) {
  try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; }
}

const LISTING_HOSTS = /(^|\.)(google\.[a-z.]+|goo\.gl|indiamart\.com|tradeindia\.com|linkedin\.com|justdial\.com|sulekha\.com|apollo\.io)$/i;
/** The URL if it is a business's own site, '' for Maps and directory links. */
export const ownWebsite = (u) => (safeUrl(u) && !LISTING_HOSTS.test(hostOf(u)) ? u : '');

/** Directory listings don't say whether the business has its own website. */
export const websiteUnknownFor = (source) => ['indiamart', 'tradeindia', 'linkedin', 'justdial', 'sulekha'].includes(source);

export function fmtDate(iso, withYear = false) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), hour: 'numeric', minute: '2-digit' });
}
