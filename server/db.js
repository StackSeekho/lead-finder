import mysql from 'mysql2/promise';
import { config } from './config.js';
import { defaultTemplatesForUser } from './industries.js';

const dbOptions = {
  host: config.db.host,
  port: config.db.port,
  user: config.db.user,
  password: config.db.password,
  allowPublicKeyRetrieval: true,
};

async function ensureDatabase() {
  const conn = await mysql.createConnection(dbOptions);
  try {
    await conn.query(
      `CREATE DATABASE IF NOT EXISTS ${mysql.escapeId(config.db.database)} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
  } finally {
    await conn.end();
  }
}

try {
  await ensureDatabase();
} catch (err) {
  if (err?.code !== 'ER_DBACCESS_DENIED_ERROR') {
    throw err;
  }
}

export const pool = mysql.createPool({
  ...dbOptions,
  database: config.db.database,
  waitForConnections: true,
  connectionLimit: 10,
});

export async function query(sql, params = []) {
  const [rows] = await pool.query(sql, params);
  return rows;
}

export async function queryOne(sql, params = []) {
  const [rows] = await pool.query(sql, params);
  return rows[0] ?? null;
}

export async function execute(sql, params = []) {
  const [result] = await pool.query(sql, params);
  return result;
}

async function ensureColumn(table, column, definition) {
  const row = await queryOne(
    `SELECT COUNT(*) AS n FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column]
  );
  if (!row?.n) {
    await execute(`ALTER TABLE ${mysql.escapeId(table)} ADD COLUMN ${mysql.escapeId(column)} ${definition}`);
  }
}

