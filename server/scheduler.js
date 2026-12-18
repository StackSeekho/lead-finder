import { config } from './config.js';
import { decryptSecret } from './crypto.js';
import { query, queryOne, execute, now, logActivity } from './db.js';
import { searchSource, SOURCE_META, VALID_SOURCES } from './sources.js';
import { enrichLeadFromWebsite, enrichLeadFromHunter } from './enrich.js';
import { consumePlatform, searchUsesPlatform } from './quota.js';
import { insertLead } from './leads-core.js';
import { writePersonalLine } from './ai.js';
import { localNow, zonedToUtc, addDays, validTimezone, validHm } from './tz.js';
import { outreachTick, sendDue, imapTick } from './outreach.js';

/**
 * Next run at the rule's local run time ("08:00" in the tenant's timezone).
 * After a run, daily rules skip to tomorrow, every_3_days to 3 days later, weekly to 7 days later.
 */
export function nextRunIso(frequency, runTime = '08:00', tz = 'Asia/Kolkata', afterRun = false) {
  const zone = validTimezone(tz) ? tz : 'Asia/Kolkata';
  const hm = validHm(runTime) ? runTime : '08:00';
  const gapDays = frequency === 'weekly' ? 7 : frequency === 'every_3_days' ? 3 : 1;
  const today = localNow(zone).date;
  let day = afterRun ? addDays(today, gapDays) : today;
  let at = zonedToUtc(day, hm, zone);
  while (at.getTime() <= Date.now()) {
    day = addDays(day, 1);
    at = zonedToUtc(day, hm, zone);
  }
  return at.toISOString();
}

export function parseAreas(raw) {
  return [...new Set(String(raw || '').split(/[\n,;]+/).map((a) => a.trim()).filter(Boolean))].slice(0, 200);
}

export async function tenantTimezone(userId) {
  const row = await queryOne('SELECT timezone FROM outreach_settings WHERE user_id = ?', [userId]);
  return row?.timezone && validTimezone(row.timezone) ? row.timezone : 'Asia/Kolkata';
}

