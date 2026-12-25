const express = require('express');
const db = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { convertMinorToUsd } = require('../services/fx');
const { syncUserDonationsForMonth } = require('../services/monthlySync');
const { buildRecordI18n, parseI18n } = require('../services/translator');

const router = express.Router();

router.use(requireAuth, requireAdmin);

const SAFE_IMAGE_URL = /^(https:\/\/|\/images\/[a-z0-9_-]+\.(?:webp|png|jpe?g)$)/i;
const VALID_CAMPAIGN_STATUSES = ['draft', 'active', 'completed', 'archived'];

router.get('/summary', (req, res, next) => {
  try {
    const total = db.prepare('SELECT COUNT(*) AS count FROM donations').get().count;
    const pending = db.prepare("SELECT COUNT(*) AS count FROM donations WHERE status = 'pending'").get().count;
    const users = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
    const campaigns = db.prepare("SELECT COUNT(*) AS count FROM campaigns WHERE status IN ('active','completed')").get().count;
    const unreadMessages = db.prepare('SELECT COUNT(*) AS count FROM contact_messages WHERE is_read = 0').get().count;

    const finance = db.prepare(`
      SELECT COALESCE(SUM(CASE WHEN status = 'approved' THEN amount_usd_minor ELSE 0 END), 0) AS approvedUsdMinor,
        SUM(CASE WHEN status = 'approved' AND amount_usd_minor IS NULL THEN 1 ELSE 0 END) AS unconvertedApproved
      FROM donations
    `).get();

    const currencies = db.prepare(`
      SELECT currency, status, COUNT(*) AS count, COALESCE(SUM(amount_minor), 0) AS amountMinor
      FROM donations GROUP BY currency, status ORDER BY currency, status
    `).all();

    const monthly = db.prepare(`
      SELECT strftime('%Y-%m', created_at) AS month, COALESCE(SUM(amount_usd_minor), 0) AS amountUsdMinor
      FROM donations WHERE status = 'approved' AND amount_usd_minor IS NOT NULL
      GROUP BY strftime('%Y-%m', created_at) ORDER BY month DESC LIMIT 12
    `).all().reverse();

    res.json({
      totalDonations: total,
      pendingDonations: pending,
      users,
      campaigns,
      unreadMessages,
      approvedUsdMinor: finance.approvedUsdMinor,
      unconvertedApproved: finance.unconvertedApproved || 0,
      currencies,
      monthly
    });
  } catch (error) {
    next(error);
  }
});

router.get('/campaigns', (req, res, next) => {
  try {
    const campaigns = db.prepare(`
      SELECT c.id, c.title, c.description, c.target_usd_minor, c.image_url, c.status,
        c.starts_at, c.ends_at, c.is_family_campaign, c.i18n_json,
        COALESCE(SUM(CASE WHEN d.status = 'approved' THEN d.amount_usd_minor ELSE 0 END), 0) AS raised_usd_minor,
        COUNT(d.id) AS donation_count
      FROM campaigns c LEFT JOIN donations d ON d.campaign_id = c.id
      GROUP BY c.id ORDER BY c.id DESC
    `).all().map(c => ({ ...c, i18n: parseI18n(c.i18n_json) }));
    res.json({ campaigns });
  } catch (error) {
    next(error);
  }
});

