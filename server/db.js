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
await ensureColumn('leads', 'next_followup_at', "VARCHAR(40) NOT NULL DEFAULT ''");
await ensureColumn('leads', 'followup_note', "VARCHAR(500) NOT NULL DEFAULT ''");
await ensureIndex('leads', 'leads_user_id', 'INDEX leads_user_id (user_id)');
await ensureIndex('leads', 'leads_source_type', 'INDEX leads_source_type (source_type)');
await ensureColumn('activities', 'user_id', 'INT NOT NULL DEFAULT 1');
await ensureColumn('templates', 'user_id', 'INT NOT NULL DEFAULT 1');
await ensureColumn('templates', 'active', 'TINYINT(1) NOT NULL DEFAULT 1');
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

await execute(`
  CREATE TABLE IF NOT EXISTS usage_daily (
    user_id INT NOT NULL,
    day CHAR(10) NOT NULL,
    kind VARCHAR(30) NOT NULL,
    count INT NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, day, kind)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`);

// ---------- outreach: automatic email + WhatsApp ----------
await execute(`
  CREATE TABLE IF NOT EXISTS outreach_settings (
    user_id INT PRIMARY KEY,
    enabled TINYINT(1) NOT NULL DEFAULT 0,
    review_mode TINYINT(1) NOT NULL DEFAULT 1,
    timezone VARCHAR(60) NOT NULL DEFAULT 'Asia/Kolkata',
    window_start CHAR(5) NOT NULL DEFAULT '10:00',
    window_end CHAR(5) NOT NULL DEFAULT '13:00',
    email_enabled TINYINT(1) NOT NULL DEFAULT 0,
    email_daily_limit INT NOT NULL DEFAULT 40,
    email_template_id INT,
    email_followup_template_id INT,
    whatsapp_enabled TINYINT(1) NOT NULL DEFAULT 0,
    whatsapp_daily_limit INT NOT NULL DEFAULT 20,
    whatsapp_template_id INT,
    whatsapp_followup_template_id INT,
    followup_enabled TINYINT(1) NOT NULL DEFAULT 1,
    followup_after_days INT NOT NULL DEFAULT 3,
    notify_phone VARCHAR(30) NOT NULL DEFAULT '',
    notify_daily_summary TINYINT(1) NOT NULL DEFAULT 1,
    notify_replies TINYINT(1) NOT NULL DEFAULT 1,
    smtp_host VARCHAR(255) NOT NULL DEFAULT '',
    smtp_port INT NOT NULL DEFAULT 587,
    smtp_secure TINYINT(1) NOT NULL DEFAULT 0,
    smtp_user VARCHAR(255) NOT NULL DEFAULT '',
    smtp_pass TEXT,
    from_name VARCHAR(200) NOT NULL DEFAULT '',
    from_email VARCHAR(255) NOT NULL DEFAULT '',
    imap_enabled TINYINT(1) NOT NULL DEFAULT 0,
    imap_host VARCHAR(255) NOT NULL DEFAULT '',
    imap_port INT NOT NULL DEFAULT 993,
    imap_secure TINYINT(1) NOT NULL DEFAULT 1,
    imap_user VARCHAR(255) NOT NULL DEFAULT '',
    imap_pass TEXT,
    imap_uidvalidity VARCHAR(40) NOT NULL DEFAULT '',
    imap_last_uid BIGINT NOT NULL DEFAULT 0,
    imap_checked_at VARCHAR(40),
    imap_error TEXT,
    wa_mode VARCHAR(20) NOT NULL DEFAULT 'none',
    wa_cloud_phone_id VARCHAR(60) NOT NULL DEFAULT '',
    wa_cloud_token TEXT,
    wa_cloud_app_secret TEXT,
    wa_cloud_verify_token VARCHAR(80) NOT NULL DEFAULT '',
    wa_cloud_template VARCHAR(200) NOT NULL DEFAULT '',
    wa_cloud_followup_template VARCHAR(200) NOT NULL DEFAULT '',
    wa_cloud_notify_template VARCHAR(200) NOT NULL DEFAULT '',
    wa_cloud_lang VARCHAR(20) NOT NULL DEFAULT 'en',
    wa_cloud_params VARCHAR(200) NOT NULL DEFAULT 'name',
    last_queue_date CHAR(10) NOT NULL DEFAULT '',
    last_summary_date CHAR(10) NOT NULL DEFAULT '',
    created_at VARCHAR(40) NOT NULL,
    updated_at VARCHAR(40) NOT NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`);

