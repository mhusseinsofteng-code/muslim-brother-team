const express = require('express');
const db = require('../db');
const {
  requireAuth,
  requireAdmin,
  requireSupervisor,
  requireTeamMember,
  isSupervisorOrAdmin
} = require('../middleware/auth');
const {
  getEffectiveRates,
  fetchLiveRatesFromApi,
  convertMinorBoth,
  convertMinorToTry
} = require('../services/fx');
const { buildRecordI18n, parseI18n } = require('../services/translator');

const router = express.Router();
router.use(requireAuth, requireTeamMember);

const VALID_CURRENCIES = ['TRY', 'SYP', 'USD', 'EUR'];

// ============================================================================
// 1. Exchange Rates (SYP <-> TRY <-> USD <-> EUR)
// ============================================================================
router.get('/rates', async (req, res, next) => {
  try {
    const rates = await getEffectiveRates();
    res.json({ rates });
  } catch (error) {
    next(error);
  }
});

router.patch('/rates', requireAdmin, (req, res, next) => {
  try {
    const sypPerTry = Number(req.body.sypPerTry);
    const tryPerUsd = Number(req.body.tryPerUsd);
    const usdPerEur = Number(req.body.usdPerEur);

    if (
      !Number.isFinite(sypPerTry) || sypPerTry <= 0 ||
      !Number.isFinite(tryPerUsd) || tryPerUsd <= 0 ||
      !Number.isFinite(usdPerEur) || usdPerEur <= 0
    ) {
      return res.status(400).json({ error: 'أدخل أسعار صرف صالحة وأكبر من الصفر.' });
    }

    db.prepare(`
      UPDATE exchange_rates
      SET syp_per_try = ?, try_per_usd = ?, usd_per_eur = ?, use_live_rates = 0, updated_at = datetime('now')
      WHERE id = 1
    `).run(sypPerTry, tryPerUsd, usdPerEur);

    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

router.post('/rates/sync', requireAdmin, async (req, res, next) => {
  try {
    const synced = await fetchLiveRatesFromApi();
    if (!synced) {
      return res.status(503).json({ error: 'تعذر الاتصال بمزود أسعار الصرف العالمي حاليًا.' });
    }
    res.json({ ok: true, rates: { ...synced, source: 'live' } });
  } catch (error) {
    next(error);
  }
});

// ============================================================================
// 2. Team Roster (Branches: Turkey / Syria)
// ============================================================================
router.get('/members', (req, res, next) => {
  try {
    const members = db.prepare(`
      SELECT id, full_name, branch, user_id, is_active, created_at
      FROM team_members
      WHERE is_active = 1
      ORDER BY CASE branch WHEN 'turkey' THEN 0 WHEN 'syria' THEN 1 ELSE 2 END, id ASC
    `).all();
    res.json({ members });
  } catch (error) {
    next(error);
  }
});

router.post('/members', requireAdmin, (req, res, next) => {
  try {
    const fullName = typeof req.body.fullName === 'string' ? req.body.fullName.trim() : '';
    const branch = ['turkey', 'syria', 'other'].includes(req.body.branch) ? req.body.branch : 'turkey';
    if (fullName.length < 2 || fullName.length > 100) {
      return res.status(400).json({ error: 'أدخل اسم العضو بشكل صحيح.' });
    }
    const result = db.prepare('INSERT INTO team_members(full_name, branch) VALUES (?, ?)').run(fullName, branch);
    res.status(201).json({ id: result.lastInsertRowid });
  } catch (error) {
    next(error);
  }
});

router.delete('/members/:id', requireAdmin, (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const result = db.prepare('UPDATE team_members SET is_active = 0 WHERE id = ?').run(id);
    if (!result.changes) return res.status(404).json({ error: 'العضو غير موجود.' });
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

// ============================================================================
// 3. Beneficiary Families (Auto-numbered 01, 02, ... — Strictly Team-Only!)
// ============================================================================
router.get('/families', (req, res, next) => {
  try {
    const families = db.prepare(`
      SELECT f.id, f.family_number, f.full_name, f.region, f.members_count,
        f.financial_status, f.family_status, f.health_status, f.notes, f.i18n_json,
        f.campaign_id, c.title AS campaign_title, c.i18n_json AS campaign_i18n_json,
        f.status, f.last_assisted_at, f.created_at
      FROM families f
      LEFT JOIN campaigns c ON c.id = f.campaign_id
      ORDER BY f.family_number ASC
    `).all().map(f => ({
      ...f,
      i18n: parseI18n(f.i18n_json),
      campaign_i18n: parseI18n(f.campaign_i18n_json)
    }));
    res.json({ families });
  } catch (error) {
    next(error);
  }
});

router.post('/families', requireAdmin, async (req, res, next) => {
  try {
    const fullName = typeof req.body.fullName === 'string' ? req.body.fullName.trim() : '';
    if (fullName.length < 2 || fullName.length > 140) {
      return res.status(400).json({ error: 'أدخل اسم العائلة بشكل صحيح.' });
    }
    const maxNum = db.prepare('SELECT COALESCE(MAX(family_number), 0) AS maxNum FROM families').get().maxNum;
    const nextNumber = maxNum + 1;

    const membersCount = req.body.membersCount === '' || req.body.membersCount == null
      ? null
      : Number(req.body.membersCount);
    const campaignId = req.body.campaignId === '' || req.body.campaignId == null
      ? null
      : Number(req.body.campaignId);

    const region = (req.body.region || '').trim() || null;
    const financialStatus = (req.body.financialStatus || '').trim() || null;
    const familyStatus = (req.body.familyStatus || '').trim() || null;
    const healthStatus = (req.body.healthStatus || '').trim() || null;
    const notes = (req.body.notes || '').trim() || null;

    const i18nJson = await buildRecordI18n({
      full_name: fullName,
      region: region || '',
      financial_status: financialStatus || '',
      family_status: familyStatus || '',
      health_status: healthStatus || '',
      notes: notes || ''
    });

    const result = db.prepare(`
      INSERT INTO families(
        family_number, full_name, region, members_count,
        financial_status, family_status, health_status, notes, campaign_id, i18n_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      nextNumber,
      fullName,
      region,
      Number.isInteger(membersCount) && membersCount >= 0 ? membersCount : null,
      financialStatus,
      familyStatus,
      healthStatus,
      notes,
      Number.isInteger(campaignId) ? campaignId : null,
      i18nJson
    );

    res.status(201).json({ id: result.lastInsertRowid, family_number: nextNumber });
  } catch (error) {
    next(error);
  }
});

router.patch('/families/:id', requireAdmin, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const current = db.prepare('SELECT * FROM families WHERE id = ?').get(id);
    if (!current) return res.status(404).json({ error: 'العائلة غير موجودة.' });

    const fullName = req.body.fullName !== undefined ? String(req.body.fullName).trim() : current.full_name;
    const status = ['active', 'paused', 'graduated'].includes(req.body.status) ? req.body.status : current.status;
    const membersCount = req.body.membersCount === undefined
      ? current.members_count
      : (req.body.membersCount === '' || req.body.membersCount === null ? null : Number(req.body.membersCount));
    const region = req.body.region !== undefined ? (String(req.body.region).trim() || null) : current.region;
    const financialStatus = req.body.financialStatus !== undefined ? (String(req.body.financialStatus).trim() || null) : current.financial_status;
    const familyStatus = req.body.familyStatus !== undefined ? (String(req.body.familyStatus).trim() || null) : current.family_status;
    const healthStatus = req.body.healthStatus !== undefined ? (String(req.body.healthStatus).trim() || null) : current.health_status;
    const notes = req.body.notes !== undefined ? (String(req.body.notes).trim() || null) : current.notes;

    const i18nJson = await buildRecordI18n({
      full_name: fullName,
      region: region || '',
      financial_status: financialStatus || '',
      family_status: familyStatus || '',
      health_status: healthStatus || '',
      notes: notes || ''
    });

    db.prepare(`
      UPDATE families
      SET full_name = ?, region = ?, members_count = ?, financial_status = ?,
          family_status = ?, health_status = ?, notes = ?, status = ?, i18n_json = ?
      WHERE id = ?
    `).run(
      fullName,
      region,
      membersCount,
      financialStatus,
      familyStatus,
      healthStatus,
      notes,
      status,
      i18nJson,
      id
    );
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

router.delete('/families/:id', requireAdmin, (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const result = db.prepare('DELETE FROM families WHERE id = ?').run(id);
    if (!result.changes) return res.status(404).json({ error: 'العائلة غير موجودة.' });
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

// ============================================================================
// 4. Monthly Collection Cycles & Role-Aware Report (PDF & WhatsApp Ready)
// ============================================================================
function computeCycleSummary(cycle) {
  const contribSum = db.prepare(`
    SELECT COUNT(CASE WHEN status = 'approved' THEN 1 END) AS paidCount,
      COUNT(CASE WHEN status = 'pending' THEN 1 END) AS pendingCount,
      COALESCE(SUM(CASE WHEN status = 'approved' THEN amount_try_minor ELSE 0 END), 0) AS collectedTryMinor,
      COALESCE(SUM(CASE WHEN status = 'approved' THEN amount_usd_minor ELSE 0 END), 0) AS collectedUsdMinor
    FROM monthly_contributions
    WHERE cycle_id = ?
  `).get(cycle.id);

  const totalMembers = db.prepare('SELECT COUNT(*) AS count FROM team_members WHERE is_active = 1').get().count;
  const paidCount = contribSum?.paidCount || 0;
  const pendingCount = contribSum?.pendingCount || 0;
  const collectedTryMinor = contribSum?.collectedTryMinor || 0;
  const carryoverInTryMinor = Number(cycle.carryover_in_try_minor || 0);
  const totalAvailableTryMinor = carryoverInTryMinor + collectedTryMinor;
  const distributedTryMinor = Number(cycle.distributed_try_minor || 0);
  const remainingTryMinor = totalAvailableTryMinor - distributedTryMinor;
  const participationPct = totalMembers > 0
    ? Number(((paidCount / totalMembers) * 100).toFixed(1))
    : 0;

  return {
    totalMembers,
    paidCount,
    pendingCount,
    unpaidCount: Math.max(0, totalMembers - paidCount),
    participationPct,
    carryoverInTryMinor,
    collectedTryMinor,
    collectedUsdMinor: contribSum?.collectedUsdMinor || 0,
    totalAvailableTryMinor,
    distributedTryMinor,
    remainingTryMinor
  };
}

// Live monthly fund summary shown prominently on /voting.html so members always see how much is collected this month!
router.get('/monthly-overview', async (req, res, next) => {
  try {
    const rates = await getEffectiveRates();
    const latestCycle = db.prepare('SELECT * FROM monthly_cycles ORDER BY month_key DESC, id DESC LIMIT 1').get();
    const currentMonthKey = latestCycle ? latestCycle.month_key : new Date().toISOString().slice(0, 7);

    // Approved + pending donor donations for this month (from donations table)
    const donorMonth = db.prepare(`
      SELECT COUNT(CASE WHEN status = 'approved' THEN 1 END) AS count,
        COALESCE(SUM(CASE WHEN status = 'approved' THEN amount_usd_minor ELSE 0 END), 0) AS usdMinor,
        COUNT(CASE WHEN status = 'pending' THEN 1 END) AS pendingCount,
        COALESCE(SUM(CASE WHEN status = 'pending' THEN amount_usd_minor ELSE 0 END), 0) AS pendingUsdMinor
      FROM donations
      WHERE strftime('%Y-%m', created_at) = ?
    `).get(currentMonthKey);

    const donorUsdMinor = Number(donorMonth?.usdMinor || 0);
    const pendingDonorUsdMinor = Number(donorMonth?.pendingUsdMinor || 0);
    const donorTryMinor = Math.round(donorUsdMinor * (rates.try_per_usd || 38));

    const cycleSummary = latestCycle ? computeCycleSummary(latestCycle) : {
      totalMembers: db.prepare('SELECT COUNT(*) AS count FROM team_members WHERE is_active = 1').get().count,
      paidCount: 0,
      participationPct: 0,
      carryoverInTryMinor: 0,
      collectedTryMinor: 0,
      collectedUsdMinor: 0,
      distributedTryMinor: 0,
      remainingTryMinor: 0
    };

    const totalMonthTryMinor = cycleSummary.collectedTryMinor + donorTryMinor;
    const totalMonthUsdMinor = cycleSummary.collectedUsdMinor + donorUsdMinor;
    const totalAvailableTryMinor = cycleSummary.carryoverInTryMinor + totalMonthTryMinor - cycleSummary.distributedTryMinor;

    res.set('Cache-Control', 'no-store');
    res.json({
      monthKey: currentMonthKey,
      cycleTitle: latestCycle?.title || currentMonthKey,
      cycleI18n: parseI18n(latestCycle?.i18n_json),
      rates,
      teamCollectedTryMinor: cycleSummary.collectedTryMinor,
      donorCollectedTryMinor: donorTryMinor,
      donorCollectedUsdMinor: donorUsdMinor,
      donorCount: donorMonth?.count || 0,
      pendingDonorUsdMinor,
      pendingDonorCount: donorMonth?.pendingCount || 0,
      carryoverInTryMinor: cycleSummary.carryoverInTryMinor,
      distributedTryMinor: cycleSummary.distributedTryMinor,
      totalMonthTryMinor,
      totalMonthUsdMinor,
      totalAvailableTryMinor: Math.max(0, totalAvailableTryMinor),
      paidMembers: cycleSummary.paidCount,
      totalMembers: cycleSummary.totalMembers,
      participationPct: cycleSummary.participationPct
    });
  } catch (error) {
    next(error);
  }
});

router.get('/cycles', (req, res, next) => {
  try {
    const cycles = db.prepare('SELECT * FROM monthly_cycles ORDER BY month_key DESC, id DESC').all();
    res.json({
      cycles: cycles.map(c => ({ ...c, i18n: parseI18n(c.i18n_json), summary: computeCycleSummary(c) }))
    });
  } catch (error) {
    next(error);
  }
});

router.post('/cycles', requireAdmin, async (req, res, next) => {
  try {
    const monthKey = typeof req.body.monthKey === 'string' ? req.body.monthKey.trim() : '';
    const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
    const reportCurrency = VALID_CURRENCIES.includes(req.body.reportCurrency) ? req.body.reportCurrency : 'TRY';
    const collectionDate = (req.body.collectionDate || '').trim() || null;

    if (!/^\d{4}-\d{2}$/.test(monthKey) || title.length < 2) {
      return res.status(400).json({ error: 'أدخل الشهر بصيغة YYYY-MM وعنوان التقرير.' });
    }

    // Auto-pull remaining balance from the most recent previous cycle as carryover!
    let carryoverInTryMinor = 0;
    if (req.body.carryoverTry !== undefined && req.body.carryoverTry !== '') {
      carryoverInTryMinor = Math.round(Number(req.body.carryoverTry) * 100);
    } else {
      const prev = db.prepare('SELECT * FROM monthly_cycles ORDER BY month_key DESC, id DESC LIMIT 1').get();
      if (prev) {
        carryoverInTryMinor = Math.max(0, computeCycleSummary(prev).remainingTryMinor);
      }
    }

    const notes = (req.body.notes || '').trim() || null;
    const i18nJson = await buildRecordI18n({ title, notes: notes || '' });

    const result = db.prepare(`
      INSERT INTO monthly_cycles(month_key, title, report_currency, collection_date, carryover_in_try_minor, notes, i18n_json)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(monthKey, title, reportCurrency, collectionDate, carryoverInTryMinor, notes, i18nJson);

    res.status(201).json({ id: result.lastInsertRowid, carryoverInTryMinor });
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'يوجد دورة شهرية مسجلة مسبقًا لهذا الشهر.' });
    }
    next(error);
  }
});

router.patch('/cycles/:id', requireAdmin, (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const current = db.prepare('SELECT * FROM monthly_cycles WHERE id = ?').get(id);
    if (!current) return res.status(404).json({ error: 'الدورة الشهرية غير موجودة.' });

    const distributedTryMinor = req.body.distributedTry !== undefined
      ? Math.max(0, Math.round(Number(req.body.distributedTry) * 100))
      : current.distributed_try_minor;
    const carryoverInTryMinor = req.body.carryoverTry !== undefined
      ? Math.max(0, Math.round(Number(req.body.carryoverTry) * 100))
      : current.carryover_in_try_minor;
    const reportCurrency = VALID_CURRENCIES.includes(req.body.reportCurrency)
      ? req.body.reportCurrency
      : current.report_currency;
    const status = ['open', 'closed'].includes(req.body.status) ? req.body.status : current.status;

    db.prepare(`
      UPDATE monthly_cycles
      SET distributed_try_minor = ?, carryover_in_try_minor = ?, report_currency = ?,
          collection_date = ?, status = ?, notes = ?
      WHERE id = ?
    `).run(
      distributedTryMinor,
      carryoverInTryMinor,
      reportCurrency,
      req.body.collectionDate !== undefined ? ((req.body.collectionDate || '').trim() || null) : current.collection_date,
      status,
      req.body.notes !== undefined ? ((req.body.notes || '').trim() || null) : current.notes,
      id
    );
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

router.get('/cycles/:id/report', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const cycle = db.prepare('SELECT * FROM monthly_cycles WHERE id = ?').get(id);
    if (!cycle) return res.status(404).json({ error: 'الدورة الشهرية غير موجودة.' });

    const canSeeAmounts = isSupervisorOrAdmin(req.user);
    const rates = await getEffectiveRates();
    const summary = computeCycleSummary(cycle);

    const rows = db.prepare(`
      SELECT m.id, m.full_name, m.branch, m.user_id,
        c.amount_minor, c.currency, c.amount_try_minor, c.amount_usd_minor, c.status AS contrib_status, c.paid_at, c.note
      FROM team_members m
      LEFT JOIN monthly_contributions c ON c.member_id = m.id AND c.cycle_id = ?
      WHERE m.is_active = 1
      ORDER BY CASE m.branch WHEN 'turkey' THEN 0 WHEN 'syria' THEN 1 ELSE 2 END, m.id ASC
    `).all(id);

    // Strip individual amounts server-side for regular team_members!
    const members = rows.map(r => ({
      id: r.id,
      full_name: r.full_name,
      branch: r.branch,
      is_me: r.user_id === req.user.id || r.full_name.trim() === req.user.full_name.trim(),
      paid: r.amount_minor != null && r.contrib_status === 'approved',
      pending: r.amount_minor != null && r.contrib_status === 'pending',
      paid_at: r.paid_at || null,
      ...(canSeeAmounts ? {
        amount_minor: r.amount_minor ?? null,
        currency: r.currency || null,
        amount_try_minor: r.amount_try_minor ?? null,
        amount_usd_minor: r.amount_usd_minor ?? null,
        note: r.note || null
      } : {})
    }));

    // Also include families assisted in this cycle's voting round (if any)
    const distributions = db.prepare(`
      SELECT ad.amount_minor, ad.currency, ad.distributed_at, f.family_number, f.full_name, f.region, f.i18n_json
      FROM aid_distributions ad
      JOIN families f ON f.id = ad.family_id
      JOIN voting_rounds vr ON vr.id = ad.round_id
      WHERE vr.cycle_id = ?
      ORDER BY f.family_number ASC
    `).all(id).map(d => ({ ...d, i18n: parseI18n(d.i18n_json) }));

    res.set('Cache-Control', 'no-store');
    res.json({
      cycle: { ...cycle, i18n: parseI18n(cycle.i18n_json) },
      summary,
      rates,
      canSeeAmounts,
      members,
      distributions
    });
  } catch (error) {
    next(error);
  }
});

router.post('/cycles/:id/contributions', requireSupervisor, async (req, res, next) => {
  try {
    const cycleId = Number(req.params.id);
    const memberId = Number(req.body.memberId);
    const amount = Number(req.body.amount);
    const currency = VALID_CURRENCIES.includes(req.body.currency) ? req.body.currency : 'TRY';

    if (!Number.isInteger(cycleId) || !Number.isInteger(memberId) || !Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ error: 'تحقق من العضو والمبلغ والعملة.' });
    }

    const amountMinor = Math.round(amount * 100);
    const { amountTryMinor, amountUsdMinor } = await convertMinorBoth(amountMinor, currency);

    db.prepare(`
      INSERT INTO monthly_contributions(cycle_id, member_id, amount_minor, currency, amount_try_minor, amount_usd_minor, status, note, recorded_by)
      VALUES (?, ?, ?, ?, ?, ?, 'approved', ?, ?)
      ON CONFLICT(cycle_id, member_id) DO UPDATE SET
        amount_minor = excluded.amount_minor,
        currency = excluded.currency,
        amount_try_minor = excluded.amount_try_minor,
        amount_usd_minor = excluded.amount_usd_minor,
        status = 'approved',
        note = excluded.note,
        paid_at = datetime('now'),
        recorded_by = excluded.recorded_by
    `).run(cycleId, memberId, amountMinor, currency, amountTryMinor, amountUsdMinor, (req.body.note || '').trim() || null, req.user.id);

    res.json({ ok: true, amountTryMinor, amountUsdMinor });
  } catch (error) {
    next(error);
  }
});

// Member self-submits their monthly contribution -> waits for supervisor/admin approval
router.post('/cycles/:id/my-contribution', async (req, res, next) => {
  try {
    const cycleId = Number(req.params.id);
    const amount = Number(req.body.amount);
    const currency = VALID_CURRENCIES.includes(req.body.currency) ? req.body.currency : 'TRY';

    if (!Number.isInteger(cycleId) || !Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ error: 'أدخل مبلغًا صحيحًا أكبر من الصفر.' });
    }

    let member = db.prepare('SELECT id FROM team_members WHERE user_id = ? AND is_active = 1').get(req.user.id);
    if (!member) {
      member = db.prepare('SELECT id FROM team_members WHERE LOWER(TRIM(full_name)) = LOWER(TRIM(?)) AND is_active = 1').get(req.user.full_name);
      if (member) {
        db.prepare('UPDATE team_members SET user_id = ? WHERE id = ?').run(req.user.id, member.id);
      }
    }
    if (!member) {
      return res.status(404).json({ error: 'اسم حسابك غير مربوط بقائمة أعضاء الفريق بعد. تأكد من تطابق الاسم أو تواصل مع الإدارة.' });
    }

    const amountMinor = Math.round(amount * 100);
    const { amountTryMinor, amountUsdMinor } = await convertMinorBoth(amountMinor, currency);

    db.prepare(`
      INSERT INTO monthly_contributions(cycle_id, member_id, amount_minor, currency, amount_try_minor, amount_usd_minor, status, note, recorded_by)
      VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)
      ON CONFLICT(cycle_id, member_id) DO UPDATE SET
        amount_minor = excluded.amount_minor,
        currency = excluded.currency,
        amount_try_minor = excluded.amount_try_minor,
        amount_usd_minor = excluded.amount_usd_minor,
        status = 'pending',
        note = excluded.note,
        paid_at = datetime('now'),
        recorded_by = excluded.recorded_by
    `).run(cycleId, member.id, amountMinor, currency, amountTryMinor, amountUsdMinor, (req.body.note || '').trim() || null, req.user.id);

    res.status(201).json({ ok: true, status: 'pending' });
  } catch (error) {
    next(error);
  }
});

