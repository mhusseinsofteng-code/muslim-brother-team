const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { convertMinorToUsd } = require('../services/fx');
const { syncUserDonationsForMonth } = require('../services/monthlySync');

const router = express.Router();

const ALLOWED_CURRENCIES = ['TRY', 'SYP', 'USD', 'EUR'];
const ALLOWED_METHODS = ['bank_transfer', 'cash', 'other'];

router.post('/donations', requireAuth, async (req, res, next) => {
  try {
    const { amount, currency, paymentMethod, paymentReference, note, campaignId } = req.body;
    const parsedAmount = Number(amount);

    if (
      !Number.isFinite(parsedAmount) || parsedAmount <= 0 || parsedAmount > 100_000_000 ||
      !ALLOWED_CURRENCIES.includes(currency) || !ALLOWED_METHODS.includes(paymentMethod)
    ) {
      return res.status(400).json({ error: 'تحقق من المبلغ والعملة وطريقة الدفع.' });
    }

    const cleanReference = typeof paymentReference === 'string' ? paymentReference.trim() : '';
    const cleanNote = typeof note === 'string' ? note.trim() : '';
    if (cleanReference.length > 120) {
      return res.status(400).json({ error: 'مرجع الدفع طويل جدًا (الحد الأقصى 120 حرفًا).' });
    }
    if (cleanNote.length > 500) {
      return res.status(400).json({ error: 'الملاحظة طويلة جدًا (الحد الأقصى 500 حرف).' });
    }

    const amountMinor = Math.round(parsedAmount * 100);
    const selectedCampaignId = campaignId == null || campaignId === '' ? null : Number(campaignId);
    if (selectedCampaignId !== null) {
      const campaign = db.prepare("SELECT id FROM campaigns WHERE id = ? AND status = 'active'").get(selectedCampaignId);
      if (!Number.isInteger(selectedCampaignId) || !campaign) {
        return res.status(400).json({ error: 'الحملة المحددة غير متاحة حاليًا.' });
      }
    }

    // Automatically convert any non-USD currency into USD using live exchange rate.
    const { fxRateToUsd, amountUsdMinor } = await convertMinorToUsd(amountMinor, currency);

    const result = db.prepare(`
      INSERT INTO donations(
        donor_user_id, amount_minor, currency, payment_method,
        payment_reference, donor_note, campaign_id, fx_rate_to_usd, amount_usd_minor
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      req.user.id,
      amountMinor,
      currency,
      paymentMethod,
      cleanReference || null,
      cleanNote || null,
      selectedCampaignId,
      fxRateToUsd,
      amountUsdMinor
    );

    const monthKey = new Date().toISOString().slice(0, 7);
    await syncUserDonationsForMonth(req.user.id, monthKey, req.user.id);

    res.status(201).json({
      id: result.lastInsertRowid,
      amountUsdMinor,
      fxRateToUsd,
      message: 'تم تسجيل التبرع وإرساله للمراجعة.'
    });
  } catch (error) {
    next(error);
  }
});

router.get('/donations/mine', requireAuth, (req, res, next) => {
  try {
    const rows = db.prepare(`
      SELECT d.id, d.amount_minor, d.amount_usd_minor, d.currency, d.payment_method,
        d.payment_reference, d.donor_note, d.status, d.created_at,
        d.campaign_id, c.title AS campaign_title
      FROM donations d
      LEFT JOIN campaigns c ON c.id = d.campaign_id
      WHERE d.donor_user_id = ?
      ORDER BY d.id DESC
    `).all(req.user.id);
    res.set('Cache-Control', 'no-store');
    res.json({ donations: rows });
  } catch (error) {
    next(error);
  }
});

// Authenticated donor's own detailed impact breakdown by campaign/cause.
router.get('/impact/mine', requireAuth, (req, res, next) => {
  try {
    const donations = db.prepare(`
      SELECT d.id, d.amount_minor, d.amount_usd_minor, d.currency, d.payment_method,
        d.payment_reference, d.donor_note, d.status, d.created_at,
        d.campaign_id, c.title AS campaign_title, c.status AS campaign_status
      FROM donations d
      LEFT JOIN campaigns c ON c.id = d.campaign_id
      WHERE d.donor_user_id = ?
      ORDER BY d.created_at DESC, d.id DESC
    `).all(req.user.id);

    const totalsByCurrencyMap = new Map();
    const campaignMap = new Map();
    let approvedCount = 0;
    let pendingCount = 0;
    let rejectedCount = 0;
    let approvedUsdMinor = 0;
    const distinctCampaignIds = new Set();

    for (const d of donations) {
      if (d.status === 'approved') {
        approvedCount++;
        approvedUsdMinor += Number(d.amount_usd_minor || 0);
      } else if (d.status === 'pending') {
        pendingCount++;
      } else if (d.status === 'rejected') {
        rejectedCount++;
      }

      if (d.campaign_id != null) {
        distinctCampaignIds.add(d.campaign_id);
      }

      if (!totalsByCurrencyMap.has(d.currency)) {
        totalsByCurrencyMap.set(d.currency, { currency: d.currency, totalMinor: 0, approvedMinor: 0, count: 0 });
      }
      const curAgg = totalsByCurrencyMap.get(d.currency);
      curAgg.count++;
      if (d.status !== 'rejected') curAgg.totalMinor += Number(d.amount_minor || 0);
      if (d.status === 'approved') curAgg.approvedMinor += Number(d.amount_minor || 0);

      const key = d.campaign_id == null ? 'general' : String(d.campaign_id);
      if (!campaignMap.has(key)) {
        campaignMap.set(key, {
          campaign_id: d.campaign_id ?? null,
          campaign_title: d.campaign_title || null,
          campaign_status: d.campaign_status || null,
          donation_count: 0,
          approved_count: 0,
          pending_count: 0,
          rejected_count: 0,
          approved_usd_minor: 0,
          last_donation_at: d.created_at,
          _currencyMap: new Map(),
          donations: []
        });
      }
      const group = campaignMap.get(key);
      group.donation_count++;
      if (d.status === 'approved') {
        group.approved_count++;
        group.approved_usd_minor += Number(d.amount_usd_minor || 0);
      } else if (d.status === 'pending') {
        group.pending_count++;
      } else if (d.status === 'rejected') {
        group.rejected_count++;
      }

      if (!group._currencyMap.has(d.currency)) {
        group._currencyMap.set(d.currency, { currency: d.currency, amount_minor: 0, approved_minor: 0, count: 0 });
      }
      const gCur = group._currencyMap.get(d.currency);
      gCur.count++;
      if (d.status !== 'rejected') gCur.amount_minor += Number(d.amount_minor || 0);
      if (d.status === 'approved') gCur.approved_minor += Number(d.amount_minor || 0);

      group.donations.push({
        id: d.id,
        amount_minor: d.amount_minor,
        amount_usd_minor: d.amount_usd_minor,
        currency: d.currency,
        payment_method: d.payment_method,
        status: d.status,
        created_at: d.created_at,
        donor_note: d.donor_note || null
      });
    }

    const byCampaign = Array.from(campaignMap.values())
      .map(({ _currencyMap, ...rest }) => ({
        ...rest,
        currency_totals: Array.from(_currencyMap.values())
      }))
      .sort((a, b) => (b.approved_usd_minor - a.approved_usd_minor) || (b.donation_count - a.donation_count));

    res.set('Cache-Control', 'no-store');
    res.json({
      user: { full_name: req.user.full_name },
      summary: {
        totalCount: donations.length,
        approvedCount,
        pendingCount,
        rejectedCount,
        approvedUsdMinor,
        campaignsSupported: distinctCampaignIds.size,
        totalsByCurrency: Array.from(totalsByCurrencyMap.values())
      },
      byCampaign
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