await execute(`
  CREATE TABLE IF NOT EXISTS outreach_messages (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    lead_id INT NOT NULL,
    channel VARCHAR(20) NOT NULL,
    kind VARCHAR(20) NOT NULL DEFAULT 'initial',
    status VARCHAR(20) NOT NULL,
    template_id INT,
    to_addr VARCHAR(255) NOT NULL DEFAULT '',
    subject VARCHAR(500) NOT NULL DEFAULT '',
    body TEXT NOT NULL,
    scheduled_at VARCHAR(40),
    sent_at VARCHAR(40),
    provider_id VARCHAR(255) NOT NULL DEFAULT '',
    error TEXT,
    created_at VARCHAR(40) NOT NULL,
    updated_at VARCHAR(40) NOT NULL,
    INDEX om_user_status (user_id, status, scheduled_at),
    INDEX om_lead (lead_id),
    INDEX om_provider (provider_id(120)),
    CONSTRAINT fk_om_lead FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`);

await ensureColumn('outreach_messages', 'connection_id', 'INT');
await ensureColumn('outreach_messages', 'delivery', "VARCHAR(12) NOT NULL DEFAULT ''");

await execute(`
  CREATE TABLE IF NOT EXISTS whatsapp_connections (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    label VARCHAR(120) NOT NULL DEFAULT '',
    mode VARCHAR(20) NOT NULL,
    enabled TINYINT(1) NOT NULL DEFAULT 1,
    is_default TINYINT(1) NOT NULL DEFAULT 0,
    cities TEXT NOT NULL,
    industries TEXT NOT NULL,
    daily_limit INT NOT NULL DEFAULT 20,
    session_key VARCHAR(80) NOT NULL DEFAULT '',
    phone_number VARCHAR(40) NOT NULL DEFAULT '',
    cloud_phone_id VARCHAR(60) NOT NULL DEFAULT '',
    cloud_token TEXT NOT NULL,
    cloud_app_secret TEXT NOT NULL,
    cloud_verify_token VARCHAR(80) NOT NULL DEFAULT '',
    cloud_template VARCHAR(200) NOT NULL DEFAULT '',
    cloud_followup_template VARCHAR(200) NOT NULL DEFAULT '',
    cloud_notify_template VARCHAR(200) NOT NULL DEFAULT '',
    cloud_lang VARCHAR(20) NOT NULL DEFAULT 'en',
    cloud_params VARCHAR(255) NOT NULL DEFAULT 'name',
    created_at VARCHAR(40) NOT NULL,
    updated_at VARCHAR(40) NOT NULL,
    INDEX wc_user_id (user_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`);

await execute(`
  CREATE TABLE IF NOT EXISTS suppression_list (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    value VARCHAR(255) NOT NULL,
    reason VARCHAR(200) NOT NULL DEFAULT '',
    created_at VARCHAR(40) NOT NULL,
    UNIQUE INDEX suppression_user_value (user_id, value)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`);

await ensureColumn('leads', 'replied_at', 'VARCHAR(40)');
await ensureColumn('leads', 'opted_out', 'TINYINT(1) NOT NULL DEFAULT 0');
await ensureColumn('automation_rules', 'run_time', "CHAR(5) NOT NULL DEFAULT '08:00'");

