const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const dataDir = path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });
const db = new Database(path.join(dataDir, 'team.db'));
db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  preferred_language TEXT NOT NULL DEFAULT 'ar',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id INTEGER NOT NULL REFERENCES users(id),
  role_id INTEGER NOT NULL REFERENCES roles(id),
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS impact_metrics (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  families_supported INTEGER,
  volunteers INTEGER,
  projects_completed INTEGER,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT OR IGNORE INTO impact_metrics(id) VALUES (1);

CREATE TABLE IF NOT EXISTS campaigns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  target_usd_minor INTEGER NOT NULL CHECK (target_usd_minor > 0),
  image_url TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','completed','archived')),
  starts_at TEXT,
  ends_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS donations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  donor_user_id INTEGER NOT NULL REFERENCES users(id),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL,
  payment_method TEXT NOT NULL,
  payment_reference TEXT,
  donor_note TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_at TEXT,
  reviewed_by INTEGER REFERENCES users(id),
  campaign_id INTEGER REFERENCES campaigns(id)
);

CREATE TABLE IF NOT EXISTS contact_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sender_name TEXT NOT NULL,
  sender_email TEXT NOT NULL,
  message_body TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);
// Financial conversion fields: the applied USD rate is frozen at approval time.
const donationColumns = db.prepare('PRAGMA table_info(donations)').all().map((column) => column.name);
if (!donationColumns.includes('fx_rate_to_usd')) {
    db.exec('ALTER TABLE donations ADD COLUMN fx_rate_to_usd REAL');
}
if (!donationColumns.includes('amount_usd_minor')) {
    db.exec('ALTER TABLE donations ADD COLUMN amount_usd_minor INTEGER');
}
// Campaign link migration for existing donations.
const donationCampaignColumns = db.prepare('PRAGMA table_info(donations)').all().map((column) => column.name);
if (!donationCampaignColumns.includes('campaign_id')) {
    db.exec('ALTER TABLE donations ADD COLUMN campaign_id INTEGER REFERENCES campaigns(id)');
}
// Lightweight schema migration for account management.
const userColumns = db.prepare('PRAGMA table_info(users)').all().map((column) => column.name);
if (!userColumns.includes('is_active')) {
    db.exec("ALTER TABLE users ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))");
}
db.prepare("INSERT OR IGNORE INTO roles(name) VALUES ('donor'), ('admin'), ('team_member')").run();

// Optional production bootstrap for free-tier cloud hosts (e.g. Render.com without interactive shell):
// Set ADMIN_EMAIL and ADMIN_PASSWORD (min 12 chars) in environment variables to provision an admin safely.
const envAdminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const envAdminPassword = process.env.ADMIN_PASSWORD || '';
const envAdminName = (process.env.ADMIN_NAME || 'مدير الفريق').trim();
if (envAdminEmail && envAdminPassword.length >= 12) {
    const existingAdmin = db.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE').get(envAdminEmail);
    const adminRole = db.prepare("SELECT id FROM roles WHERE name = 'admin'").get();
    if (!existingAdmin && adminRole) {
        const hash = bcrypt.hashSync(envAdminPassword, 12);
        const inserted = db.prepare('INSERT INTO users(full_name, email, password_hash) VALUES (?, ?, ?)').run(envAdminName, envAdminEmail, hash);
        db.prepare('INSERT OR IGNORE INTO user_roles(user_id, role_id) VALUES (?, ?)').run(inserted.lastInsertRowid, adminRole.id);
        console.log(`[Bootstrap] Admin account provisioned for ${envAdminEmail}`);
    }
}

// Optional clean sample campaigns when SEED_DEMO=true and database is empty (ideal for live demo evaluation).
if (process.env.SEED_DEMO === 'true') {
    const campaignCount = db.prepare('SELECT COUNT(*) AS count FROM campaigns').get().count;
    if (campaignCount === 0) {
        const insertCampaign = db.prepare(`
          INSERT INTO campaigns(title, description, target_usd_minor, image_url, status, starts_at)
          VALUES (?, ?, ?, ?, 'active', date('now'))
        `);
        insertCampaign.run(
          'سلال غذائية للأسر المتعففة',
          'توفير سلال غذائية شهرية متكاملة للأسر المحتاجة مع الحفاظ الكامل على كرامتهم وخصوصيتهم.',
          500000,
          '/images/campaign-food.jpg'
        );
        insertCampaign.run(
          'كسوة الشتاء والتدفئة',
          'تأمين مستلزمات التدفئة والملابس الشتوية للأطفال والأسر في المناطق الأشد احتياجًا.',
          350000,
          '/images/campaign-winter.jpg'
        );
        insertCampaign.run(
          'دعم التعليم واللوازم المدرسية',
          'تغطية الحقائب والقرطاسية والرسوم الأساسية للطلاب المحتاجين لضمان استمرار تعليمهم.',
          250000,
          '/images/campaign-education.jpg'
        );
        db.prepare("UPDATE impact_metrics SET families_supported = COALESCE(families_supported, 42), volunteers = COALESCE(volunteers, 18), projects_completed = COALESCE(projects_completed, 6) WHERE id = 1").run();
        console.log('[Bootstrap] Demo campaigns and impact metrics seeded.');
    }
}

module.exports = db;

