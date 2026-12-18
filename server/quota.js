// Tenants without their own API keys fall back to the platform's keys. Cap that per day,
// so one free account can't run up the platform's Google, Serper, Apollo or Hunter bill.
import { config } from './config.js';
import { queryOne, execute } from './db.js';

export class QuotaError extends Error {
  constructor(message) {
    super(message);
    this.status = 429;
  }
}

/** Which metered bucket a search on this source falls in, and whether it uses the platform key. */
export function searchUsesPlatform(source, keys = {}) {
  if (source === 'google') return !keys.places && Boolean(config.placesApiKey);
  if (source === 'apollo') return !keys.apollo && Boolean(config.apolloApiKey);
  return !keys.serper && Boolean(config.serperApiKey);
}

const today = () => new Date().toISOString().slice(0, 10);

/** Count n uses of a platform key for this user today; throw QuotaError when over the limit. */
export async function consumePlatform(userId, kind, n = 1) {
  const limit = config.platformLimits[kind];
  if (limit === undefined || n <= 0) return;
  const day = today();
  const row = await queryOne('SELECT count FROM usage_daily WHERE user_id = ? AND day = ? AND kind = ?', [userId, day, kind]);
  const used = Number(row?.count || 0);
  if (used + n > limit) {
    throw new QuotaError(
      `Daily limit reached for the shared ${kind} key (${limit}/day). Add your own API key in Settings for unlimited use, or try again tomorrow.`
    );
  }
  await execute(
    'INSERT INTO usage_daily (user_id, day, kind, count) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE count = count + VALUES(count)',
    [userId, day, kind, n]
  );
}
