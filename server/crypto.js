import crypto from 'node:crypto';
import { config } from './config.js';

const LEGACY_DEFAULT_SECRET = 'lead-finder-dev-secret-change-in-prod';
const KEY = crypto.createHash('sha256').update(config.appSecret).digest();
// Keys saved before APP_SECRET was set were encrypted with the old built-in default.
// Keep reading them so setting APP_SECRET does not lose anyone's saved API keys.
const LEGACY_KEY = crypto.createHash('sha256').update(LEGACY_DEFAULT_SECRET).digest();

function decryptWith(key, iv, tag, data) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

export function encryptSecret(plain) {
  const s = (plain || '').trim();
  if (!s) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const enc = Buffer.concat([cipher.update(s, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

export function decryptSecret(stored) {
  if (!stored || typeof stored !== 'string') return '';
  if (!stored.startsWith('v1:')) return stored;
  const parts = stored.split(':');
  if (parts.length !== 4) return '';
  const iv = Buffer.from(parts[1], 'hex');
  const tag = Buffer.from(parts[2], 'hex');
  const data = Buffer.from(parts[3], 'hex');
  for (const key of [KEY, LEGACY_KEY]) {
    try {
      return decryptWith(key, iv, tag, data);
    } catch {
      // try the next key
    }
  }
  return '';
}

export function maskSecret(plain) {
  const s = (plain || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '••••' + s.slice(-2);
  return s.slice(0, 4) + '••••' + s.slice(-4);
}