router.post('/campaigns', async (req, res, next) => {
  try {
    const { title, description, targetUsd, imageUrl, status, startsAt, endsAt, isFamilyCampaign } = req.body;
    const target = Number(targetUsd);
    const safeStatus = status || 'draft';
    const familyFlag = isFamilyCampaign ? 1 : 0;

    if (
      typeof title !== 'string' || !title.trim() || title.trim().length > 120 ||
      typeof description !== 'string' || !description.trim() || description.trim().length > 2000 ||
      !Number.isFinite(target) || target <= 0 || target > 100_000_000 ||
      !VALID_CAMPAIGN_STATUSES.includes(safeStatus)
    ) {
      return res.status(400).json({ error: 'تحقق من عنوان الحملة ووصفها وهدفها وحالتها.' });
    }
    if (imageUrl && (typeof imageUrl !== 'string' || !SAFE_IMAGE_URL.test(imageUrl))) {
      return res.status(400).json({ error: 'رابط الصورة غير صالح.' });
    }

    const i18nJson = await buildRecordI18n({ title: title.trim(), description: description.trim() });

    const result = db.prepare(
      'INSERT INTO campaigns(title,description,target_usd_minor,image_url,status,starts_at,ends_at,is_family_campaign,i18n_json) VALUES(?,?,?,?,?,?,?,?,?)'
    ).run(title.trim(), description.trim(), Math.round(target * 100), imageUrl || null, safeStatus, startsAt || null, endsAt || null, familyFlag, i18nJson);

    res.status(201).json({ id: result.lastInsertRowid });
  } catch (error) {
    next(error);
  }
});

router.patch('/campaigns/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const current = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(id);
    if (!current) {
      return res.status(404).json({ error: 'الحملة غير موجودة.' });
    }

    const { title, description, targetUsd, imageUrl, status, startsAt, endsAt, isFamilyCampaign } = req.body;
    const nextTitle = title ?? current.title;
    const nextDescription = description ?? current.description;
    const target = targetUsd == null ? current.target_usd_minor / 100 : Number(targetUsd);
    const nextStatus = status ?? current.status;
    const nextFamilyFlag = isFamilyCampaign === undefined ? current.is_family_campaign : (isFamilyCampaign ? 1 : 0);

    if (
      typeof nextTitle !== 'string' || !nextTitle.trim() || nextTitle.length > 120 ||
      typeof nextDescription !== 'string' || !nextDescription.trim() || nextDescription.length > 2000 ||
      !Number.isFinite(target) || target <= 0 || !VALID_CAMPAIGN_STATUSES.includes(nextStatus)
    ) {
      return res.status(400).json({ error: 'بيانات الحملة غير صحيحة.' });
    }

    const nextImage = imageUrl === undefined ? current.image_url : imageUrl;
    if (nextImage && (typeof nextImage !== 'string' || !SAFE_IMAGE_URL.test(nextImage))) {
      return res.status(400).json({ error: 'رابط الصورة غير صالح.' });
    }

    const i18nJson = await buildRecordI18n({ title: nextTitle.trim(), description: nextDescription.trim() });

    db.prepare(
      "UPDATE campaigns SET title=?,description=?,target_usd_minor=?,image_url=?,status=?,starts_at=?,ends_at=?,is_family_campaign=?,i18n_json=?,updated_at=datetime('now') WHERE id=?"
    ).run(
      nextTitle.trim(),
      nextDescription.trim(),
      Math.round(target * 100),
      nextImage || null,
      nextStatus,
      startsAt === undefined ? current.starts_at : startsAt || null,
      endsAt === undefined ? current.ends_at : endsAt || null,
      nextFamilyFlag,
      i18nJson,
      id
    );
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

// Allows administrator to delete any campaign; linked donations are safely preserved as general donations.
router.delete('/campaigns/:id', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'معرّف الحملة غير صالح.' });
    }

    const deleteTx = db.transaction(() => {
      db.prepare('UPDATE donations SET campaign_id = NULL WHERE campaign_id = ?').run(id);
      return db.prepare('DELETE FROM campaigns WHERE id = ?').run(id);
    });

    const result = deleteTx();
    if (!result.changes) {
      return res.status(404).json({ error: 'الحملة غير موجودة.' });
    }
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

router.get('/donations', (req, res, next) => {
  try {
    const rows = db.prepare(`
      SELECT d.id, d.amount_minor, d.amount_usd_minor, d.fx_rate_to_usd, d.currency, d.payment_method,
        d.payment_reference, d.status, d.created_at, u.full_name, u.email, c.title AS campaign_title
      FROM donations d JOIN users u ON u.id = d.donor_user_id LEFT JOIN campaigns c ON c.id = d.campaign_id
      ORDER BY d.id DESC
    `).all();
    res.json({ donations: rows });
  } catch (error) {
    next(error);
  }
});

