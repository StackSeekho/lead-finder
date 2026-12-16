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

function demoSourceResults(source, type, city, area) {
  const where = [area, city].filter(Boolean).join(', ');
  const capType = type.replace(/\b\w/g, (c) => c.toUpperCase());

  if (source === 'indiamart') {
    return ['Apex Industrial & Trading Co.', 'Shree Balaji Enterprises', 'Bharat Prime Suppliers', 'Metro Tradecorp India', 'Kisan & Sons Associates'].map((name, i) => ({
      id: `DEMO_indiamart_${i + 1}`,
      sourceType: 'indiamart',
      name: `[DEMO] ${name}`,
      address: `${where} • IndiaMART Supplier (${capType})`,
      designation: 'Sales & Bulk Inquiries',
      rating: Math.round((4.1 + (i % 4) * 0.2) * 10) / 10,
      reviews: 18 + i * 14,
      phone: `08048-0000${i}`,
      email: '',
      website: '',
      externalUrl: `https://dir.indiamart.com/search.mp?ss=${encodeURIComponent(`${type} ${city}`)}`,
      status: 'OPERATIONAL',
    }));
  }

  if (source === 'tradeindia') {
    return ['Navrang Trade Links', 'Vardhman Global Exports', 'Surya B2B Distributors', 'Continental Supply House', 'Pragati Commercials'].map((name, i) => ({
      id: `DEMO_tradeindia_${i + 1}`,
      sourceType: 'tradeindia',
      name: `[DEMO] ${name}`,
      address: `${where} • TradeIndia Member (${capType})`,
      designation: 'B2B Wholesale / Manufacturer',
      rating: null,
      reviews: null,
      phone: `01140-0000${i}`,
      email: '',
      website: '',
      externalUrl: `https://www.tradeindia.com/search.html?keyword=${encodeURIComponent(`${type} ${city}`)}`,
      status: 'OPERATIONAL',
    }));
  }

  if (source === 'justdial') {
    return ['Prime City Services', 'A1 Local Associates', 'Verma & Co. Enterprises', 'Sunrise Solutions Point', 'Royal Hub Ventures'].map((name, i) => ({
      id: `DEMO_justdial_${i + 1}`,
      sourceType: 'justdial',
      name: `[DEMO] ${name}`,
      address: `Main Road, ${where} • Justdial (${capType})`,
      designation: 'Local Business Listing',
      rating: Math.round((4.0 + (i % 5) * 0.2) * 10) / 10,
      reviews: 24 + i * 11,
      phone: `98110-0000${i}`,
      email: '',
      website: '',
      externalUrl: `https://www.justdial.com/${encodeURIComponent(city || 'India')}`,
      status: 'OPERATIONAL',
    }));
  }

  if (source === 'sulekha') {
    return ['UrbanCraft Specialists', 'ProServe India Partners', 'Elite Choice Consultants', 'Reliable Edge Services', 'MetroCare Providers'].map((name, i) => ({
      id: `DEMO_sulekha_${i + 1}`,
      sourceType: 'sulekha',
      name: `[DEMO] ${name}`,
      address: `${where} • Sulekha Verified (${capType})`,
      designation: 'Service Provider',
      rating: 4.3,
      reviews: 12 + i * 7,
      phone: `98200-0000${i}`,
      email: '',
      website: '',
      externalUrl: 'https://www.sulekha.com/',
      status: 'OPERATIONAL',
    }));
  }

  if (source === 'apollo') {
    return [
      { name: 'Siddharth Rao', title: `Founder & CEO • ${capType}`, email: 'siddharth@example-co.in' },
      { name: 'Meera Iyer', title: `VP Procurement • ${capType}`, email: 'meera@example-co.in' },
      { name: 'Karan Mehta', title: `Head of Operations • ${capType}`, email: 'karan@example-co.in' },
      { name: 'Ananya Gupta', title: `Director • ${capType}`, email: 'ananya@example-co.in' },
      { name: 'Rajesh Verma', title: `Managing Partner • ${capType}`, email: 'rajesh@example-co.in' },
    ].map((p, i) => ({
      id: `DEMO_apollo_${i + 1}`,
      sourceType: 'apollo',
      name: `[DEMO] ${p.name}`,
      address: `${p.title} • ${where}`,
      designation: p.title,
      rating: null,
      reviews: null,
      phone: '',
      email: p.email,
      website: 'https://example.com',
      externalUrl: 'https://app.apollo.io/',
      status: 'OPERATIONAL',
    }));
  }

  // linkedin
  return [
    { name: 'Rohan Malhotra', role: `Founder & Managing Partner • ${capType}` },
    { name: 'Priya Nair', role: `Head of Growth • ${capType}` },
    { name: 'Vikramaditya Joshi', role: `Director • ${capType}` },
    { name: 'Neha Kapoor', role: `Business Development Lead • ${capType}` },
    { name: 'Arjun Deshmukh', role: `Principal Consultant • ${capType}` },
  ].map((p, i) => ({
    id: `DEMO_linkedin_${i + 1}`,
    sourceType: 'linkedin',
    name: `[DEMO] ${p.name}`,
    address: `${p.role} • ${where}`,
    designation: p.role,
    rating: null,
    reviews: null,
    phone: '',
    email: '',
    website: '',
    externalUrl: `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${type} ${city}`)}`,
    status: 'OPERATIONAL',
  }));
}

export async function searchSource({ source, type, city, area, token, keys = {} }) {
  const where = [area, city].filter(Boolean).join(', ');
  const searchQuery = `${type} in ${where}`;

  if (source === 'google') {
    const placesKey = (keys.places || config.placesApiKey || '').trim();
    const places = new Places(placesKey);
    const result = await places.textSearch(searchQuery, token || null);
    return {
      source: 'google',
      demo: places.demo,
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
    if (!apolloKey) {
      return {
        source: 'apollo',
        demo: true,
        query: searchQuery,
        places: page > 1 ? [] : demoSourceResults('apollo', type, city, area),
        next: null,
      };
    }
    const res = await apolloSearch(apolloKey, type, city, area, page);
    return {
      source: 'apollo',
      demo: false,
      query: searchQuery,
      places: res.items,
      next: res.hasMore ? String(page + 1) : null,
    };
  }

  const serperKey = (keys.serper || config.serperApiKey || '').trim();
  if (!serperKey) {
    return {
      source,
      demo: true,
      query: searchQuery,
      places: page > 1 ? [] : demoSourceResults(source, type, city, area),
      next: null,
    };
  }

  const siteMap = {
    indiamart: 'site:indiamart.com',
    tradeindia: 'site:tradeindia.com',
    linkedin: '(site:linkedin.com/in OR site:linkedin.com/company)',
    justdial: 'site:justdial.com',
    sulekha: 'site:sulekha.com',
  };

  const organic = await serperSearch(serperKey, siteMap[source] || '', `${type} ${where}`, page);
  const items = organic.map((item) => {
    const text = `${item.title || ''} ${item.snippet || ''}`;
    return {
      id: stableId(source, item.link || item.title),
      sourceType: source,
      name: (item.title || '').replace(/\s*[-|]\s*(IndiaMART|TradeIndia|LinkedIn|Justdial|Sulekha).*$/i, '').trim() || item.title,
      address: item.snippet || where,
      designation: source === 'linkedin' ? 'LinkedIn Profile / Company' : `${SOURCE_META[source]?.label || source} Listing`,
      rating: null,
      reviews: null,
      phone: extractPhoneFromText(text),
      email: extractEmailFromText(text),
      website: item.link || '',
      externalUrl: item.link || '',
      status: 'OPERATIONAL',
    };
  });

  return {
    source,
    demo: false,
    query: searchQuery,
    places: items,
    next: items.length >= 10 ? String(page + 1) : null,
  };
}
