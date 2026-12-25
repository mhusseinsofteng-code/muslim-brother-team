const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { getUser, requireAuth } = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');

const router = express.Router();

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const authLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 15,
  message: 'تم تجاوز عدد محاولات الدخول المسموح بها. يرجى الانتظار دقيقة ثم المحاولة مجددًا.'
});

router.post('/register', authLimiter, (req, res, next) => {
  try {
    const fullName = typeof req.body.fullName === 'string' ? req.body.fullName.trim() : '';
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    if (!fullName || fullName.length < 2 || fullName.length > 100) {
      return res.status(400).json({ error: 'أدخل اسمًا صحيحًا بين حرفين و100 حرف.' });
    }
    if (!EMAIL_PATTERN.test(email) || email.length > 160) {
      return res.status(400).json({ error: 'أدخل بريدًا إلكترونيًا صالحًا.' });
    }
    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.' });
    }

    const hash = bcrypt.hashSync(password, 12);
    const result = db.prepare('INSERT INTO users(full_name, email, password_hash) VALUES (?, ?, ?)').run(fullName, email, hash);
    const donorRole = db.prepare("SELECT id FROM roles WHERE name = 'donor'").get();
    db.prepare('INSERT INTO user_roles(user_id, role_id) VALUES (?, ?)').run(result.lastInsertRowid, donorRole.id);

    req.session.regenerate((sessionError) => {
      if (sessionError) {
        return res.status(500).json({ error: 'تعذر إنشاء الجلسة.' });
      }
      req.session.userId = result.lastInsertRowid;
      res.status(201).json({ user: getUser(req.session.userId) });
    });
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'هذا البريد مسجل مسبقًا.' });
    }
    next(error);
  }
});

router.post('/login', authLimiter, (req, res, next) => {
  try {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      return res.status(400).json({ error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' });
    }

    const user = db.prepare('SELECT id, password_hash, is_active FROM users WHERE email = ? COLLATE NOCASE').get(email);
    if (!user || !user.is_active || !bcrypt.compareSync(password, user.password_hash)) {
      return res.status(401).json({ error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' });
    }

    req.session.regenerate((sessionError) => {
      if (sessionError) {
        return res.status(500).json({ error: 'تعذر إنشاء الجلسة.' });
      }
      req.session.userId = user.id;
      res.json({ user: getUser(user.id) });
    });
  } catch (error) {
    next(error);
  }
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('mbt.sid');
    res.json({ ok: true });
  });
});

router.get('/me', requireAuth, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ user: req.user });
});

router.get('/profile', requireAuth, (req, res, next) => {
  try {
    const profile = db.prepare(`
      SELECT u.id, u.full_name, u.email, u.preferred_language, u.created_at,
        GROUP_CONCAT(r.name, ',') AS roles
      FROM users u
      LEFT JOIN user_roles ur ON ur.user_id = u.id
      LEFT JOIN roles r ON r.id = ur.role_id
      WHERE u.id = ?
      GROUP BY u.id
    `).get(req.user.id);

    const donations = db.prepare(`
      SELECT d.id, d.amount_minor, d.amount_usd_minor, d.currency, d.payment_method,
        d.payment_reference, d.donor_note, d.status, d.created_at,
        d.campaign_id, c.title AS campaign_title
      FROM donations d
      LEFT JOIN campaigns c ON c.id = d.campaign_id
      WHERE d.donor_user_id = ?
      ORDER BY d.id DESC
    `).all(req.user.id);

    let approvedUsdMinor = 0;
    let approvedCount = 0;
    let pendingCount = 0;
    const campaignIds = new Set();

    for (const d of donations) {
      if (d.status === 'approved') {
        approvedCount++;
        approvedUsdMinor += Number(d.amount_usd_minor || 0);
      } else if (d.status === 'pending') {
        pendingCount++;
      }
      if (d.campaign_id != null) campaignIds.add(d.campaign_id);
    }

    res.set('Cache-Control', 'no-store');
    res.json({
      profile,
      stats: {
        totalDonations: donations.length,
        approvedCount,
        pendingCount,
        approvedUsdMinor,
        campaignsSupported: campaignIds.size
      },
      donations
    });
  } catch (error) {
    next(error);
  }
});