router.patch('/donations/:id/exchange-rate', async (req, res, next) => {
  try {
    const donation = db.prepare(
      "SELECT id, amount_minor, currency FROM donations WHERE id = ? AND status = 'approved' AND amount_usd_minor IS NULL"
    ).get(Number(req.params.id));

    if (!donation) {
      return res.status(404).json({ error: 'لا يوجد تبرع مقبول يحتاج إلى سعر صرف.' });
    }
    const { fxRateToUsd, amountUsdMinor } = await convertMinorToUsd(donation.amount_minor, donation.currency);
    db.prepare('UPDATE donations SET fx_rate_to_usd = ?, amount_usd_minor = ? WHERE id = ?')
      .run(fxRateToUsd, amountUsdMinor, donation.id);
    res.json({ ok: true, fxRateToUsd, amountUsdMinor });
  } catch (error) {
    next(error);
  }
});

router.patch('/donations/:id/status', async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'الحالة المطلوبة غير صحيحة.' });
    }
    const donation = db.prepare(
      "SELECT id, donor_user_id, amount_minor, currency, fx_rate_to_usd, amount_usd_minor, created_at FROM donations WHERE id = ? AND status = 'pending'"
    ).get(Number(req.params.id));

    if (!donation) {
      return res.status(404).json({ error: 'لم يُعثر على تبرع معلّق بهذا الرقم.' });
    }

    let rate = donation.fx_rate_to_usd ?? null;
    let usdMinor = donation.amount_usd_minor ?? null;
    if (status === 'approved' && (rate == null || usdMinor == null)) {
      const converted = await convertMinorToUsd(donation.amount_minor, donation.currency);
      rate = converted.fxRateToUsd;
      usdMinor = converted.amountUsdMinor;
    }

    const result = db.prepare(`
      UPDATE donations SET status = ?, reviewed_at = datetime('now'), reviewed_by = ?,
        fx_rate_to_usd = ?, amount_usd_minor = ?
      WHERE id = ? AND status = 'pending'
    `).run(status, req.user.id, rate, usdMinor, donation.id);

    if (!result.changes) {
      return res.status(404).json({ error: 'لم يُعثر على تبرع معلّق بهذا الرقم.' });
    }
    await syncUserDonationsForMonth(donation.donor_user_id, String(donation.created_at || '').slice(0, 7), req.user.id);
    res.json({ ok: true, fxRateToUsd: rate, amountUsdMinor: usdMinor });
  } catch (error) {
    next(error);
  }
});

// Edit an existing donation's amount/currency and auto-recalculate USD equivalent
router.patch('/donations/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const current = db.prepare('SELECT * FROM donations WHERE id = ?').get(id);
    if (!current) return res.status(404).json({ error: 'التبرع غير موجود.' });

    const amount = Number(req.body.amount);
    const currency = ['TRY', 'SYP', 'USD', 'EUR'].includes(req.body.currency) ? req.body.currency : current.currency;
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000) {
      return res.status(400).json({ error: 'أدخل مبلغًا صحيحًا أكبر من الصفر.' });
    }

    const amountMinor = Math.round(amount * 100);
    const { fxRateToUsd, amountUsdMinor } = await convertMinorToUsd(amountMinor, currency);

    db.prepare(`
      UPDATE donations
      SET amount_minor = ?, currency = ?, fx_rate_to_usd = ?, amount_usd_minor = ?
      WHERE id = ?
    `).run(amountMinor, currency, fxRateToUsd, amountUsdMinor, id);

    await syncUserDonationsForMonth(current.donor_user_id, String(current.created_at || '').slice(0, 7), req.user.id);
    res.json({ ok: true, amountMinor, currency, amountUsdMinor });
  } catch (error) {
    next(error);
  }
});

