// Small client for Google Places API (New).
//  - Text Search:   POST https://places.googleapis.com/v1/places:searchText
//  - Place Details: GET  https://places.googleapis.com/v1/places/{id}
// Billing follows the field mask: phone, website and rating make a call bill at the Enterprise SKU.
// With no API key every call fails with a message that says where to add one.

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

  get hasKey() {
    return this.key !== '';
  }

  async call(url, fieldMask, body) {
    if (!this.hasKey) {
      throw Object.assign(new Error('Add a Google Places API key in Settings to load live details.'), { status: 400, code: 'missing_key' });
    }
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
    const body = { textQuery: query, pageSize: 20, regionCode: 'IN', languageCode: 'en' };
    if (pageToken) body.pageToken = pageToken;
    const json = await this.call('https://places.googleapis.com/v1/places:searchText', SEARCH_FIELDS, body);
    return { places: (json.places || []).map(normalize), next: json.nextPageToken || null };
  }

  /** Details for several place IDs in parallel. Failed IDs are left out. */
  async details(ids) {
    ids = [...new Set(ids.filter(validPlaceId))];
    if (!ids.length) return {};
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