// ---------- lead quality, duplicates, AI, webhooks, password reset ----------
await ensureColumn('leads', 'phone_norm', "VARCHAR(20) NOT NULL DEFAULT ''");
await ensureColumn('leads', 'domain', "VARCHAR(255) NOT NULL DEFAULT ''");
await ensureColumn('leads', 'score', 'INT NOT NULL DEFAULT 0');
await ensureColumn('leads', 'flags', "VARCHAR(200) NOT NULL DEFAULT ''");
await ensureColumn('leads', 'email_status', "VARCHAR(20) NOT NULL DEFAULT ''");
await ensureIndex('leads', 'leads_user_phone', 'INDEX leads_user_phone (user_id, phone_norm)');
await ensureIndex('leads', 'leads_user_domain', 'INDEX leads_user_domain (user_id, domain)');
await ensureColumn('automation_rules', 'areas', 'TEXT');
await ensureColumn('automation_rules', 'run_times', "VARCHAR(60) NOT NULL DEFAULT ''");
await ensureColumn('automation_rules', 'google_manual_limit', 'INT');
await ensureColumn('search_runs', 'is_more', 'TINYINT(1) NOT NULL DEFAULT 0');
await ensureColumn('automation_rules', 'areas_per_run', 'INT NOT NULL DEFAULT 3');
await ensureColumn('automation_rules', 'area_cursor', 'INT NOT NULL DEFAULT 0');
await ensureColumn('automation_rules', 'ai_personal_line', 'TINYINT(1) NOT NULL DEFAULT 0');
await ensureColumn('automation_runs', 'areas_scanned', "VARCHAR(500) NOT NULL DEFAULT ''");
await ensureColumn('users', 'booking_link', "VARCHAR(500) NOT NULL DEFAULT ''");
await ensureColumn('users', 'ai_pitch', 'TEXT');
await ensureColumn('users', 'anthropic_api_key', 'TEXT');
await ensureColumn('users', 'webhook_url', "VARCHAR(500) NOT NULL DEFAULT ''");
await ensureColumn('users', 'webhook_secret', "VARCHAR(80) NOT NULL DEFAULT ''");
await ensureColumn('users', 'avatar_url', 'MEDIUMTEXT');
await ensureColumn('users', 'theme', "VARCHAR(30) NOT NULL DEFAULT 'purple'");
await ensureColumn('users', 'phone', "VARCHAR(40) NOT NULL DEFAULT ''");
await ensureColumn('users', 'owner_id', 'INT DEFAULT NULL');
await ensureColumn('users', 'role_id', 'INT DEFAULT NULL');
await ensureColumn('users', 'active', 'TINYINT(1) NOT NULL DEFAULT 1');

await execute(`
  CREATE TABLE IF NOT EXISTS team_roles (
    id INT AUTO_INCREMENT PRIMARY KEY,
    owner_id INT NOT NULL,
    name VARCHAR(100) NOT NULL,
    description VARCHAR(300) NOT NULL DEFAULT '',
    permissions TEXT NOT NULL,
    is_system TINYINT(1) NOT NULL DEFAULT 0,
    created_at VARCHAR(40) NOT NULL,
    INDEX team_roles_owner_id (owner_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`);

await execute(`
  CREATE TABLE IF NOT EXISTS password_resets (
    token_hash CHAR(64) PRIMARY KEY,
    user_id INT NOT NULL,
    expires_at BIGINT NOT NULL,
    used TINYINT(1) NOT NULL DEFAULT 0,
    INDEX password_resets_user (user_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`);

// ---------- WhatsApp inbox ----------
const hadInbox = await queryOne("SELECT 1 AS y FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'inbox_messages'");
await execute(`
  CREATE TABLE IF NOT EXISTS inbox_messages (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    lead_id INT NOT NULL,
    connection_id INT,
    direction VARCHAR(3) NOT NULL,
    source VARCHAR(20) NOT NULL DEFAULT '',
    phone VARCHAR(20) NOT NULL DEFAULT '',
    body TEXT NOT NULL,
    provider_id VARCHAR(255),
    delivery VARCHAR(12) NOT NULL DEFAULT '',
    error TEXT,
    sent_at VARCHAR(40) NOT NULL,
    read_at VARCHAR(40),
    created_at VARCHAR(40) NOT NULL,
    UNIQUE INDEX im_provider (user_id, provider_id),
    INDEX im_user_unread (user_id, direction, read_at),
    INDEX im_lead (lead_id, sent_at),
    CONSTRAINT fk_im_lead FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`);
if (!hadInbox) {
  // Replies from before the inbox existed were only kept as a line in the lead's history. Copy them in, as read.
  const old = await query("SELECT user_id, lead_id, detail, created_at FROM activities WHERE kind = 'reply' AND detail LIKE 'Replied on WhatsApp%' AND lead_id IN (SELECT id FROM leads)");
  for (const a of old) {
    const text = a.detail.replace(/^Replied on WhatsApp(?: \(.*?\))?: /, '');
    await execute(
      "INSERT INTO inbox_messages (user_id, lead_id, direction, source, body, sent_at, read_at, created_at) VALUES (?,?,'in','customer',?,?,?,?)",
      [a.user_id, a.lead_id, text, a.created_at, a.created_at, a.created_at]
    );
  }
}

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
