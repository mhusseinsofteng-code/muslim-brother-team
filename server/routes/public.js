const express = require('express');
const db = require('../db');
const { createRateLimiter } = require('../middleware/rateLimit');
const { parseI18n } = require('../services/translator');

const router = express.Router();

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const contactLimiter = createRateLimiter({
  windowMs: 10 * 60_000,
  max: 5,
  message: 'تم إرسال عدة رسائل مؤخرًا. يرجى الانتظار قليلاً قبل إرسال رسالة جديدة.'
});

router.get('/health', (req, res) => {
  res.json({ ok: true, message: 'Server is running' });
});

// Public aggregate impact: zero donor PII, verified campaign & monthly totals only.
router.get('/public/impact', (req, res, next) => {
  try {
    const totals = db.prepare(`
      SELECT COUNT(*) AS approvedCount,
        COUNT(DISTINCT donor_user_id) AS totalDonors,
        COALESCE(SUM(amount_usd_minor), 0) AS totalUsdMinor,
        MAX(created_at) AS lastUpdatedAt,
        SUM(CASE WHEN amount_usd_minor IS NULL THEN 1 ELSE 0 END) AS legacyUnconverted
      FROM donations WHERE status = 'approved'
    `).get();

    const metrics = db.prepare('SELECT families_supported, volunteers, projects_completed FROM impact_metrics WHERE id = 1').get() || {};

    const campaigns = db.prepare(`
      SELECT c.id, c.title, c.status, c.target_usd_minor, c.image_url, c.i18n_json,
        COALESCE(SUM(CASE WHEN d.status = 'approved' THEN d.amount_usd_minor ELSE 0 END), 0) AS approved_usd_minor,
        COUNT(CASE WHEN d.status = 'approved' THEN 1 END) AS approved_count,
        COUNT(DISTINCT CASE WHEN d.status = 'approved' THEN d.donor_user_id END) AS donor_count,
        MAX(CASE WHEN d.status = 'approved' THEN d.created_at END) AS last_donation_at
      FROM campaigns c
      LEFT JOIN donations d ON d.campaign_id = c.id
      WHERE c.status IN ('active', 'completed') OR EXISTS (
        SELECT 1 FROM donations d2 WHERE d2.campaign_id = c.id AND d2.status = 'approved'
      )
      GROUP BY c.id
      ORDER BY approved_usd_minor DESC, approved_count DESC, c.id DESC
    `).all().map(c => ({
      ...c,
      i18n: parseI18n(c.i18n_json),
      avg_usd_minor: c.approved_count > 0 ? Math.round(c.approved_usd_minor / c.approved_count) : 0
    }));

    const generalRow = db.prepare(`
      SELECT COUNT(*) AS approved_count,
        COUNT(DISTINCT donor_user_id) AS donor_count,
        COALESCE(SUM(amount_usd_minor), 0) AS approved_usd_minor,
        MAX(created_at) AS last_donation_at
      FROM donations
      WHERE status = 'approved' AND campaign_id IS NULL
    `).get();

    const general = {
      approved_count: generalRow?.approved_count || 0,
      donor_count: generalRow?.donor_count || 0,
      approved_usd_minor: generalRow?.approved_usd_minor || 0,
      avg_usd_minor: generalRow?.approved_count > 0
        ? Math.round((generalRow.approved_usd_minor || 0) / generalRow.approved_count)
        : 0,
      last_donation_at: generalRow?.last_donation_at || null
    };

    const monthly = db.prepare(`
      SELECT strftime('%Y-%m', created_at) AS month,
        COUNT(*) AS count,
        COALESCE(SUM(amount_usd_minor), 0) AS amountUsdMinor
      FROM donations
      WHERE status = 'approved' AND amount_usd_minor IS NOT NULL
      GROUP BY strftime('%Y-%m', created_at)
      ORDER BY month DESC
      LIMIT 6
    `).all().reverse();

    res.set('Cache-Control', 'no-store');
    res.json({
      approvedCount: totals.approvedCount,
      totalDonors: totals.totalDonors || 0,
      totalUsdMinor: totals.totalUsdMinor,
      avgDonationUsdMinor: totals.approvedCount > 0 ? Math.round((totals.totalUsdMinor || 0) / totals.approvedCount) : 0,
      lastUpdatedAt: totals.lastUpdatedAt || null,
      legacyUnconverted: totals.legacyUnconverted || 0,
      currency: 'USD',
      metrics,
      campaigns,
      general,
      monthly
    });
  } catch (error) {
    next(error);
  }
});

// Public campaign catalogue exposes campaign totals only, never donor identities.
router.get('/public/campaigns', (req, res, next) => {
  try {
    const campaigns = db.prepare(`
      SELECT c.id, c.title, c.description, c.target_usd_minor, c.image_url, c.status, c.starts_at, c.ends_at, c.i18n_json,
        COALESCE(SUM(CASE WHEN d.status = 'approved' THEN d.amount_usd_minor ELSE 0 END), 0) AS raised_usd_minor,
        COUNT(CASE WHEN d.status = 'approved' THEN 1 END) AS approved_donations,
        COUNT(DISTINCT CASE WHEN d.status = 'approved' THEN d.donor_user_id END) AS donor_count
      FROM campaigns c LEFT JOIN donations d ON d.campaign_id = c.id
      WHERE c.status IN ('active', 'completed')
      GROUP BY c.id
      ORDER BY CASE c.status WHEN 'active' THEN 0 ELSE 1 END, c.id DESC
    `).all().map(c => ({ ...c, i18n: parseI18n(c.i18n_json) }));
    res.set('Cache-Control', 'no-store');
    res.json({ campaigns });
  } catch (error) {
    next(error);
  }
});

// Public contact message form persisted in SQLite for administrator review.
router.post('/public/contact', contactLimiter, (req, res, next) => {
  try {
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const message = typeof req.body.message === 'string' ? req.body.message.trim() : '';

    if (name.length < 2 || name.length > 100) {
      return res.status(400).json({ error: 'أدخل اسمًا صحيحًا (من حرفين إلى 100 حرف).' });
    }
    if (!EMAIL_PATTERN.test(email) || email.length > 160) {
      return res.status(400).json({ error: 'أدخل بريدًا إلكترونيًا صالحًا.' });
    }
    if (message.length < 10 || message.length > 2000) {
      return res.status(400).json({ error: 'يجب أن تتراوح الرسالة بين 10 و2000 حرف.' });
    }

    const result = db.prepare(
      'INSERT INTO contact_messages(sender_name, sender_email, message_body) VALUES (?, ?, ?)'
    ).run(name, email, message);

    res.status(201).json({ id: result.lastInsertRowid, ok: true });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