// Delete a donation completely so its amount is immediately removed from all totals
router.delete('/donations/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const current = db.prepare('SELECT donor_user_id, created_at FROM donations WHERE id = ?').get(id);
    if (!current) return res.status(404).json({ error: 'التبرع غير موجود.' });
    db.prepare('DELETE FROM donations WHERE id = ?').run(id);
    await syncUserDonationsForMonth(current.donor_user_id, String(current.created_at || '').slice(0, 7), req.user.id);
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

router.get('/users', (req, res, next) => {
  try {
    const users = db.prepare(`
      SELECT u.id, u.full_name, u.email, u.is_active, u.created_at,
        GROUP_CONCAT(r.name, ',') AS roles,
        (SELECT tm.id FROM team_members tm WHERE tm.user_id = u.id AND tm.is_active = 1 LIMIT 1) AS linked_member_id,
        (SELECT tm.full_name FROM team_members tm WHERE tm.user_id = u.id AND tm.is_active = 1 LIMIT 1) AS linked_member_name
      FROM users u
      LEFT JOIN user_roles ur ON ur.user_id = u.id
      LEFT JOIN roles r ON r.id = ur.role_id
      GROUP BY u.id
      ORDER BY u.id DESC
    `).all();
    res.json({ users });
  } catch (error) {
    next(error);
  }
});

// Securely link a registered user account to one of the official pre-loaded team_members
router.patch('/users/:id/link-member', async (req, res, next) => {
  try {
    const userId = Number(req.params.id);
    const memberId = req.body.memberId === '' || req.body.memberId == null ? null : Number(req.body.memberId);
    if (!Number.isInteger(userId)) {
      return res.status(400).json({ error: 'معرّف المستخدم غير صالح.' });
    }

    const linkTx = db.transaction(() => {
      db.prepare('UPDATE team_members SET user_id = NULL WHERE user_id = ?').run(userId);
      if (memberId !== null) {
        const member = db.prepare('SELECT id, full_name FROM team_members WHERE id = ? AND is_active = 1').get(memberId);
        if (!member) throw Object.assign(new Error('العضو غير موجود في القائمة.'), { status: 404 });
        db.prepare('UPDATE team_members SET user_id = ? WHERE id = ?').run(userId, memberId);
        db.prepare('UPDATE users SET full_name = ? WHERE id = ?').run(member.full_name, userId);
      }
    });
    linkTx();
    if (memberId !== null) {
      await syncUserDonationsForMonth(userId, new Date().toISOString().slice(0, 7), req.user.id);
    }
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

router.patch('/users/:id/status', (req, res, next) => {
  try {
    const userId = Number(req.params.id);
    const { isActive } = req.body;
    if (!Number.isInteger(userId) || ![true, false].includes(isActive)) {
      return res.status(400).json({ error: 'قيمة حالة الحساب غير صحيحة.' });
    }
    if (userId === req.user.id && isActive === false) {
      return res.status(400).json({ error: 'لا يمكنك تعطيل حسابك الحالي.' });
    }

    const target = db.prepare(`
      SELECT u.id, GROUP_CONCAT(r.name, ',') AS roles
      FROM users u LEFT JOIN user_roles ur ON ur.user_id = u.id
      LEFT JOIN roles r ON r.id = ur.role_id WHERE u.id = ? GROUP BY u.id
    `).get(userId);

    if (!target) {
      return res.status(404).json({ error: 'الحساب غير موجود.' });
    }

    if (isActive === false && target.roles?.split(',').includes('admin')) {
      const activeAdmins = db.prepare(`
        SELECT COUNT(DISTINCT u.id) AS count FROM users u
        JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
        WHERE r.name = 'admin' AND u.is_active = 1
      `).get().count;
      if (activeAdmins <= 1) {
        return res.status(400).json({ error: 'لا يمكن تعطيل آخر حساب مدير نشط.' });
      }
    }

    db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(isActive ? 1 : 0, userId);
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

router.patch('/users/:id/role', (req, res, next) => {
  try {
    const userId = Number(req.params.id);
    const { role } = req.body;
    if (!Number.isInteger(userId) || !['donor', 'team_member', 'supervisor'].includes(role)) {
      return res.status(400).json({ error: 'الدور المطلوب غير صالح.' });
    }
    const exists = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
    if (!exists) {
      return res.status(404).json({ error: 'الحساب غير موجود.' });
    }

    const roleId = db.prepare('SELECT id FROM roles WHERE name = ?').get(role)?.id;
    const donorRoleId = db.prepare("SELECT id FROM roles WHERE name = 'donor'").get()?.id;
    const adminRoleId = db.prepare("SELECT id FROM roles WHERE name = 'admin'").get()?.id;
    const teamRoleId = db.prepare("SELECT id FROM roles WHERE name = 'team_member'").get()?.id;
    const supervisorRoleId = db.prepare("SELECT id FROM roles WHERE name = 'supervisor'").get()?.id;

    const updateRoles = db.transaction(() => {
      const isAdmin = db.prepare('SELECT 1 FROM user_roles WHERE user_id = ? AND role_id = ?').get(userId, adminRoleId);
      if (isAdmin) return false;
      db.prepare('DELETE FROM user_roles WHERE user_id = ? AND role_id IN (?, ?, ?)').run(userId, donorRoleId, teamRoleId, supervisorRoleId);
      db.prepare('INSERT INTO user_roles(user_id, role_id) VALUES (?, ?)').run(userId, roleId);
      return true;
    });

    if (!updateRoles()) {
      return res.status(400).json({ error: 'لا يمكن تغيير صلاحية المدير من هذه الصفحة.' });
    }
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

router.get('/impact-metrics', (req, res, next) => {
  try {
    const metrics = db.prepare('SELECT families_supported, volunteers, projects_completed FROM impact_metrics WHERE id = 1').get();
    res.json({ metrics });
  } catch (error) {
    next(error);
  }
});

router.patch('/impact-metrics', (req, res, next) => {
  try {
    const fields = ['familiesSupported', 'volunteers', 'projectsCompleted'];
    const values = fields.map(key => (req.body[key] === '' || req.body[key] == null ? null : Number(req.body[key])));
    if (values.some(v => v !== null && (!Number.isInteger(v) || v < 0 || v > 100_000_000))) {
      return res.status(400).json({ error: 'أدخل أعدادًا صحيحة غير سالبة.' });
    }
    db.prepare(
      "UPDATE impact_metrics SET families_supported = ?, volunteers = ?, projects_completed = ?, updated_at = datetime('now') WHERE id = 1"
    ).run(...values);
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

// Contact messages inbox for administrators
router.get('/messages', (req, res, next) => {
  try {
    const messages = db.prepare(`
      SELECT id, sender_name, sender_email, message_body, is_read, created_at
      FROM contact_messages
      ORDER BY is_read ASC, id DESC
      LIMIT 50
    `).all();
    res.json({ messages });
  } catch (error) {
    next(error);
  }
});

router.patch('/messages/:id/read', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const result = db.prepare('UPDATE contact_messages SET is_read = 1 WHERE id = ?').run(id);
    if (!result.changes) {
      return res.status(404).json({ error: 'الرسالة غير موجودة.' });
    }
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

// ============================================================================
// Team Join Requests (Admin approves as NEW member OR links to EXISTING member)
// ============================================================================
router.get('/join-requests', (req, res, next) => {
  try {
    const requests = db.prepare(`
      SELECT r.id, r.user_id, r.requested_name, r.branch, r.note, r.status,
        r.linked_member_id, r.created_at, r.reviewed_at,
        u.full_name AS account_name, u.email,
        m.full_name AS linked_member_name
      FROM team_join_requests r
      JOIN users u ON u.id = r.user_id
      LEFT JOIN team_members m ON m.id = r.linked_member_id
      ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, r.id DESC
      LIMIT 100
    `).all();

    const availableMembers = db.prepare(`
      SELECT id, full_name, branch, user_id
      FROM team_members
      WHERE is_active = 1 AND user_id IS NULL
      ORDER BY CASE branch WHEN 'turkey' THEN 0 WHEN 'syria' THEN 1 ELSE 2 END, id ASC
    `).all();

    res.set('Cache-Control', 'no-store');
    res.json({ requests, availableMembers });
  } catch (error) {
    next(error);
  }
});

router.post('/join-requests/:id/approve', async (req, res, next) => {
  try {
    const requestId = Number(req.params.id);
    const joinReq = db.prepare('SELECT * FROM team_join_requests WHERE id = ?').get(requestId);
    if (!joinReq) return res.status(404).json({ error: 'طلب الانضمام غير موجود.' });
    if (joinReq.status !== 'pending') {
      return res.status(400).json({ error: 'تمت معالجة هذا الطلب مسبقًا.' });
    }

    const existingMemberId = req.body.existingMemberId ? Number(req.body.existingMemberId) : null;
    const mode = existingMemberId ? 'link' : 'new';
    const branch = ['turkey', 'syria', 'other'].includes(req.body.branch) ? req.body.branch : joinReq.branch;

    const teamRoleId = db.prepare("SELECT id FROM roles WHERE name = 'team_member'").get()?.id;
    const donorRoleId = db.prepare("SELECT id FROM roles WHERE name = 'donor'").get()?.id;
    const adminRoleId = db.prepare("SELECT id FROM roles WHERE name = 'admin'").get()?.id;
    const supervisorRoleId = db.prepare("SELECT id FROM roles WHERE name = 'supervisor'").get()?.id;

    let finalMemberId = null;

    const approveTx = db.transaction(() => {
      // 1. Link to existing roster member OR insert brand-new team member
      if (mode === 'link') {
        const targetMember = db.prepare('SELECT id, user_id FROM team_members WHERE id = ? AND is_active = 1').get(existingMemberId);
        if (!targetMember) {
          throw Object.assign(new Error('العضو المحدد غير موجود.'), { status: 404 });
        }
        // Detach any old link for this user first
        db.prepare('UPDATE team_members SET user_id = NULL WHERE user_id = ?').run(joinReq.user_id);
        db.prepare('UPDATE team_members SET user_id = ? WHERE id = ?').run(joinReq.user_id, existingMemberId);
        finalMemberId = existingMemberId;
      } else {
        db.prepare('UPDATE team_members SET user_id = NULL WHERE user_id = ?').run(joinReq.user_id);
        const inserted = db.prepare(
          'INSERT INTO team_members(full_name, branch, user_id) VALUES (?, ?, ?)'
        ).run(joinReq.requested_name, branch, joinReq.user_id);
        finalMemberId = inserted.lastInsertRowid;
      }

      // 2. Grant team_member role (preserving admin/supervisor if already set)
      const hasHigher = db.prepare(
        'SELECT 1 FROM user_roles WHERE user_id = ? AND role_id IN (?, ?)'
      ).get(joinReq.user_id, adminRoleId, supervisorRoleId);
      if (!hasHigher && teamRoleId) {
        if (donorRoleId) {
          db.prepare('DELETE FROM user_roles WHERE user_id = ? AND role_id = ?').run(joinReq.user_id, donorRoleId);
        }
        db.prepare('INSERT OR IGNORE INTO user_roles(user_id, role_id) VALUES (?, ?)').run(joinReq.user_id, teamRoleId);
      }

      // 3. Mark join request approved
      db.prepare(`
        UPDATE team_join_requests
        SET status = 'approved', linked_member_id = ?, reviewed_by = ?, reviewed_at = datetime('now')
        WHERE id = ?
      `).run(finalMemberId, req.user.id, requestId);
    });

    approveTx();

    // Sync any donations this user already made in the current month into the monthly report
    const currentMonth = new Date().toISOString().slice(0, 7);
    await syncUserDonationsForMonth(joinReq.user_id, currentMonth, req.user.id).catch(() => {});

    res.json({ ok: true, mode, memberId: finalMemberId });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    next(error);
  }
});

router.post('/join-requests/:id/reject', (req, res, next) => {
  try {
    const requestId = Number(req.params.id);
    const result = db.prepare(`
      UPDATE team_join_requests
      SET status = 'rejected', reviewed_by = ?, reviewed_at = datetime('now')
      WHERE id = ? AND status = 'pending'
    `).run(req.user.id, requestId);

    if (!result.changes) {
      return res.status(404).json({ error: 'طلب الانضمام غير موجود أو تمت معالجته مسبقًا.' });
    }
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
