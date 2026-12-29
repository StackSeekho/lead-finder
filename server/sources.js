import crypto from 'node:crypto';
import { config } from './config.js';
import { Places } from './places.js';

export const SOURCE_META = {
  google: { id: 'google', label: 'Google Maps', short: 'Google' },
  indiamart: { id: 'indiamart', label: 'IndiaMART', short: 'IndiaMART' },
  tradeindia: { id: 'tradeindia', label: 'TradeIndia', short: 'TradeIndia' },
  linkedin: { id: 'linkedin', label: 'LinkedIn', short: 'LinkedIn' },
  justdial: { id: 'justdial', label: 'Justdial', short: 'Justdial' },
  sulekha: { id: 'sulekha', label: 'Sulekha', short: 'Sulekha' },
  apollo: { id: 'apollo', label: 'Apollo.io', short: 'Apollo' },
};

export const VALID_SOURCES = Object.keys(SOURCE_META);

export function directPortalLinks({ type, city, area }) {
  const q = [type, area, city].filter(Boolean).join(' ');
  const citySlug = (city || 'india').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const typeSlug = (type || '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return {
    indiamart: `https://dir.indiamart.com/search.mp?ss=${encodeURIComponent(q)}`,
    tradeindia: `https://www.tradeindia.com/search.html?keyword=${encodeURIComponent(q)}`,
    linkedinCompanies: `https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(q)}`,
    linkedinPeople: `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(q)}`,
    justdial: `https://www.justdial.com/${encodeURIComponent(city || 'India')}/${encodeURIComponent(typeSlug)}`,
    sulekha: `https://www.sulekha.com/${encodeURIComponent(typeSlug)}/${encodeURIComponent(citySlug)}`,
  };
}

function stableId(prefix, key) {
  return `${prefix}_${crypto.createHash('sha1').update(String(key)).digest('hex').slice(0, 16)}`;
}

function extractPhoneFromText(text) {
  const m = /(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}|0\d{2,4}[\s-]?\d{6,8}/.exec(text || '');
  return m ? m[0].trim() : '';
}

function extractEmailFromText(text) {
  const m = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.exec(text || '');
  return m ? m[0].toLowerCase() : '';
}

async function serperSearch(apiKey, siteFilter, query, page = 1) {
  const res = await fetch('https://google.serper.dev/search', {
    method: 'POST',
    headers: {
      'X-API-KEY': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      q: `${siteFilter} ${query}`,
      gl: 'in',
      num: 10,
      page,
    }),
    signal: AbortSignal.timeout(20000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.message || `Serper error (HTTP ${res.status})`);
  }
  return json.organic || [];
}

async function apolloSearch(apiKey, type, city, area, page = 1) {
  const res = await fetch('https://api.apollo.io/api/v1/mixed_people/api_search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-cache',
      'X-Api-Key': apiKey,
    },
    body: JSON.stringify({
      q_keywords: [type, area].filter(Boolean).join(' '),
      person_locations: city ? [city] : [],
      page,
      per_page: 10,
    }),
    signal: AbortSignal.timeout(20000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.error || json?.message || `Apollo error (HTTP ${res.status})`);
  }
  const people = json.people || [];
  return {
    items: people.map((p) => ({
      id: stableId('apollo', p.id || p.linkedin_url || `${p.name}-${p.organization?.name || ''}`),
      sourceType: 'apollo',
      name: p.name || [p.first_name, p.last_name].filter(Boolean).join(' ') || 'Unknown Contact',
      address: [p.organization?.name, p.city || city].filter(Boolean).join(' • '),
      designation: p.title || 'Decision Maker',
      rating: null,
      reviews: null,
      phone: p.phone_numbers?.[0]?.sanitized_number || '',
      email: p.email || '',
      website: p.organization?.website_url || '',
      externalUrl: p.linkedin_url || p.organization?.website_url || '',
      status: 'OPERATIONAL',
    })),
    hasMore: people.length >= 10,
  };
}

/** Error for a source that has no API key yet. The UI links it to Settings. */
export function missingKeyError(source, keyName) {
  const err = new Error(`${SOURCE_META[source]?.label || source} search needs your ${keyName} API key. Add it in Settings to get real leads.`);
  err.status = 400;
  err.code = 'missing_key';
  return err;
}