export async function runAutomationForUser(userId) {
  const rule = await queryOne('SELECT * FROM automation_rules WHERE user_id = ?', [userId]);
  const user = await queryOne('SELECT * FROM users WHERE id = ?', [userId]);
  if (!rule || !user) {
    throw new Error('Automation rule not configured yet.');
  }

  let sources = [];
  try {
    sources = JSON.parse(rule.sources || '[]').filter((s) => VALID_SOURCES.includes(s));
  } catch {
    sources = [];
  }
  if (!sources.length) sources = ['google'];

  const keys = {
    places: decryptSecret(user.places_api_key),
    serper: decryptSecret(user.serper_api_key),
    apollo: decryptSecret(user.apollo_api_key),
    hunter: decryptSecret(user.hunter_api_key) || config.hunterApiKey,
  };

  const type = rule.business_type || user.business_type || 'real estate agent';
  const city = rule.city || user.target_city || 'Gurgaon';
  const area = rule.area || user.target_area || '';
  const maxPerRun = Math.min(50, Math.max(1, Number(rule.max_per_run) || 20));

  // Locality sweep: work through the area list a few at a time, so a big city isn't capped
  // at one search's 60 results. Each run continues where the last one stopped.
  const areaList = parseAreas(rule.areas);
  const perRun = Math.min(10, Math.max(1, Number(rule.areas_per_run) || 3));
  let cursor = Number(rule.area_cursor) || 0;
  const runAreas = [];
  if (areaList.length) {
    for (let i = 0; i < Math.min(perRun, areaList.length); i += 1) runAreas.push(areaList[(cursor + i) % areaList.length]);
    cursor = (cursor + runAreas.length) % areaList.length;
  } else {
    runAreas.push(area);
  }

  let foundCount = 0;
  let savedCount = 0;
  let enrichedCount = 0;
  const errors = [];
  const newLeadIds = [];

  for (const searchArea of runAreas) for (const source of sources) {
    if (savedCount >= maxPerRun) break;
    try {
      const userKeys = { places: keys.places, serper: keys.serper, apollo: keys.apollo };
      if (searchUsesPlatform(source, userKeys)) await consumePlatform(userId, 'search');
      const res = await searchSource({ source, type, city, area: searchArea, token: null, keys });
      const items = res.places || [];
      foundCount += items.length;

      for (const p of items) {
        if (savedCount >= maxPerRun) break;
        const existing = await queryOne('SELECT id FROM leads WHERE user_id = ? AND place_id = ?', [userId, p.id]);
        if (existing) continue;

        let email = p.email || '';
        let phone = p.phone || '';
        let contactName = source === 'linkedin' || source === 'apollo' ? p.name : '';

        if (rule.auto_enrich && p.website && (!email || !phone)) {
          const web = await enrichLeadFromWebsite(p.website);
          email = email || web.email;
          phone = phone || web.phone;
          if (!email && keys.hunter) {
            const h = await enrichLeadFromHunter(p.website, keys.hunter);
            email = email || h.email;
            contactName = contactName || h.contactName;
          }
          if (email || phone) enrichedCount += 1;
        }

        const sourceLabel = SOURCE_META[source]?.label || source;
        const out = await insertLead(userId, {
          place_id: p.id, source_type: source, external_url: p.externalUrl || p.mapsUrl || p.website || '',
          designation: p.designation || '', label: p.name || '', contact_name: contactName, phone, email,
          city, area: searchArea, business_type: type, source: sourceLabel, status: 'New',
        }, {
          activity: `Auto-Pilot (${sourceLabel}): ${type} in ${[searchArea, city].filter(Boolean).join(', ')}`,
          signals: { website: p.website, rating: p.rating, reviews: p.reviews, status: p.status },
        });
        if (out.duplicate) continue;
        newLeadIds.push(out.id);
        savedCount += 1;
      }
    } catch (err) {
      errors.push(`${source}${searchArea ? ` (${searchArea})` : ''}: ${err.message}`);
    }
  }

  if (areaList.length) await execute('UPDATE automation_rules SET area_cursor = ? WHERE id = ?', [cursor, rule.id]);

  // Optional: write a personal opening line for each new lead with AI.
  let aiCount = 0;
  if (rule.ai_personal_line && newLeadIds.length) {
    for (const id of newLeadIds.slice(0, 20)) {
      try {
        await writePersonalLine(userId, id, { onlyIfEmpty: true });
        aiCount += 1;
      } catch (e) {
        errors.push(`AI line: ${e.message}`);
        break; // a missing key or quota would fail every lead the same way
      }
    }
  }

  const runAt = now();
  const nextAt = nextRunIso(rule.frequency, rule.run_time, await tenantTimezone(userId), true);
  await execute('UPDATE automation_rules SET last_run_at = ?, next_run_at = ?, updated_at = ? WHERE id = ?', [runAt, nextAt, runAt, rule.id]);

  const status = errors.length && savedCount === 0 ? 'error' : errors.length ? 'partial' : 'ok';
  const areasScanned = (runAreas.filter(Boolean).join(', ') || city || '').slice(0, 500);
  await execute(
    'INSERT INTO automation_runs (user_id, rule_id, status, found_count, saved_count, enriched_count, areas_scanned, error_message, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
    [userId, rule.id, status, foundCount, savedCount, enrichedCount, areasScanned, errors.join(' | ').slice(0, 1000), runAt]
  );

  return { status, foundCount, savedCount, enrichedCount, aiCount, areas: runAreas.filter(Boolean), error: errors.join(' | ') };
}

let timer = null;
let busy = false;
let tickCount = 0;

async function automationTick() {
  const due = await query(
    'SELECT id, user_id, next_run_at FROM automation_rules WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at <= ?',
    [now()]
  );
  for (const row of due) {
    // Claim the run so a second server process can't run it too.
    const claim = await execute(
      'UPDATE automation_rules SET next_run_at = ? WHERE id = ? AND next_run_at = ?',
      [new Date(Date.now() + 3600 * 1000).toISOString(), row.id, row.next_run_at]
    );
    if (claim.affectedRows !== 1) continue;
    await runAutomationForUser(row.user_id).catch((e) => console.error('Auto-Pilot error for user', row.user_id, e));
  }
}

async function tick() {
  if (busy) return;
  busy = true;
  tickCount += 1;
  try {
    await automationTick().catch((e) => console.error('Auto-Pilot tick error:', e));
    await outreachTick().catch((e) => console.error('Outreach tick error:', e));
    await sendDue().catch((e) => console.error('Outreach send error:', e));
    if (tickCount % 5 === 1) await imapTick().catch((e) => console.error('IMAP tick error:', e));
  } finally {
    busy = false;
  }
}

export function startScheduler() {
  if (timer) return;
  timer = setInterval(tick, 60 * 1000);
  setTimeout(tick, 5000);
}
