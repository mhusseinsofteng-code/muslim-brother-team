/**
 * Multi-Currency Conversion Service (SYP <-> TRY <-> USD <-> EUR)
 * Uses admin-configured market rates from SQLite (crucial for SYP/TRY accuracy)
 * with live fallback for TRY/EUR -> USD when available.
 */
const db = require('../db');

const CACHE_TTL_MS = 30 * 60 * 1000;
let liveCache = { fetchedAt: 0, tryPerUsd: null, usdPerEur: null };

function getStoredRates() {
  const row = db.prepare('SELECT syp_per_try, try_per_usd, usd_per_eur, updated_at FROM exchange_rates WHERE id = 1').get();
  return {
    syp_per_try: Number(row?.syp_per_try) || 370,
    try_per_usd: Number(row?.try_per_usd) || 35.5,
    usd_per_eur: Number(row?.usd_per_eur) || 1.08,
    updated_at: row?.updated_at || null
  };
}

async function refreshLiveIfNeeded() {
  if (Date.now() - liveCache.fetchedAt < CACHE_TTL_MS && liveCache.tryPerUsd) {
    return liveCache;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', {
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
    if (res.ok) {
      const data = await res.json();
      const r = data?.rates || {};
      liveCache = {
        fetchedAt: Date.now(),
        tryPerUsd: Number.isFinite(r.TRY) && r.TRY > 0 ? Number(r.TRY.toFixed(4)) : null,
        usdPerEur: Number.isFinite(r.EUR) && r.EUR > 0 ? Number((1 / r.EUR).toFixed(4)) : null
      };
    }
  } catch {
    // Offline fallback uses admin-configured rates cleanly.
  } finally {
    clearTimeout(timer);
  }
  return liveCache;
}

async function getEffectiveRates() {
  const stored = getStoredRates();
  await refreshLiveIfNeeded();
  return {
    syp_per_try: stored.syp_per_try,
    try_per_usd: stored.try_per_usd || liveCache.tryPerUsd || 35.5,
    usd_per_eur: stored.usd_per_eur || liveCache.usdPerEur || 1.08,
    updated_at: stored.updated_at
  };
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
  getEffectiveRates,
  getRateToUsd,
  convertMinorToUsd,
  convertMinorToTry,
  convertMinorBoth
};
