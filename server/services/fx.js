/**
 * Automatic Currency-to-USD Conversion Service
 * Fetches live exchange rates (no API key required) with a 30-minute memory cache
 * and safe fallback reference rates if external network is unavailable.
 */

const CACHE_TTL_MS = 30 * 60 * 1000;

// Fallback rates: value of 1 unit of currency in USD
const FALLBACK_TO_USD = {
  USD: 1,
  EUR: 1.08,
  TRY: 0.0285
};

let cache = {
  fetchedAt: 0,
  toUsd: { ...FALLBACK_TO_USD }
};

async function refreshRatesIfNeeded() {
  if (Date.now() - cache.fetchedAt < CACHE_TTL_MS) {
    return cache.toUsd;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);

  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD', {
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
    if (res.ok) {
      const data = await res.json();
      const rates = data?.rates || {};
      const next = { USD: 1 };
      for (const code of ['TRY', 'EUR']) {
        if (Number.isFinite(rates[code]) && rates[code] > 0) {
          next[code] = Number((1 / rates[code]).toFixed(6));
        } else {
          next[code] = FALLBACK_TO_USD[code];
        }
      }
      cache = { fetchedAt: Date.now(), toUsd: next };
    }
  } catch {
    // Keep last known / fallback rates silently so donations never fail offline.
  } finally {
    clearTimeout(timer);
  }

  return cache.toUsd;
}

async function getRateToUsd(currency) {
  const code = String(currency || 'USD').toUpperCase();
  if (code === 'USD') return 1;
  const map = await refreshRatesIfNeeded();
  return map[code] || FALLBACK_TO_USD[code] || 1;
}

async function convertMinorToUsd(amountMinor, currency) {
  const rate = await getRateToUsd(currency);
  return {
    fxRateToUsd: rate,
    amountUsdMinor: Math.round(Number(amountMinor) * rate)
  };
}

module.exports = { getRateToUsd, convertMinorToUsd };
