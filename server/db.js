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

CREATE TABLE IF NOT EXISTS exchange_rates (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  syp_per_try REAL NOT NULL DEFAULT 370,
  try_per_usd REAL NOT NULL DEFAULT 35.5,
  usd_per_eur REAL NOT NULL DEFAULT 1.08,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT OR IGNORE INTO exchange_rates(id) VALUES (1);

CREATE TABLE IF NOT EXISTS team_members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  branch TEXT NOT NULL DEFAULT 'turkey' CHECK (branch IN ('turkey', 'syria', 'other')),
  user_id INTEGER REFERENCES users(id),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS families (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  family_number INTEGER NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  region TEXT,
  members_count INTEGER,
  financial_status TEXT,
  family_status TEXT,
  health_status TEXT,
  notes TEXT,
  campaign_id INTEGER REFERENCES campaigns(id),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'graduated')),
  last_assisted_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS monthly_cycles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  month_key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  report_currency TEXT NOT NULL DEFAULT 'TRY' CHECK (report_currency IN ('TRY', 'USD', 'SYP', 'EUR')),
  collection_date TEXT,
  carryover_in_try_minor INTEGER NOT NULL DEFAULT 0,
  distributed_try_minor INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS monthly_contributions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cycle_id INTEGER NOT NULL REFERENCES monthly_cycles(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES team_members(id) ON DELETE CASCADE,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL CHECK (currency IN ('TRY', 'SYP', 'USD', 'EUR')),
  amount_try_minor INTEGER NOT NULL,
  amount_usd_minor INTEGER NOT NULL,
  paid_at TEXT NOT NULL DEFAULT (datetime('now')),
  note TEXT,
  recorded_by INTEGER REFERENCES users(id),
  UNIQUE (cycle_id, member_id)
);

CREATE TABLE IF NOT EXISTS voting_rounds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cycle_id INTEGER REFERENCES monthly_cycles(id),
  campaign_id INTEGER REFERENCES campaigns(id),
  title TEXT NOT NULL,
  total_budget_minor INTEGER NOT NULL CHECK (total_budget_minor > 0),
  per_family_minor INTEGER NOT NULL CHECK (per_family_minor > 0),
  currency TEXT NOT NULL DEFAULT 'TRY' CHECK (currency IN ('TRY', 'USD', 'SYP', 'EUR')),
  max_selections INTEGER NOT NULL CHECK (max_selections > 0),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'distributed')),
  closes_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS round_votes (
  round_id INTEGER NOT NULL REFERENCES voting_rounds(id) ON DELETE CASCADE,
  voter_user_id INTEGER NOT NULL REFERENCES users(id),
  family_id INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (round_id, voter_user_id, family_id)
);