router.patch('/cycles/:id/contributions/:memberId/approve', requireSupervisor, (req, res, next) => {
  try {
    const result = db.prepare(
      "UPDATE monthly_contributions SET status = 'approved' WHERE cycle_id = ? AND member_id = ?"
    ).run(Number(req.params.id), Number(req.params.memberId));
    if (!result.changes) return res.status(404).json({ error: 'لم يُعثر على المساهمة.' });
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

router.delete('/cycles/:id/contributions/:memberId', requireSupervisor, (req, res, next) => {
  try {
    db.prepare('DELETE FROM monthly_contributions WHERE cycle_id = ? AND member_id = ?')
      .run(Number(req.params.id), Number(req.params.memberId));
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

// ============================================================================
// 5. Monthly Family Voting Rounds (Secret Ballot while open)
// ============================================================================
function resolveEffectiveRoundBudget(round) {
  let effectiveBudgetMinor = Number(round.total_budget_minor || 0);
  let effectiveMaxSelections = Number(round.max_selections || 1);

  if (round.auto_from_cycle && round.cycle_id && round.currency === 'TRY') {
    const cycle = db.prepare('SELECT * FROM monthly_cycles WHERE id = ?').get(round.cycle_id);
    if (cycle) {
      const sum = computeCycleSummary(cycle);
      if (sum.totalAvailableTryMinor > 0) {
        effectiveBudgetMinor = sum.totalAvailableTryMinor;
        effectiveMaxSelections = Math.max(1, Math.floor(effectiveBudgetMinor / Math.max(1, round.per_family_minor)));
      }
    }
  }
  return { effectiveBudgetMinor, effectiveMaxSelections };
}

router.get('/voting/rounds', (req, res, next) => {
  try {
    const canSeeLiveBeforeVote = isSupervisorOrAdmin(req.user);
    const rounds = db.prepare(`
      SELECT vr.*, c.title AS campaign_title, mc.month_key AS cycle_month
      FROM voting_rounds vr
      LEFT JOIN campaigns c ON c.id = vr.campaign_id
      LEFT JOIN monthly_cycles mc ON mc.id = vr.cycle_id
      ORDER BY CASE vr.status WHEN 'open' THEN 0 WHEN 'closed' THEN 1 ELSE 2 END, vr.id DESC
    `).all();

    const enriched = rounds.map(r => {
      const { effectiveBudgetMinor, effectiveMaxSelections } = resolveEffectiveRoundBudget(r);

      const myVotes = db.prepare(
        'SELECT family_id FROM round_votes WHERE round_id = ? AND voter_user_id = ?'
      ).all(r.id, req.user.id).map(v => v.family_id);

      const voterCount = db.prepare(
        'SELECT COUNT(DISTINCT voter_user_id) AS count FROM round_votes WHERE round_id = ?'
      ).get(r.id).count;

      const totalVotesCast = db.prepare(
        'SELECT COUNT(*) AS count FROM round_votes WHERE round_id = ?'
      ).get(r.id).count;

      // Secret-until-voted: reveal live percentages only after member votes (or for supervisors/admins, or once closed)
      const canSeeTally = r.status !== 'open' || canSeeLiveBeforeVote || myVotes.length > 0;

      let tally = null;
      if (canSeeTally) {
        const rawTally = db.prepare(`
          SELECT f.id AS family_id, f.family_number, f.full_name, f.region, f.members_count,
            f.i18n_json, f.last_assisted_at, COUNT(rv.voter_user_id) AS vote_count
          FROM families f
          LEFT JOIN round_votes rv ON rv.family_id = f.id AND rv.round_id = ?
          WHERE f.status = 'active' AND (? IS NULL OR f.campaign_id IS NULL OR f.campaign_id = ?)
          GROUP BY f.id
          ORDER BY vote_count DESC, COALESCE(f.last_assisted_at, '1970-01-01') ASC, f.family_number ASC
        `).all(r.id, r.campaign_id, r.campaign_id);

        tally = rawTally.map(item => ({
          ...item,
          i18n: parseI18n(item.i18n_json),
          vote_pct: voterCount > 0 ? Math.round((item.vote_count / voterCount) * 100) : 0,
          share_pct: totalVotesCast > 0 ? Math.round((item.vote_count / totalVotesCast) * 100) : 0
        }));
      }

      const winners = r.status === 'distributed'
        ? db.prepare(`
            SELECT ad.family_id, f.family_number, f.full_name, f.i18n_json, ad.amount_minor, ad.currency
            FROM aid_distributions ad
            JOIN families f ON f.id = ad.family_id
            WHERE ad.round_id = ?
            ORDER BY f.family_number ASC
          `).all(r.id).map(w => ({ ...w, i18n: parseI18n(w.i18n_json) }))
        : [];

      return {
        ...r,
        i18n: parseI18n(r.i18n_json),
        total_budget_minor: effectiveBudgetMinor,
        max_selections: effectiveMaxSelections,
        myVotes,
        voterCount,
        canSeeTally,
        tally,
        winners
      };
    });

    res.set('Cache-Control', 'no-store');
    res.json({ rounds: enriched });
  } catch (error) {
    next(error);
  }
});

router.post('/voting/rounds', requireAdmin, async (req, res, next) => {
  try {
    const title = typeof req.body.title === 'string' ? req.body.title.trim() : '';
    const perFamily = Number(req.body.perFamily);
    const currency = VALID_CURRENCIES.includes(req.body.currency) ? req.body.currency : 'TRY';
    const cycleId = req.body.cycleId ? Number(req.body.cycleId) : null;
    const campaignId = req.body.campaignId ? Number(req.body.campaignId) : null;
    const autoFromCycle = req.body.autoFromCycle ? 1 : 0;

    let totalBudget = Number(req.body.totalBudget || 0);
    if (autoFromCycle && cycleId && currency === 'TRY') {
      const cycle = db.prepare('SELECT * FROM monthly_cycles WHERE id = ?').get(cycleId);
      if (cycle) {
        const sum = computeCycleSummary(cycle);
        if (sum.totalAvailableTryMinor > 0) {
          totalBudget = sum.totalAvailableTryMinor / 100;
        }
      }
    }
    if (!Number.isFinite(totalBudget) || totalBudget <= 0) {
      totalBudget = perFamily; // Allow opening round before first monthly payment arrives
    }

    if (title.length < 2 || !Number.isFinite(perFamily) || perFamily <= 0) {
      return res.status(400).json({ error: 'أدخل عنوان الجولة وحصة الأسرة بشكل صحيح.' });
    }

    const computedMax = Math.max(1, Math.floor(totalBudget / perFamily));
    const maxSelections = req.body.maxSelections ? Math.max(1, Number(req.body.maxSelections)) : computedMax;
    const i18nJson = await buildRecordI18n({ title });

    const result = db.prepare(`
      INSERT INTO voting_rounds(cycle_id, campaign_id, title, total_budget_minor, per_family_minor, currency, max_selections, auto_from_cycle, closes_at, i18n_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      cycleId,
      campaignId,
      title,
      Math.round(totalBudget * 100),
      Math.round(perFamily * 100),
      currency,
      maxSelections,
      autoFromCycle,
      (req.body.closesAt || '').trim() || null,
      i18nJson
    );

    res.status(201).json({ id: result.lastInsertRowid, maxSelections });
  } catch (error) {
    next(error);
  }
});

router.post('/voting/rounds/:id/vote', (req, res, next) => {
  try {
    const roundId = Number(req.params.id);
    const round = db.prepare('SELECT * FROM voting_rounds WHERE id = ?').get(roundId);
    if (!round) return res.status(404).json({ error: 'جولة التصويت غير موجودة.' });
    if (round.status !== 'open') return res.status(400).json({ error: 'التصويت مغلق لهذه الجولة.' });

    const { effectiveMaxSelections } = resolveEffectiveRoundBudget(round);
    const rawIds = Array.isArray(req.body.familyIds) ? req.body.familyIds : [];
    const familyIds = [...new Set(rawIds.map(Number).filter(n => Number.isInteger(n) && n > 0))];

    if (familyIds.length === 0) {
      return res.status(400).json({ error: 'اختر عائلة واحدة على الأقل.' });
    }
    if (familyIds.length > effectiveMaxSelections) {
      return res.status(400).json({ error: `الحد الأقصى للاختيار في هذه الجولة هو ${effectiveMaxSelections} أسر.` });
    }

    // Validate every familyId exists and is active to prevent FK 500 errors
    const placeholders = familyIds.map(() => '?').join(',');
    const validCount = db.prepare(`SELECT COUNT(*) AS count FROM families WHERE status = 'active' AND id IN (${placeholders})`).get(...familyIds).count;
    if (validCount !== familyIds.length) {
      return res.status(400).json({ error: 'بعض الأسر المختارة غير صالحة أو غير نشطة.' });
    }

    const saveVotes = db.transaction(() => {
      db.prepare('DELETE FROM round_votes WHERE round_id = ? AND voter_user_id = ?').run(roundId, req.user.id);
      const insert = db.prepare('INSERT INTO round_votes(round_id, voter_user_id, family_id) VALUES (?, ?, ?)');
      for (const fid of familyIds) {
        insert.run(roundId, req.user.id, fid);
      }
    });
    saveVotes();

    res.json({ ok: true, count: familyIds.length });
  } catch (error) {
    next(error);
  }
});

router.patch('/voting/rounds/:id/close', requireAdmin, (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const result = db.prepare("UPDATE voting_rounds SET status = 'closed' WHERE id = ? AND status = 'open'").run(id);
    if (!result.changes) return res.status(400).json({ error: 'الجولة مغلقة بالفعل أو غير موجودة.' });
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

// Delete / cancel a voting round (admin only)
router.delete('/voting/rounds/:id', requireAdmin, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const round = db.prepare('SELECT * FROM voting_rounds WHERE id = ?').get(id);
    if (!round) return res.status(404).json({ error: 'جولة التصويت غير موجودة.' });

    let revertTryMinor = 0;
    if (round.status === 'distributed' && round.cycle_id) {
      const distRows = db.prepare('SELECT amount_minor, currency FROM aid_distributions WHERE round_id = ?').all(id);
      for (const d of distRows) {
        revertTryMinor += await convertMinorToTry(d.amount_minor, d.currency);
      }
    }

    const delTx = db.transaction(() => {
      db.prepare('DELETE FROM aid_distributions WHERE round_id = ?').run(id);
      db.prepare('DELETE FROM round_votes WHERE round_id = ?').run(id);
      db.prepare('DELETE FROM voting_rounds WHERE id = ?').run(id);
      if (revertTryMinor > 0 && round.cycle_id) {
        db.prepare('UPDATE monthly_cycles SET distributed_try_minor = MAX(0, distributed_try_minor - ?) WHERE id = ?')
          .run(revertTryMinor, round.cycle_id);
      }
    });
    delTx();
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
});

router.post('/voting/rounds/:id/distribute', requireAdmin, async (req, res, next) => {
  try {
    const roundId = Number(req.params.id);
    const round = db.prepare('SELECT * FROM voting_rounds WHERE id = ?').get(roundId);
    if (!round) return res.status(404).json({ error: 'جولة التصويت غير موجودة.' });
    if (round.status === 'distributed') return res.status(400).json({ error: 'تم اعتماد التوزيع لهذه الجولة مسبقًا.' });

    const { effectiveMaxSelections } = resolveEffectiveRoundBudget(round);
    let winnerIds = Array.isArray(req.body.familyIds) ? req.body.familyIds.map(Number).filter(Boolean) : [];
    if (!winnerIds.length) {
      // Auto-select top N by vote count using live effectiveMaxSelections
      winnerIds = db.prepare(`
        SELECT f.id
        FROM families f
        LEFT JOIN round_votes rv ON rv.family_id = f.id AND rv.round_id = ?
        WHERE f.status = 'active' AND (? IS NULL OR f.campaign_id IS NULL OR f.campaign_id = ?)
        GROUP BY f.id
        ORDER BY COUNT(rv.voter_user_id) DESC, COALESCE(f.last_assisted_at, '1970-01-01') ASC, f.family_number ASC
        LIMIT ?
      `).all(roundId, round.campaign_id, round.campaign_id, effectiveMaxSelections).map(r => r.id);
    }

    const totalDistributedMinor = winnerIds.length * round.per_family_minor;
    const totalDistributedTryMinor = await convertMinorToTry(totalDistributedMinor, round.currency);

    const finalize = db.transaction(() => {
      const insertDist = db.prepare(`
        INSERT INTO aid_distributions(round_id, family_id, amount_minor, currency, recorded_by)
        VALUES (?, ?, ?, ?, ?)
      `);
      const updateFam = db.prepare("UPDATE families SET last_assisted_at = datetime('now') WHERE id = ?");
      for (const fid of winnerIds) {
        insertDist.run(roundId, fid, round.per_family_minor, round.currency, req.user.id);
        updateFam.run(fid);
      }
      db.prepare("UPDATE voting_rounds SET status = 'distributed' WHERE id = ?").run(roundId);
      if (round.cycle_id) {
        db.prepare('UPDATE monthly_cycles SET distributed_try_minor = distributed_try_minor + ? WHERE id = ?')
          .run(totalDistributedTryMinor, round.cycle_id);
      }
    });
    finalize();

    res.json({ ok: true, distributedFamilies: winnerIds.length });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