router.patch('/profile', requireAuth, (req, res, next) => {
  try {
    const fullName = typeof req.body.fullName === 'string' ? req.body.fullName.trim() : '';
    const preferredLanguage = ['ar', 'tr', 'en'].includes(req.body.preferredLanguage)
      ? req.body.preferredLanguage
      : null;

    if (fullName.length < 2 || fullName.length > 100) {
      return res.status(400).json({ error: 'أدخل اسمًا صحيحًا بين حرفين و100 حرف.' });
    }

    if (preferredLanguage) {
      db.prepare('UPDATE users SET full_name = ?, preferred_language = ? WHERE id = ?')
        .run(fullName, preferredLanguage, req.user.id);
    } else {
      db.prepare('UPDATE users SET full_name = ? WHERE id = ?').run(fullName, req.user.id);
    }

    res.json({ ok: true, user: getUser(req.user.id) });
  } catch (error) {
    next(error);
  }
});

router.patch('/password', requireAuth, (req, res, next) => {
  try {
    const currentPassword = typeof req.body.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body.newPassword === 'string' ? req.body.newPassword : '';

    if (newPassword.length < 8 || newPassword.length > 128) {
      return res.status(400).json({ error: 'يجب أن تتكون كلمة المرور الجديدة من 8 أحرف على الأقل.' });
    }

    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
    if (!row || !bcrypt.compareSync(currentPassword, row.password_hash)) {
      return res.status(400).json({ error: 'كلمة المرور الحالية غير صحيحة.' });
    }

    const nextHash = bcrypt.hashSync(newPassword, 12);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(nextHash, req.user.id);
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

// Team Join Request (logged-in donor requests to join the team; admin decides new vs link existing)
router.get('/join-request', requireAuth, (req, res, next) => {
  try {
    const roles = (req.user.roles || '').split(',').filter(Boolean);
    const isAlreadyTeam = roles.includes('admin') || roles.includes('supervisor') || roles.includes('team_member');
    const latest = db.prepare(`
      SELECT id, requested_name, branch, note, status, reviewed_at, created_at
      FROM team_join_requests
      WHERE user_id = ?
      ORDER BY id DESC
      LIMIT 1
    `).get(req.user.id);

    res.set('Cache-Control', 'no-store');
    res.json({ isAlreadyTeam, request: latest || null });
  } catch (error) {
    next(error);
  }
});

router.post('/join-request', requireAuth, (req, res, next) => {
  try {
    const roles = (req.user.roles || '').split(',').filter(Boolean);
    if (roles.includes('admin') || roles.includes('supervisor') || roles.includes('team_member')) {
      return res.status(400).json({ error: 'أنت عضو في الفريق بالفعل.' });
    }

    const existingPending = db.prepare(
      "SELECT id FROM team_join_requests WHERE user_id = ? AND status = 'pending'"
    ).get(req.user.id);
    if (existingPending) {
      return res.status(409).json({ error: 'لديك طلب انضمام قيد المراجعة بالفعل.' });
    }

    const requestedName = typeof req.body.requestedName === 'string' && req.body.requestedName.trim()
      ? req.body.requestedName.trim()
      : req.user.full_name;
    const branch = ['turkey', 'syria', 'other'].includes(req.body.branch) ? req.body.branch : 'turkey';
    const note = typeof req.body.note === 'string' ? req.body.note.trim().slice(0, 400) : '';

    if (requestedName.length < 2 || requestedName.length > 100) {
      return res.status(400).json({ error: 'أدخل اسمًا صحيحًا بين حرفين و100 حرف.' });
    }

    const result = db.prepare(`
      INSERT INTO team_join_requests(user_id, requested_name, branch, note)
      VALUES (?, ?, ?, ?)
    `).run(req.user.id, requestedName, branch, note || null);

    res.status(201).json({ id: result.lastInsertRowid, status: 'pending' });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
