/**
 * Live Multi-Currency Conversion Service (SYP <-> TRY <-> USD <-> EUR)
 * Fetches real-time market rates from open.er-api.com (no API key required),
 * caches them for 30 minutes, persists the latest live snapshot in SQLite,
 * and allows admins to optionally switch to custom manual rates.
 */
const db = require('../db');

const CACHE_TTL_MS = 30 * 60 * 1000;
let lastLiveFetchAt = 0;

function getStoredRates() {
  const row = db.prepare(
    'SELECT syp_per_try, try_per_usd, usd_per_eur, use_live_rates, updated_at FROM exchange_rates WHERE id = 1'
  ).get();
  return {
    syp_per_try: Number(row?.syp_per_try) || 370,
    try_per_usd: Number(row?.try_per_usd) || 38.0,
    usd_per_eur: Number(row?.usd_per_eur) || 1.08,
    use_live_rates: row?.use_live_rates !== 0,
    updated_at: row?.updated_at || null
  };
}

async function fetchLiveRatesFromApi() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', {
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) return null;
    const data = await res.json();
    const r = data?.rates || {};
    const tryPerUsd = Number.isFinite(r.TRY) && r.TRY > 0 ? Number(r.TRY.toFixed(4)) : null;
    const usdPerEur = Number.isFinite(r.EUR) && r.EUR > 0 ? Number((1 / r.EUR).toFixed(4)) : null;
    const sypPerUsd = Number.isFinite(r.SYP) && r.SYP > 0 ? Number(r.SYP) : null;
    const sypPerTry = (sypPerUsd && tryPerUsd) ? Number((sypPerUsd / tryPerUsd).toFixed(2)) : null;

    if (!tryPerUsd) return null;

    const current = getStoredRates();
    const nextTryPerUsd = tryPerUsd;
    const nextUsdPerEur = usdPerEur || current.usd_per_eur;
    const nextSypPerTry = sypPerTry || current.syp_per_try;

    db.prepare(`
      UPDATE exchange_rates
      SET syp_per_try = ?, try_per_usd = ?, usd_per_eur = ?, use_live_rates = 1, updated_at = datetime('now')
      WHERE id = 1
    `).run(nextSypPerTry, nextTryPerUsd, nextUsdPerEur);

    lastLiveFetchAt = Date.now();
    return getStoredRates();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function getEffectiveRates() {
  const stored = getStoredRates();
  if (stored.use_live_rates && Date.now() - lastLiveFetchAt >= CACHE_TTL_MS) {
    const synced = await fetchLiveRatesFromApi();
    if (synced) return { ...synced, source: 'live' };
  }
  return { ...stored, source: stored.use_live_rates ? 'live' : 'manual' };
}

async function getRateToUsd(currency) {
  const code = String(currency || 'USD').toUpperCase();
  if (code === 'USD') return 1;
  const r = await getEffectiveRates();
  if (code === 'EUR') return r.usd_per_eur;
  if (code === 'TRY') return Number((1 / r.try_per_usd).toFixed(6));
  if (code === 'SYP') return Number((1 / (r.syp_per_try * r.try_per_usd)).toFixed(8));
  return 1;
}

async function convertMinorToUsd(amountMinor, currency) {
  const rate = await getRateToUsd(currency);
  return {
    fxRateToUsd: rate,
    amountUsdMinor: Math.round(Number(amountMinor) * rate)
  };
}

async function convertMinorToTry(amountMinor, currency) {
  const code = String(currency || 'TRY').toUpperCase();
  const r = await getEffectiveRates();
  const val = Number(amountMinor) || 0;
  if (code === 'TRY') return Math.round(val);
  if (code === 'SYP') return Math.round(val / r.syp_per_try);
  if (code === 'USD') return Math.round(val * r.try_per_usd);
  if (code === 'EUR') return Math.round(val * r.usd_per_eur * r.try_per_usd);
  return Math.round(val);
}

async function convertMinorBoth(amountMinor, currency) {
  const [tryMinor, usdRes] = await Promise.all([
    convertMinorToTry(amountMinor, currency),
    convertMinorToUsd(amountMinor, currency)
  ]);
  return {
    amountTryMinor: tryMinor,
    amountUsdMinor: usdRes.amountUsdMinor,
    fxRateToUsd: usdRes.fxRateToUsd
  };
}

module.exports = {
  getStoredRates,
  fetchLiveRatesFromApi,
  getEffectiveRates,
  getRateToUsd,
  convertMinorToUsd,
  convertMinorToTry,
  convertMinorBoth
};
