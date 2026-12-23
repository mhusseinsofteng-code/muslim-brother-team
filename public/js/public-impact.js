async function refreshPublicImpact() {
  const target = document.getElementById('publicTotal');
  const heroTarget = document.getElementById('heroPublicTotal');
  if (!target && !heroTarget) return;

  try {
    const data = await api('/api/public/impact');
    const lang = localStorage.getItem('mbt-language') || 'ar';
    const amountUsd = (Number(data.totalUsdMinor) || 0) / 100;
    const fmt = (val) => new Intl.NumberFormat(lang, { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(val);

    if (typeof animateCounter === 'function') {
      if (target) animateCounter(target, amountUsd, fmt);
      if (heroTarget) animateCounter(heroTarget, amountUsd, fmt);
    } else {
      if (target) target.textContent = fmt(amountUsd);
      if (heroTarget) heroTarget.textContent = fmt(amountUsd);
    }

    if (data.legacyUnconverted) {
      const note = document.getElementById('publicImpactNote');
      if (note) note.hidden = false;
    }
  } catch {
    if (target) target.textContent = '—';
    if (heroTarget) heroTarget.textContent = '—';
  }
}

function initQuickGive() {
  const chipsHost = document.getElementById('quickGiveChips');
  const ctaBtn = document.getElementById('quickGiveBtn');
  if (!chipsHost || !ctaBtn) return;

  let selectedAmount = '50';
  let baseUrl = '/login.html';

  // If already logged in, send directly to /donor.html instead of /login.html
  fetch('/api/auth/me', { headers: { Accept: 'application/json' } })
    .then(r => (r.ok ? r.json() : null))
    .then(data => {
      if (data?.user) {
        baseUrl = '/donor.html';
        ctaBtn.href = `${baseUrl}?amount=${encodeURIComponent(selectedAmount)}`;
      }
    })
    .catch(() => {});

  chipsHost.addEventListener('click', (e) => {
    const chip = e.target.closest('.amount-chip[data-amount]');
    if (!chip) return;
    selectedAmount = chip.dataset.amount;
    chipsHost.querySelectorAll('.amount-chip').forEach(btn => {
      const isActive = btn === chip;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });
    ctaBtn.href = `${baseUrl}?amount=${encodeURIComponent(selectedAmount)}`;
  });
}

document.addEventListener('DOMContentLoaded', () => {
  refreshPublicImpact();
  initQuickGive();
});
document.addEventListener('mbt:languageChanged', refreshPublicImpact);