async function ensureIndex(table, indexName, sqlDef) {
  const row = await queryOne(
    `SELECT COUNT(*) AS n FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [table, indexName]
  );
  if (!row?.n) {
    await execute(`ALTER TABLE ${mysql.escapeId(table)} ADD ${sqlDef}`);
  }
}

await execute(`
  CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    company_name VARCHAR(200) NOT NULL DEFAULT '',
    industry VARCHAR(100) NOT NULL DEFAULT 'real-estate',
    business_type VARCHAR(200) NOT NULL DEFAULT 'real estate agent',
    target_city VARCHAR(200) NOT NULL DEFAULT 'Gurgaon',
    target_area VARCHAR(200) NOT NULL DEFAULT '',
    followup_days INT NOT NULL DEFAULT 2,
    auto_load_details TINYINT(1) NOT NULL DEFAULT 1,
    page_size INT NOT NULL DEFAULT 25,
    created_at VARCHAR(40) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`);

await execute(`
  CREATE TABLE IF NOT EXISTS leads (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL DEFAULT 1,
    place_id VARCHAR(255),
    source_type VARCHAR(30) NOT NULL DEFAULT 'google',
    external_url VARCHAR(500) NOT NULL DEFAULT '',
    designation VARCHAR(200) NOT NULL DEFAULT '',
    label VARCHAR(255) NOT NULL DEFAULT '',
    contact_name VARCHAR(255) NOT NULL DEFAULT '',
    phone VARCHAR(100) NOT NULL DEFAULT '',
    email VARCHAR(255) NOT NULL DEFAULT '',
    city VARCHAR(200) NOT NULL DEFAULT '',
    area VARCHAR(200) NOT NULL DEFAULT '',
    business_type VARCHAR(200) NOT NULL DEFAULT '',
    listings TEXT NOT NULL,
    personal_line TEXT NOT NULL,
    notes TEXT NOT NULL,
    source VARCHAR(255) NOT NULL DEFAULT '',
    status VARCHAR(50) NOT NULL DEFAULT 'New',
    last_contacted_at VARCHAR(40),
    created_at VARCHAR(40) NOT NULL,
    updated_at VARCHAR(40) NOT NULL,
    INDEX leads_user_id (user_id),
    INDEX leads_city (city),
    INDEX leads_status (status),
    INDEX leads_source_type (source_type)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`);

await execute(`
  CREATE TABLE IF NOT EXISTS activities (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL DEFAULT 1,
    lead_id INT NOT NULL,
    kind VARCHAR(50) NOT NULL,
    detail TEXT NOT NULL,
    created_at VARCHAR(40) NOT NULL,
    INDEX activities_user_id (user_id),
    CONSTRAINT fk_activities_lead FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`);

await execute(`
  CREATE TABLE IF NOT EXISTS templates (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL DEFAULT 1,
    name VARCHAR(200) NOT NULL,
    channel VARCHAR(20) NOT NULL CHECK (channel IN ('whatsapp', 'email')),
    subject VARCHAR(500) NOT NULL DEFAULT '',
    body TEXT NOT NULL,
    is_followup TINYINT(1) NOT NULL DEFAULT 0,
    INDEX templates_user_id (user_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`);

await execute(`
  CREATE TABLE IF NOT EXISTS sessions (
    token VARCHAR(128) PRIMARY KEY,
    user_id INT NOT NULL DEFAULT 1,
    expires_at BIGINT NOT NULL,
    INDEX sessions_user_id (user_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`);

// Safe migrations for databases created with the single-user schema.
await ensureColumn('leads', 'user_id', 'INT NOT NULL DEFAULT 1');
await ensureColumn('leads', 'source_type', "VARCHAR(30) NOT NULL DEFAULT 'google'");
await ensureColumn('leads', 'external_url', "VARCHAR(500) NOT NULL DEFAULT ''");
await ensureColumn('leads', 'designation', "VARCHAR(200) NOT NULL DEFAULT ''");
await ensureColumn('leads', 'fetched_at', "VARCHAR(40) NOT NULL DEFAULT ''");
await ensureIndex('leads', 'leads_user_id', 'INDEX leads_user_id (user_id)');
await ensureIndex('leads', 'leads_source_type', 'INDEX leads_source_type (source_type)');
await ensureColumn('activities', 'user_id', 'INT NOT NULL DEFAULT 1');
await ensureColumn('templates', 'user_id', 'INT NOT NULL DEFAULT 1');
await ensureColumn('sessions', 'user_id', 'INT NOT NULL DEFAULT 1');

await ensureColumn('users', 'places_api_key', "TEXT");
await ensureColumn('users', 'serper_api_key', "TEXT");
await ensureColumn('users', 'apollo_api_key', "TEXT");
await ensureColumn('users', 'hunter_api_key', "TEXT");

await execute(`
  CREATE TABLE IF NOT EXISTS automation_rules (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL UNIQUE,
    enabled TINYINT(1) NOT NULL DEFAULT 0,
    sources TEXT NOT NULL,
    business_type VARCHAR(200) NOT NULL DEFAULT '',
    city VARCHAR(200) NOT NULL DEFAULT '',
    area VARCHAR(200) NOT NULL DEFAULT '',
    frequency VARCHAR(30) NOT NULL DEFAULT 'daily',
    max_per_run INT NOT NULL DEFAULT 20,
    auto_enrich TINYINT(1) NOT NULL DEFAULT 1,
    last_run_at VARCHAR(40),
    next_run_at VARCHAR(40),
    created_at VARCHAR(40) NOT NULL,
    updated_at VARCHAR(40) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`);

await execute(`
  CREATE TABLE IF NOT EXISTS automation_runs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    rule_id INT NOT NULL,
    status VARCHAR(30) NOT NULL,
    found_count INT NOT NULL DEFAULT 0,
    saved_count INT NOT NULL DEFAULT 0,
    enriched_count INT NOT NULL DEFAULT 0,
    error_message TEXT NOT NULL,
    created_at VARCHAR(40) NOT NULL,
    INDEX automation_runs_user_id (user_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`);

await execute(`
  CREATE TABLE IF NOT EXISTS search_runs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    source VARCHAR(30) NOT NULL,
    business_type VARCHAR(200) NOT NULL,
    city VARCHAR(200) NOT NULL,
    area VARCHAR(200) NOT NULL DEFAULT '',
    query_text VARCHAR(500) NOT NULL,
    demo TINYINT(1) NOT NULL DEFAULT 0,
    next_token TEXT NOT NULL,
    result_count INT NOT NULL DEFAULT 0,
    results_json LONGTEXT NOT NULL,
    created_at VARCHAR(40) NOT NULL,
    INDEX search_runs_user_id (user_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`);

const nextTokenCol = await queryOne(
  `SELECT DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'search_runs' AND COLUMN_NAME = 'next_token'`
);
if (nextTokenCol?.DATA_TYPE === 'varchar') {
  await execute('ALTER TABLE search_runs MODIFY COLUMN next_token TEXT NOT NULL');
}

// Drop legacy global UNIQUE on leads.place_id if present so multiple SaaS users can save the same place.
const legacyPlaceIdx = await queryOne(
  `SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS
   WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'leads' AND COLUMN_NAME = 'place_id'
   AND NON_UNIQUE = 0 AND INDEX_NAME = 'place_id'`
);
if (legacyPlaceIdx) {
  await execute('ALTER TABLE leads DROP INDEX place_id');
}
await ensureIndex('leads', 'leads_user_place', 'UNIQUE INDEX leads_user_place (user_id, place_id)');

export const now = () => new Date().toISOString();

export async function logActivity(userId, leadId, kind, detail = '') {
  await execute(
    'INSERT INTO activities (user_id, lead_id, kind, detail, created_at) VALUES (?,?,?,?,?)',
    [userId, leadId, kind, detail, now()]
  );
}

export async function seedUserTemplates(userId, industryName = 'Business') {
  const existing = await queryOne('SELECT COUNT(*) AS n FROM templates WHERE user_id = ?', [userId]);
  if (existing?.n) return;
  for (const row of defaultTemplatesForUser(industryName)) {
    await execute(
      'INSERT INTO templates (user_id, name, channel, subject, body, is_followup) VALUES (?,?,?,?,?,?)',
      [userId, ...row]
    );
  }
}
