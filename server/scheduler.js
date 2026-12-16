import { config } from './config.js';
import { decryptSecret } from './crypto.js';
import { query, queryOne, execute, now, logActivity } from './db.js';
import { searchSource, SOURCE_META, VALID_SOURCES } from './sources.js';
import { enrichLeadFromWebsite, enrichLeadFromHunter } from './enrich.js';

export function nextRunIso(frequency) {
  const hours = frequency === 'weekly' ? 168 : frequency === 'every_3_days' ? 72 : 24;
  return new Date(Date.now() + hours * 3600 * 1000).toISOString();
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

  let foundCount = 0;
  let savedCount = 0;
  let enrichedCount = 0;
  const errors = [];

  for (const source of sources) {
    if (savedCount >= maxPerRun) break;
    try {
      const res = await searchSource({ source, type, city, area, token: null, keys });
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
        const ins = await execute(
          `INSERT INTO leads (user_id, place_id, source_type, external_url, designation, label, contact_name, phone, email, city, area, business_type, listings, personal_line, notes, source, status, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [
            userId, p.id, source, p.externalUrl || p.mapsUrl || p.website || '', p.designation || '',
            p.name || '', contactName, phone, email,
            city, area, type, '', '', '', sourceLabel, 'New', now(), now(),
          ]
        );
        await logActivity(userId, Number(ins.insertId), 'saved', `Auto-Pilot (${sourceLabel}): ${type} in ${[area, city].filter(Boolean).join(', ')}`);
        savedCount += 1;
      }
    } catch (err) {
      errors.push(`${source}: ${err.message}`);
    }
  }

  const runAt = now();
  const nextAt = nextRunIso(rule.frequency);
  await execute('UPDATE automation_rules SET last_run_at = ?, next_run_at = ?, updated_at = ? WHERE id = ?', [runAt, nextAt, runAt, rule.id]);

  const status = errors.length && savedCount === 0 ? 'error' : errors.length ? 'partial' : 'ok';
  await execute(
    'INSERT INTO automation_runs (user_id, rule_id, status, found_count, saved_count, enriched_count, error_message, created_at) VALUES (?,?,?,?,?,?,?,?)',
    [userId, rule.id, status, foundCount, savedCount, enrichedCount, errors.join(' | ').slice(0, 1000), runAt]
  );

  return { status, foundCount, savedCount, enrichedCount, error: errors.join(' | ') };
}

let timer = null;
export function startScheduler() {
  if (timer) return;
  timer = setInterval(async () => {
    try {
      const due = await query(
        'SELECT user_id FROM automation_rules WHERE enabled = 1 AND (next_run_at IS NULL OR next_run_at <= ?)',
        [now()]
      );
      for (const row of due) {
        await runAutomationForUser(row.user_id).catch((e) => console.error('Auto-Pilot error for user', row.user_id, e));
      }
    } catch (e) {
      console.error('Scheduler tick error:', e);
    }
  }, 15 * 60 * 1000);
}
