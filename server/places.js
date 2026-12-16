// Small client for Google Places API (New).
//  - Text Search:   POST https://places.googleapis.com/v1/places:searchText
//  - Place Details: GET  https://places.googleapis.com/v1/places/{id}
// Billing follows the field mask: phone, website and rating make a call bill at the Enterprise SKU.
// With no API key the client runs in demo mode and returns fake sample data.

const SEARCH_FIELDS = 'places.id,places.displayName,places.formattedAddress,places.rating,places.userRatingCount,' +
  'places.websiteUri,places.nationalPhoneNumber,places.internationalPhoneNumber,places.googleMapsUri,places.businessStatus,nextPageToken';
const DETAIL_FIELDS = 'id,displayName,formattedAddress,rating,userRatingCount,websiteUri,' +
  'nationalPhoneNumber,internationalPhoneNumber,googleMapsUri,businessStatus';

export const validPlaceId = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{10,300}$/.test(id);

function normalize(p) {
  return {
    id: p.id ?? '',
    name: p.displayName?.text ?? '',
    address: p.formattedAddress ?? '',
    rating: p.rating ?? null,
    reviews: p.userRatingCount ?? null,
    website: p.websiteUri ?? '',
    phone: p.nationalPhoneNumber ?? '',
    phoneIntl: p.internationalPhoneNumber ?? '',
    mapsUrl: p.googleMapsUri ?? '',
    status: p.businessStatus ?? '',
  };
}

export class Places {
  constructor(key) {
    this.key = (key || '').trim();
  }

  get demo() {
    return this.key === '';
  }

  async call(url, fieldMask, body) {
    const res = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: {
        'X-Goog-Api-Key': this.key,
        'X-Goog-FieldMask': fieldMask,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error('Google Places error: ' + (json?.error?.message || `HTTP ${res.status}`));
    }
    return json;
  }

  async textSearch(query, pageToken) {
    if (this.demo) return demoSearch(query, pageToken);
    const body = { textQuery: query, pageSize: 20, regionCode: 'IN', languageCode: 'en' };
    if (pageToken) body.pageToken = pageToken;
    const json = await this.call('https://places.googleapis.com/v1/places:searchText', SEARCH_FIELDS, body);
    return { places: (json.places || []).map(normalize), next: json.nextPageToken || null };
  }

  /** Details for several place IDs in parallel. Failed IDs are left out. */
  async details(ids) {
    ids = [...new Set(ids.filter(validPlaceId))];
    if (!ids.length) return {};
    if (this.demo) return demoDetails(ids);
    const out = {};
    const results = await Promise.allSettled(
      ids.map((id) => this.call('https://places.googleapis.com/v1/places/' + encodeURIComponent(id), DETAIL_FIELDS)),
    );
    results.forEach((r, i) => {
      if (r.status === 'fulfilled') out[ids[i]] = normalize(r.value);
    });
    if (!Object.keys(out).length && results[0]?.status === 'rejected') throw results[0].reason;
    return out;
  }
}

// ---------- demo data: these businesses do not exist ----------
function demoAll(city = 'Gurgaon', area = '') {
  const where = [area, city].filter(Boolean).join(', ');
  const names = ['Sample Realty', 'Demo Properties', 'Example Homes', 'Test Estates', 'Placeholder Realtors',
    'Mock Buildwell Associates', 'Specimen Property Point', 'Dummy Dream Homes'];
  return names.map((n, i) => ({
    id: 'DEMO_place_' + String(i + 1).padStart(4, '0'),
    name: `[DEMO] ${n}`,
    address: `Shop ${10 + i}, Main Market, ${where}, India`,
    rating: Math.round((3.6 + (i % 5) * 0.3) * 10) / 10,
    reviews: 5 + i * 17,
    website: i % 2 ? '' : 'https://example.com/',
    phone: `00000 0000${i}`,
    phoneIntl: `+91 00000 0000${i}`,
    mapsUrl: '',
    status: 'OPERATIONAL',
  }));
}

function demoSearch(query, token) {
  let city = 'Gurgaon';
  let area = '';
  const m = / in (.+)$/i.exec(query);
  if (m) {
    const parts = m[1].split(',').map((s) => s.trim()).filter(Boolean);
    city = parts.pop() || city;
    area = parts.join(', ');
  }
  const all = demoAll(city, area);
  return token === 'DEMO_PAGE_2' ? { places: all.slice(5), next: null } : { places: all.slice(0, 5), next: 'DEMO_PAGE_2' };
}

function demoDetails(ids) {
  const out = {};
  for (const p of demoAll()) if (ids.includes(p.id)) out[p.id] = p;
  return out;
}
