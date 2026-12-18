import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

const env = (k, d = '') => (process.env[k] ?? d).toString().trim();
const bool = (k, d) => {
  const v = env(k, d ? 'true' : 'false').toLowerCase();
  return ['1', 'true', 'yes', 'on'].includes(v);
};

const DEFAULT_SECRET = 'lead-finder-dev-secret-change-in-prod';
const appSecret = env('APP_SECRET', DEFAULT_SECRET);
if (process.env.NODE_ENV === 'production' && (appSecret === DEFAULT_SECRET || appSecret.length < 32)) {
  console.error('APP_SECRET must be set in .env to a random string of 32+ characters before running in production.');
  console.error('Make one with:  node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
  process.exit(1);
}
if (appSecret === DEFAULT_SECRET) {
  console.warn('Warning: APP_SECRET is not set. Saved API keys and passwords use a built-in key. Set it in .env.');
}

const int = (k, d) => {
  const n = parseInt(env(k, String(d)), 10);
  return Number.isFinite(n) ? n : d;
};

export const config = {
  appSecret,
  publicUrl: env('PUBLIC_URL').replace(/\/+$/, ''),
  // Daily limits for tenants who use the platform's own API keys instead of their own.
  platformLimits: {
    search: Math.max(0, int('PLATFORM_DAILY_SEARCHES', 30)),
    details: Math.max(0, int('PLATFORM_DAILY_DETAILS', 300)),
    hunter: Math.max(0, int('PLATFORM_DAILY_HUNTER', 20)),
    ai: Math.max(0, int('PLATFORM_DAILY_AI', 20)),
  },
  anthropicApiKey: env('ANTHROPIC_API_KEY'),
  adminEmails: env('ADMIN_EMAILS').toLowerCase().split(',').map((e) => e.trim()).filter(Boolean),
  // Platform mail server for password resets (separate from each tenant's own SMTP).
  platformSmtp: {
    host: env('PLATFORM_SMTP_HOST'),
    port: int('PLATFORM_SMTP_PORT', 587),
    secure: bool('PLATFORM_SMTP_SECURE', false),
    user: env('PLATFORM_SMTP_USER'),
    pass: env('PLATFORM_SMTP_PASS'),
    from: env('PLATFORM_SMTP_FROM'),
  },
  placesApiKey: env('PLACES_API_KEY'),
  serperApiKey: env('SERPER_API_KEY'),
  apolloApiKey: env('APOLLO_API_KEY'),
  hunterApiKey: env('HUNTER_API_KEY'),
  adminPasswordHash: env('ADMIN_PASSWORD_HASH'),
  myName: env('MY_NAME'),
  defaultCity: env('DEFAULT_CITY', 'Gurgaon'),
  defaultBusinessType: env('DEFAULT_BUSINESS_TYPE', 'real estate agent'),
  followupDays: Math.max(0, parseInt(env('FOLLOWUP_DAYS', '2'), 10) || 0),
  autoLoadDetails: bool('AUTO_LOAD_DETAILS', true),
  pageSize: Math.min(100, Math.max(5, parseInt(env('PAGE_SIZE', '25'), 10) || 25)),
  host: env('HOST', '127.0.0.1'),
  port: parseInt(env('PORT', '3000'), 10) || 3000,
  db: {
    host: env('DB_HOST', '127.0.0.1'),
    port: parseInt(env('DB_PORT', '3306'), 10) || 3306,
    user: env('DB_USER', 'root'),
    password: env('DB_PASSWORD'),
    database: env('DB_NAME', 'lead_finder'),
  },
  production: process.env.NODE_ENV === 'production',
};

export const STATUSES = ['New', 'Messaged', 'Replied', 'Demo booked', 'Trial', 'Paid', 'Not interested'];

export const INDIAN_CITIES = [
  'Agra', 'Ahmedabad', 'Ajmer', 'Aligarh', 'Allahabad', 'Amritsar', 'Aurangabad', 'Bengaluru', 'Bhopal',
  'Bhubaneswar', 'Chandigarh', 'Chennai', 'Coimbatore', 'Dehradun', 'Delhi', 'Dhanbad', 'Faridabad',
  'Ghaziabad', 'Goa', 'Greater Noida', 'Gurgaon', 'Guwahati', 'Gwalior', 'Hubli', 'Hyderabad', 'Indore',
  'Jabalpur', 'Jaipur', 'Jalandhar', 'Jammu', 'Jodhpur', 'Kanpur', 'Kochi', 'Kolhapur', 'Kolkata', 'Kota',
  'Kozhikode', 'Lucknow', 'Ludhiana', 'Madurai', 'Mangaluru', 'Meerut', 'Mohali', 'Mumbai', 'Mysuru',
  'Nagpur', 'Nashik', 'Navi Mumbai', 'Noida', 'Panchkula', 'Patna', 'Pune', 'Raipur', 'Rajkot', 'Ranchi',
  'Sonipat', 'Surat', 'Thane', 'Thiruvananthapuram', 'Tiruchirappalli', 'Udaipur', 'Vadodara', 'Varanasi',
  'Vijayawada', 'Visakhapatnam', 'Zirakpur',
];

export const BUSINESS_TYPES = [
  'real estate agent', 'property dealer', 'real estate consultant', 'builder', 'interior designer',
  'insurance agent', 'travel agency', 'coaching centre', 'clinic', 'gym', 'car dealer', 'chartered accountant',
];
