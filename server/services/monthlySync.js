/**
 * Syncs a user's donor-portal donations into the corresponding Monthly Cycle's
 * monthly_contributions table whenever the user matches a team_members entry
 * (by user_id or full_name). Keeps /donor.html and /monthly-report.html in sync!
 */
const db = require('../db');
const { convertMinorBoth } = require('./fx');

async function syncUserDonationsForMonth(donorUserId, monthKey, recordedBy = null) {
  if (!donorUserId || !/^\d{4}-\d{2}$/.test(monthKey || '')) return;

  const user = db.prepare('SELECT id, full_name FROM users WHERE id = ?').get(donorUserId);
  if (!user) return;

  let member = db.prepare('SELECT id FROM team_members WHERE user_id = ? AND is_active = 1').get(user.id);
  if (!member) {
    member = db.prepare(
      'SELECT id FROM team_members WHERE LOWER(TRIM(full_name)) = LOWER(TRIM(?)) AND is_active = 1'
    ).get(user.full_name);
    if (member) {
      db.prepare('UPDATE team_members SET user_id = ? WHERE id = ?').run(user.id, member.id);
    }
  }
  if (!member) return;

  let cycle = db.prepare('SELECT id FROM monthly_cycles WHERE month_key = ?').get(monthKey);
  if (!cycle) {
    const res = db.prepare(
      "INSERT INTO monthly_cycles(month_key, title, report_currency) VALUES (?, ?, 'TRY')"
    ).run(monthKey, `تقرير شهر ${monthKey}`);
    cycle = { id: res.lastInsertRowid };
  }

  const rows = db.prepare(`
    SELECT amount_minor, currency, status
    FROM donations
    WHERE donor_user_id = ? AND strftime('%Y-%m', created_at) = ? AND status IN ('approved', 'pending')
  `).all(user.id, monthKey);

  const approvedRows = rows.filter(r => r.status === 'approved');
  const activeRows = approvedRows.length ? approvedRows : rows;

  if (!activeRows.length) {
    db.prepare('DELETE FROM monthly_contributions WHERE cycle_id = ? AND member_id = ?')
      .run(cycle.id, member.id);
    return;
  }

  let totalTryMinor = 0;
  let totalUsdMinor = 0;
  for (const r of activeRows) {
    const conv = await convertMinorBoth(r.amount_minor, r.currency);
    totalTryMinor += conv.amountTryMinor;
    totalUsdMinor += conv.amountUsdMinor;
  }

  const sameCurrency = activeRows.every(r => r.currency === activeRows[0].currency);
  const displayCurrency = sameCurrency ? activeRows[0].currency : 'TRY';
  const displayAmountMinor = sameCurrency
    ? activeRows.reduce((acc, r) => acc + Number(r.amount_minor || 0), 0)
    : totalTryMinor;
  const finalStatus = approvedRows.length ? 'approved' : 'pending';

  db.prepare(`
    INSERT INTO monthly_contributions(
      cycle_id, member_id, amount_minor, currency,
      amount_try_minor, amount_usd_minor, status, recorded_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(cycle_id, member_id) DO UPDATE SET
      amount_minor = excluded.amount_minor,
      currency = excluded.currency,
      amount_try_minor = excluded.amount_try_minor,
      amount_usd_minor = excluded.amount_usd_minor,
      status = excluded.status,
      paid_at = datetime('now'),
      recorded_by = excluded.recorded_by
  `).run(cycle.id, member.id, displayAmountMinor, displayCurrency, totalTryMinor, totalUsdMinor, finalStatus, recordedBy || user.id);
}

module.exports = { syncUserDonationsForMonth };