CREATE TABLE IF NOT EXISTS aid_distributions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  round_id INTEGER REFERENCES voting_rounds(id),
  family_id INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL DEFAULT 'TRY',
  distributed_at TEXT NOT NULL DEFAULT (datetime('now')),
  recorded_by INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS team_join_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requested_name TEXT NOT NULL,
  branch TEXT NOT NULL DEFAULT 'turkey' CHECK (branch IN ('turkey', 'syria', 'other')),
  note TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by INTEGER REFERENCES users(id),
  reviewed_at TEXT,
  linked_member_id INTEGER REFERENCES team_members(id),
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
// Campaign family-dedicated flag migration
const campaignColumns = db.prepare('PRAGMA table_info(campaigns)').all().map((column) => column.name);
if (!campaignColumns.includes('is_family_campaign')) {
    db.exec('ALTER TABLE campaigns ADD COLUMN is_family_campaign INTEGER NOT NULL DEFAULT 0 CHECK (is_family_campaign IN (0, 1))');
}
// Monthly contributions approval status migration (for member self-submission -> supervisor approval)
const contribColumns = db.prepare('PRAGMA table_info(monthly_contributions)').all().map((column) => column.name);
if (!contribColumns.includes('status')) {
    db.exec("ALTER TABLE monthly_contributions ADD COLUMN status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('pending', 'approved'))");
}
// Exchange rates live-sync flag migration
const rateColumns = db.prepare('PRAGMA table_info(exchange_rates)').all().map((column) => column.name);
if (!rateColumns.includes('use_live_rates')) {
    db.exec('ALTER TABLE exchange_rates ADD COLUMN use_live_rates INTEGER NOT NULL DEFAULT 1 CHECK (use_live_rates IN (0, 1))');
}
// Voting rounds auto-budget from monthly cycle migration
const roundColumns = db.prepare('PRAGMA table_info(voting_rounds)').all().map((column) => column.name);
if (!roundColumns.includes('auto_from_cycle')) {
    db.exec('ALTER TABLE voting_rounds ADD COLUMN auto_from_cycle INTEGER NOT NULL DEFAULT 1 CHECK (auto_from_cycle IN (0, 1))');
}
// Trilingual i18n JSON column migrations for dynamic content (families, campaigns, monthly cycles, voting rounds)
['families', 'campaigns', 'monthly_cycles', 'voting_rounds'].forEach((tbl) => {
    const cols = db.prepare(`PRAGMA table_info(${tbl})`).all().map((c) => c.name);
    if (!cols.includes('i18n_json')) {
        db.exec(`ALTER TABLE ${tbl} ADD COLUMN i18n_json TEXT`);
    }
});
db.prepare("INSERT OR IGNORE INTO roles(name) VALUES ('donor'), ('admin'), ('team_member'), ('supervisor')").run();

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
          INSERT INTO campaigns(title, description, target_usd_minor, image_url, status, starts_at, i18n_json)
          VALUES (?, ?, ?, ?, 'active', date('now'), ?)
        `);
        insertCampaign.run(
          'سلال غذائية للأسر المتعففة',
          'توفير سلال غذائية شهرية متكاملة للأسر المحتاجة مع الحفاظ الكامل على كرامتهم وخصوصيتهم.',
          500000,
          '/images/campaign-food.jpg',
          JSON.stringify({
            ar: {
              title: 'سلال غذائية للأسر المتعففة',
              description: 'توفير سلال غذائية شهرية متكاملة للأسر المحتاجة مع الحفاظ الكامل على كرامتهم وخصوصيتهم.'
            },
            tr: {
              title: 'İhtiyaç Sahibi Ailelere Gıda Kolileri',
              description: 'İhtiyaç sahibi ailelere onurlarını ve mahremiyetlerini tamamen koruyarak aylık kapsamlı gıda kolileri ulaştırıyoruz.'
            },
            en: {
              title: 'Monthly Food Baskets for Families',
              description: 'Providing complete monthly food baskets to families in need while fully preserving their dignity and privacy.'
            }
          })
        );
        insertCampaign.run(
          'كسوة الشتاء والتدفئة',
          'تأمين مستلزمات التدفئة والملابس الشتوية للأطفال والأسر في المناطق الأشد احتياجًا.',
          350000,
          '/images/campaign-winter.jpg',
          JSON.stringify({
            ar: {
              title: 'كسوة الشتاء والتدفئة',
              description: 'تأمين مستلزمات التدفئة والملابس الشتوية للأطفال والأسر في المناطق الأشد احتياجًا.'
            },
            tr: {
              title: 'Kışlık Giysi ve Isınma Desteği',
              description: 'En çok ihtiyaç duyulan bölgelerdeki çocuklara ve ailelere ısınma malzemeleri ve kışlık giysi temin ediyoruz.'
            },
            en: {
              title: 'Winter Clothing & Heating Support',
              description: 'Supplying heating essentials and warm winter clothing for children and families in the hardest-hit areas.'
            }
          })
        );
        insertCampaign.run(
          'دعم التعليم واللوازم المدرسية',
          'تغطية الحقائب والقرطاسية والرسوم الأساسية للطلاب المحتاجين لضمان استمرار تعليمهم.',
          250000,
          '/images/campaign-education.jpg',
          JSON.stringify({
            ar: {
              title: 'دعم التعليم واللوازم المدرسية',
              description: 'تغطية الحقائب والقرطاسية والرسوم الأساسية للطلاب المحتاجين لضمان استمرار تعليمهم.'
            },
            tr: {
              title: 'Eğitim ve Okul Malzemeleri Desteği',
              description: 'İhtiyaç sahibi öğrencilerin eğitimlerine devam edebilmeleri için okul çantası, kırtasiye ve temel masraflarını karşılıyoruz.'
            },
            en: {
              title: 'Education & School Supplies Support',
              description: 'Covering backpacks, stationery, and essential fees for students in need so they can stay in school.'
            }
          })
        );
        db.prepare("UPDATE impact_metrics SET families_supported = COALESCE(families_supported, 42), volunteers = COALESCE(volunteers, 18), projects_completed = COALESCE(projects_completed, 6) WHERE id = 1").run();
        console.log('[Bootstrap] Demo campaigns and impact metrics seeded.');
    }
}

module.exports = db;