// How to find single-business pages on each site. Category and product pages
// ("Top Estate Agents in Gurgaon") are not leads, so they are searched around and dropped.
const PORTALS = {
  indiamart: {
    site: 'site:www.indiamart.com -inurl:proddetail -inurl:impcat',
    page: (u) => {
      const m = /^\/([a-z0-9][a-z0-9_-]*)(?:\/|$)/i.exec(u.pathname);
      if (!/^(www\.|m\.)?indiamart\.com$/i.test(u.hostname) || !m) return '';
      if (/^(proddetail|impcat|city|cities|suppliers?|company|search|isearch|industry|help|corporate|blog|messages)$/i.test(m[1])) return '';
      return `https://www.indiamart.com/${m[1].toLowerCase()}/`;
    },
  },
  tradeindia: {
    site: 'site:tradeindia.com "Company Profile"',
    page: (u) => {
      const m = /^\/([a-z0-9-]+-\d{4,})(?:\/|$)/i.exec(u.pathname);
      return m ? `https://www.tradeindia.com/${m[1].toLowerCase()}/` : '';
    },
  },
  justdial: {
    site: 'site:justdial.com inurl:BZDET',
    page: (u) => (/_BZDET/i.test(u.pathname) ? u.origin + u.pathname : ''),
  },
  sulekha: {
    site: 'site:sulekha.com inurl:contact-address',
    page: (u) => (/-contact-address\/?$/i.test(u.pathname) ? u.origin + u.pathname : ''),
  },
  linkedin: {
    site: '(site:linkedin.com/in OR site:linkedin.com/company)',
    page: (u) => (/^\/(in|company)\/[^/]+/i.test(u.pathname) ? u.origin + u.pathname : ''),
  },
};

/** The page's clean URL if it is about one business or person, else ''. */
export function businessPageUrl(source, link) {
  try {
    return PORTALS[source].page(new URL(link));
  } catch {
    return '';
  }
}

export function cleanListingName(title) {
  const name = String(title || '')
    .replace(/\s*[-|–]\s*(IndiaMART|TradeIndia|LinkedIn|Justdial|Sulekha).*$/i, '')
    .replace(/\s*[-|–]\s*Company Profile.*$/i, '')
    .replace(/\s*[-–]\s*(Service Provider|Manufacturer|Wholesaler|Wholesale|Retailer|Supplier|Trader|Exporter|Importer|Distributor)\b.*\bfrom\b.*$/i, '')
    .replace(/\s+from\s+[^,]+,\s*India\s*$/i, '')
    .replace(/\s+in\s+[^,]+,.*(India|\d{6})\s*$/i, '')
    .replace(/\s+in\s+[^,]+,\s*[A-Za-z ]+$/i, '')
    .trim();
  return name || String(title || '').trim();
}

export async function searchSource({ source, type, city, area, token, keys = {} }) {
  const where = [area, city].filter(Boolean).join(', ');
  const searchQuery = `${type} in ${where}`;

  if (source === 'google') {
    const placesKey = (keys.places || config.placesApiKey || '').trim();
    if (!placesKey) throw missingKeyError('google', 'Google Places');
    const places = new Places(placesKey);
    const result = await places.textSearch(searchQuery, token || null);
    return {
      source: 'google',
      query: searchQuery,
      places: result.places.map((p) => ({
        ...p,
        sourceType: 'google',
        externalUrl: p.mapsUrl || '',
        designation: '',
        email: '',
      })),
      next: result.next,
    };
  }

  const page = Math.max(1, parseInt(token, 10) || 1);

  if (source === 'apollo') {
    const apolloKey = (keys.apollo || config.apolloApiKey || '').trim();
    if (!apolloKey) throw missingKeyError('apollo', 'Apollo.io');
    const res = await apolloSearch(apolloKey, type, city, area, page);
    return {
      source: 'apollo',
      query: searchQuery,
      places: res.items,
      next: res.hasMore ? String(page + 1) : null,
    };
  }

  const serperKey = (keys.serper || config.serperApiKey || '').trim();
  if (!serperKey) throw missingKeyError(source, 'Serper.dev');

  const organic = await serperSearch(serperKey, PORTALS[source].site, `${type} ${where}`, page);
  const seen = new Set();
  const items = organic.flatMap((item) => {
    const link = businessPageUrl(source, item.link);
    if (!link || seen.has(link)) return [];
    seen.add(link);
    const text = `${item.title || ''} ${item.snippet || ''}`;
    return [{
      id: stableId(source, link),
      sourceType: source,
      name: cleanListingName(item.title),
      address: item.snippet || where,
      designation: source === 'linkedin' ? 'LinkedIn Profile / Company' : `${SOURCE_META[source]?.label || source} Listing`,
      rating: null,
      reviews: null,
      phone: extractPhoneFromText(text),
      email: extractEmailFromText(text),
      website: '', // the listing page is not the business's own website
      externalUrl: link,
      status: 'OPERATIONAL',
    }];
  });

  return {
    source,
    query: searchQuery,
    places: items,
    next: organic.length >= 10 ? String(page + 1) : null,
  };
}
