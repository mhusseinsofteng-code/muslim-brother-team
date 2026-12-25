const IMPACT_DEFAULT_IMAGES = [
  '/images/campaign-food.jpg',
  '/images/campaign-winter.jpg',
  '/images/campaign-education.jpg'
];

const DONUT_COLORS = ['#18493e', '#c6a054', '#2e7d67', '#8f6b29', '#4a9b82', '#d9be83'];

let _impactLoggedIn = false;
let _cachedPublicImpact = null;
let _cachedPersonalImpact = null;

function impactEscape(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

function formatImpactMoney(minor, currency, lang) {
  return new Intl.NumberFormat(lang, { style: 'currency', currency }).format((Number(minor) || 0) / 100);
}

function formatImpactDate(isoLike, lang) {
  if (!isoLike) return '—';
  const parsed = new Date(isoLike.endsWith('Z') ? isoLike : isoLike + 'Z');
  if (Number.isNaN(parsed.getTime())) return isoLike;
  return parsed.toLocaleDateString(lang, { year: 'numeric', month: 'short', day: 'numeric' });
}

function formatImpactMonth(ym, lang) {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym || '—';
  const [year, month] = ym.split('-').map(Number);
  const dt = new Date(Date.UTC(year, month - 1, 1));
  return new Intl.DateTimeFormat(lang, { year: 'numeric', month: 'long', timeZone: 'UTC' }).format(dt);
}

function formatShareLabel(numerator, denominator) {
  if (!denominator || !numerator || numerator <= 0) return { pct: 0, label: '0%', hasMin: false };
  const raw = (numerator / denominator) * 100;
  if (raw > 0 && raw < 1) return { pct: 1, label: '<1%', hasMin: true };
  const rounded = Math.min(100, Math.round(raw));
  return { pct: rounded, label: `${rounded}%`, hasMin: false };
}

function donationMethodLabel(method) {
  return t(method === 'bank_transfer' ? 'bankTransfer' : method === 'cash' ? 'cash' : 'other');
}

function donationStatusLabel(status) {
  return t(status === 'approved' ? 'approved' : status === 'rejected' ? 'rejected' : 'pending');
}

function campaignStatusBadge(status) {
  if (!status) return '';
  const map = {
    active: { key: 'campaignActive', cls: 'approved' },
    completed: { key: 'campaignCompleted', cls: 'approved' },
    draft: { key: 'campaignDraft', cls: '' },
    archived: { key: 'campaignArchived', cls: '' }
  };
  const meta = map[status] || { key: 'campaignActive', cls: '' };
  return `<span class="status ${meta.cls}">${impactEscape(t(meta.key))}</span>`;
}

function renderImpactDonut(campaigns, general, totalUsdMinor, lang) {
  const panel = document.getElementById('impactDonutPanel');
  const svgHost = document.getElementById('impactDonutSvg');
  const legendHost = document.getElementById('impactDonutLegend');
  if (!panel || !svgHost || !legendHost) return;

  const slices = [];
  (campaigns || []).forEach(c => {
    if (Number(c.approved_usd_minor || 0) > 0) {
      slices.push({ label: localizeField(c, 'title', c.title), value: Number(c.approved_usd_minor) });
    }
  });
  if (general && Number(general.approved_usd_minor || 0) > 0) {
    slices.push({ label: t('generalDonationBucket'), value: Number(general.approved_usd_minor) });
  }

  if (!slices.length || !totalUsdMinor) {
    panel.hidden = true;
    return;
  }

  panel.hidden = false;
  const radius = 72;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  const circles = slices.map((slice, idx) => {
    const color = DONUT_COLORS[idx % DONUT_COLORS.length];
    const fraction = slice.value / totalUsdMinor;
    const dash = Math.max(2, fraction * circumference);
    const seg = `<circle cx="96" cy="96" r="${radius}" fill="none" stroke="${color}" stroke-width="24"
      stroke-dasharray="${dash.toFixed(2)} ${(circumference - dash).toFixed(2)}"
      stroke-dashoffset="${(-offset).toFixed(2)}"
      transform="rotate(-90 96 96)">
      <title>${impactEscape(slice.label)}: ${formatImpactMoney(slice.value, 'USD', lang)}</title>
    </circle>`;
    offset += dash;
    return seg;
  }).join('');

  svgHost.innerHTML = `
    <svg viewBox="0 0 192 192" class="donut-svg" role="img" aria-label="${impactEscape(t('distributionChartTitle'))}">
      <circle cx="96" cy="96" r="${radius}" fill="none" stroke="var(--color-border)" stroke-width="24"></circle>
      ${circles}
      <text x="96" y="92" text-anchor="middle" class="donut-center-value">${formatImpactMoney(totalUsdMinor, 'USD', lang)}</text>
      <text x="96" y="112" text-anchor="middle" class="donut-center-label">USD</text>
    </svg>
  `;

  legendHost.innerHTML = slices.map((slice, idx) => {
    const color = DONUT_COLORS[idx % DONUT_COLORS.length];
    const share = formatShareLabel(slice.value, totalUsdMinor);
    return `<div class="donut-legend-item">
      <span class="donut-swatch" style="background:${color}"></span>
      <span class="donut-legend-name">${impactEscape(slice.label)}</span>
      <strong class="tabular-nums" dir="ltr">${formatImpactMoney(slice.value, 'USD', lang)}</strong>
      <small class="muted">${share.label}</small>
    </div>`;
  }).join('');
}

function renderPublicCampaignCard(item, totalUsdMinor, lang, isGeneral = false, idx = 0) {
  const title = isGeneral ? t('generalDonationBucket') : localizeField(item, 'title', item.title);
  const share = formatShareLabel(item.approved_usd_minor || 0, totalUsdMinor);
  const goalPct = !isGeneral && item.target_usd_minor > 0
    ? Math.min(100, Math.round((item.approved_usd_minor / item.target_usd_minor) * 100))
    : null;
  const timesUnit = item.approved_count === 1 ? t('donationTimes') : t('donationTimesPlural');
  const donors = Number(item.donor_count || 0);
  const donorUnit = donors === 1 ? t('donorUnitSingular') : t('donorsUnit');
  const thumb = !isGeneral
    ? (item.image_url || IMPACT_DEFAULT_IMAGES[Math.abs(Number(item.id || idx)) % IMPACT_DEFAULT_IMAGES.length])
    : null;
  const donateHref = `${_impactLoggedIn ? '/donor.html' : '/login.html'}?campaign=${encodeURIComponent(item.id)}`;

  return `<article class="campaign-impact-card public-campaign-impact-card">
    <div class="campaign-impact-head">
      <div class="campaign-impact-title-wrap">
        ${thumb ? `<img class="campaign-impact-thumb" src="${impactEscape(thumb)}" alt="" width="56" height="56" loading="lazy">` : ''}
        <div>
          <div class="campaign-impact-title-row">
            <h4>${impactEscape(title)}</h4>
            ${!isGeneral ? campaignStatusBadge(item.status) : ''}
          </div>
          <small class="muted">${new Intl.NumberFormat(lang).format(donors)} ${impactEscape(donorUnit)}</small>
        </div>
      </div>
      <div class="campaign-impact-head-actions">
        <div class="campaign-impact-count-badge">
          <strong>${new Intl.NumberFormat(lang).format(item.approved_count || 0)}</strong>
          <span>${impactEscape(timesUnit)}</span>
        </div>
        ${!isGeneral && item.status === 'active'
          ? `<a class="btn dark small no-print" href="${donateHref}">${impactEscape(t('donateCampaign'))}</a>`
          : ''}
      </div>
    </div>

    <div class="campaign-impact-metrics">
      <div>
        <small class="muted">${impactEscape(t('publicApprovedOnly'))}</small>
        <strong class="tabular-nums" dir="ltr">${formatImpactMoney(item.approved_usd_minor || 0, 'USD', lang)}</strong>
      </div>
      ${!isGeneral ? `<div>
        <small class="muted">${impactEscape(t('goal'))}</small>
        <strong class="tabular-nums" dir="ltr">${formatImpactMoney(item.target_usd_minor || 0, 'USD', lang)}</strong>
      </div>` : ''}
      <div>
        <small class="muted">${impactEscape(t('avgDonationLabel'))}</small>
        <strong class="tabular-nums" dir="ltr">${formatImpactMoney(item.avg_usd_minor || 0, 'USD', lang)}</strong>
      </div>
      <div>
        <small class="muted">${impactEscape(t('lastDonationDate'))}</small>
        <strong class="tabular-nums">${impactEscape(formatImpactDate(item.last_donation_at, lang))}</strong>
      </div>
    </div>

    <div class="public-impact-bars">
      ${goalPct !== null ? `
      <div class="campaign-impact-share">
        <div class="campaign-meta">
          <small class="muted">${impactEscape(t('goalProgressLabel'))}</small>
          <strong>${goalPct}%</strong>
        </div>
        <div class="campaign-progress" role="progressbar" aria-valuenow="${goalPct}" aria-valuemin="0" aria-valuemax="100" aria-label="${impactEscape(title)}">
          <span style="width:${goalPct}%"></span>
        </div>
      </div>` : ''}
      ${totalUsdMinor > 0 ? `
      <div class="campaign-impact-share">
        <div class="campaign-meta">
          <small class="muted">${impactEscape(t('shareOfTotalLabel'))}</small>
          <strong>${share.label}</strong>
        </div>
        <div class="campaign-progress campaign-progress-subtle" role="progressbar" aria-valuenow="${share.pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${impactEscape(t('shareOfTotalLabel'))}">
          <span class="${share.hasMin ? 'has-min' : ''}" style="width:${share.pct}%"></span>
        </div>
      </div>` : ''}
    </div>
  </article>`;
}

function renderPublicMonthly(rows, lang) {
  const panel = document.getElementById('publicMonthlyPanel');
  const host = document.getElementById('publicMonthlyChart');
  if (!panel || !host) return;

  if (!rows || !rows.length) {
    panel.hidden = true;
    return;
  }

  panel.hidden = false;
  host.replaceChildren();
  const max = Math.max(1, ...rows.map(x => Number(x.amountUsdMinor || 0)));

  rows.forEach(item => {
    const row = document.createElement('div');
    row.className = 'chart-row';

    const label = document.createElement('span');
    label.textContent = formatImpactMonth(item.month, lang);

    const track = document.createElement('div');
    track.className = 'chart-track';

    const bar = document.createElement('div');
    bar.className = 'chart-bar';
    bar.style.width = `${Math.max(3, (Number(item.amountUsdMinor || 0) / max) * 100)}%`;
    bar.title = `${formatImpactMoney(item.amountUsdMinor, 'USD', lang)} (${item.count})`;
    track.appendChild(bar);

    const value = document.createElement('strong');
    value.setAttribute('dir', 'ltr');
    value.textContent = formatImpactMoney(item.amountUsdMinor, 'USD', lang);

    row.append(label, track, value);
    host.appendChild(row);
  });
}

function renderPublicImpactFromCache() {
  const total = document.getElementById('impactTotal');
  const d = _cachedPublicImpact;
  if (!total || !d) return;

  const lang = localStorage.getItem('mbt-language') || 'ar';
  const totalUsdMinor = Number(d.totalUsdMinor || 0);
  total.textContent = formatImpactMoney(totalUsdMinor, 'USD', lang);

  const countEl = document.getElementById('impactCount');
  if (countEl) countEl.textContent = new Intl.NumberFormat(lang).format(d.approvedCount || 0);

  const donorsEl = document.getElementById('impactDonors');
  if (donorsEl) donorsEl.textContent = new Intl.NumberFormat(lang).format(d.totalDonors || 0);

  const avgEl = document.getElementById('impactAvg');
  if (avgEl) avgEl.textContent = formatImpactMoney(d.avgDonationUsdMinor || 0, 'USD', lang);

  const updatedEl = document.getElementById('impactLastUpdated');
  if (updatedEl && d.lastUpdatedAt) {
    updatedEl.hidden = false;
    updatedEl.textContent = `${t('lastUpdatedLabel')}: ${formatImpactDate(d.lastUpdatedAt, lang)}`;
  }

  const m = d.metrics || {};
  [
    ['families_supported', 'familiesStat', 'familiesValue'],
    ['volunteers', 'volunteersStat', 'volunteersValue'],
    ['projects_completed', 'projectsStat', 'projectsValue']
  ].forEach(([key, box, value]) => {
    const card = document.getElementById(box);
    if (m[key] !== null && m[key] !== undefined) {
      card.hidden = false;
      document.getElementById(value).textContent = new Intl.NumberFormat(lang).format(m[key]);
    } else if (card) {
      card.hidden = true;
    }
  });

  renderImpactDonut(d.campaigns || [], d.general, totalUsdMinor, lang);

  const breakdownHost = document.getElementById('publicCampaignBreakdown');
  if (breakdownHost) {
    const cards = (d.campaigns || []).map((c, i) => renderPublicCampaignCard(c, totalUsdMinor, lang, false, i));
    if (d.general && d.general.approved_count > 0) {
      cards.push(renderPublicCampaignCard(d.general, totalUsdMinor, lang, true, cards.length));
    }
    breakdownHost.innerHTML = cards.length
      ? cards.join('')
      : `<p class="muted">${impactEscape(t('noPublicCampaignImpact'))}</p>`;
  }

  renderPublicMonthly(d.monthly || [], lang);
}

async function refreshPublicImpactSection() {
  const total = document.getElementById('impactTotal');
  if (!total) return;

  try {
    const [sessionUser, d] = await Promise.all([
      typeof window.getSessionUser === 'function' ? window.getSessionUser() : Promise.resolve(null),
      api('/api/public/impact')
    ]);
    _impactLoggedIn = Boolean(sessionUser);
    _cachedPublicImpact = d;
    renderPublicImpactFromCache();
  } catch {
    total.textContent = '—';
  }
}

function renderPersonalCampaignCard(item, totalApprovedUsd, lang) {
  const title = item.campaign_title || t('generalDonationBucket');
  const share = formatShareLabel(item.approved_usd_minor || 0, totalApprovedUsd);
  const timesUnit = item.donation_count === 1 ? t('donationTimes') : t('donationTimesPlural');

  const currencySummaryHtml = item.currency_totals.length
    ? item.currency_totals.map(c => `<span class="currency-pill" dir="ltr">${formatImpactMoney(c.amount_minor, c.currency, lang)}</span>`).join('')
    : '<span class="muted">—</span>';

  const statusParts = [];
  if (item.approved_count > 0) statusParts.push(`${item.approved_count} ${t('approvedShort')}`);
  if (item.pending_count > 0) statusParts.push(`${item.pending_count} ${t('pendingShort')}`);
  if (item.rejected_count > 0) statusParts.push(`${item.rejected_count} ${t('rejectedShort')}`);

  const rowsHtml = item.donations.map(d => {
    const usdNote = d.amount_usd_minor != null && d.currency !== 'USD'
      ? `<small class="muted" dir="ltr">(${formatImpactMoney(d.amount_usd_minor, 'USD', lang)})</small>`
      : '';
    return `<tr>
      <td dir="ltr">${formatImpactMoney(d.amount_minor, d.currency, lang)} ${usdNote}</td>
      <td>${impactEscape(donationMethodLabel(d.payment_method))}</td>
      <td><span class="status ${impactEscape(d.status)}">${impactEscape(donationStatusLabel(d.status))}</span></td>
      <td>${impactEscape(formatImpactDate(d.created_at, lang))}</td>
      <td>${d.donor_note ? impactEscape(d.donor_note) : '<span class="muted">—</span>'}</td>
    </tr>`;
  }).join('');

  return `<article class="campaign-impact-card">
    <div class="campaign-impact-head">
      <div class="campaign-impact-title-wrap">
        <h4>${impactEscape(title)}</h4>
        ${campaignStatusBadge(item.campaign_status)}
      </div>
      <div class="campaign-impact-count-badge">
        <strong>${new Intl.NumberFormat(lang).format(item.donation_count)}</strong>
        <span>${impactEscape(timesUnit)}</span>
      </div>
    </div>

    <div class="campaign-impact-metrics">
      <div>
        <small class="muted">${impactEscape(t('amount'))}</small>
        <div class="currency-pills">${currencySummaryHtml}</div>
      </div>
      <div>
        <small class="muted">${impactEscape(t('myApprovedUsd'))}</small>
        <strong class="tabular-nums" dir="ltr">${formatImpactMoney(item.approved_usd_minor, 'USD', lang)}</strong>
      </div>
      <div>
        <small class="muted">${impactEscape(t('lastDonationDate'))}</small>
        <strong class="tabular-nums">${impactEscape(formatImpactDate(item.last_donation_at, lang))}</strong>
      </div>
      <div>
        <small class="muted">${impactEscape(t('status'))}</small>
        <span class="campaign-impact-status-text">${impactEscape(statusParts.join(' · ') || '—')}</span>
      </div>
    </div>

    ${totalApprovedUsd > 0 ? `
    <div class="campaign-impact-share">
      <div class="campaign-meta">
        <small class="muted">${impactEscape(t('shareOfMyImpact'))}</small>
        <strong>${share.label}</strong>
      </div>
      <div class="campaign-progress" role="progressbar" aria-valuenow="${share.pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${impactEscape(title)}">
        <span class="${share.hasMin ? 'has-min' : ''}" style="width:${share.pct}%"></span>
      </div>
    </div>` : ''}

    <details class="donation-history-details">
      <summary>${impactEscape(t('viewDonationDetails'))} (${new Intl.NumberFormat(lang).format(item.donations.length)})</summary>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>${impactEscape(t('amount'))}</th>
              <th>${impactEscape(t('method'))}</th>
              <th>${impactEscape(t('status'))}</th>
              <th>${impactEscape(t('date'))}</th>
              <th>${impactEscape(t('note'))}</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    </details>
  </article>`;
}

function renderPersonalImpactFromCache() {
  const section = document.getElementById('personalImpactSection');
  const guestBox = document.getElementById('personalImpactGuest');
  const data = _cachedPersonalImpact;
  if (!section || !data) return;

  const lang = localStorage.getItem('mbt-language') || 'ar';
  const s = data.summary || {};

  section.hidden = false;
  if (guestBox) guestBox.hidden = true;

  const approvedUsdEl = document.getElementById('myApprovedUsd');
  if (approvedUsdEl) approvedUsdEl.textContent = formatImpactMoney(s.approvedUsdMinor || 0, 'USD', lang);

  const totalCountEl = document.getElementById('myTotalCount');
  if (totalCountEl) totalCountEl.textContent = new Intl.NumberFormat(lang).format(s.totalCount || 0);

  const statusBreakdownEl = document.getElementById('myStatusBreakdown');
  if (statusBreakdownEl) {
    const parts = [];
    if (s.approvedCount) parts.push(`${s.approvedCount} ${t('approvedShort')}`);
    if (s.pendingCount) parts.push(`${s.pendingCount} ${t('pendingShort')}`);
    if (s.rejectedCount) parts.push(`${s.rejectedCount} ${t('rejectedShort')}`);
    statusBreakdownEl.textContent = parts.join(' · ');
  }

  const campaignsCountEl = document.getElementById('myCampaignsCount');
  if (campaignsCountEl) campaignsCountEl.textContent = new Intl.NumberFormat(lang).format(s.campaignsSupported || 0);

  const pillsHost = document.getElementById('myCurrencyPills');
  if (pillsHost) {
    const currencies = (s.totalsByCurrency || []).filter(c => c.totalMinor > 0);
    pillsHost.innerHTML = currencies.length
      ? currencies.map(c => `<span class="currency-pill" dir="ltr">${formatImpactMoney(c.totalMinor, c.currency, lang)}</span>`).join('')
      : '<span class="muted">—</span>';
  }

  const listHost = document.getElementById('personalCampaignBreakdown');
  if (listHost) {
    if (!data.byCampaign || !data.byCampaign.length) {
      listHost.innerHTML = `<div class="empty-impact-state">
        <p class="muted">${impactEscape(t('noPersonalImpactYet'))}</p>
        <a class="btn dark small" href="/campaigns.html">${impactEscape(t('exploreCampaigns'))}</a>
      </div>`;
    } else {
      listHost.innerHTML = data.byCampaign
        .map(item => renderPersonalCampaignCard(item, s.approvedUsdMinor || 0, lang))
        .join('');
    }
  }
}

async function refreshPersonalImpactSection() {
  const section = document.getElementById('personalImpactSection');
  const guestBox = document.getElementById('personalImpactGuest');
  if (!section) return;

  try {
    const sessionUser = typeof window.getSessionUser === 'function' ? await window.getSessionUser() : null;
    if (!sessionUser) {
      section.hidden = true;
      if (guestBox) guestBox.hidden = false;
      return;
    }

    const response = await fetch('/api/impact/mine', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    if (response.status === 401 || response.status === 403) {
      section.hidden = true;
      if (guestBox) guestBox.hidden = false;
      return;
    }
    if (!response.ok) return;

    _cachedPersonalImpact = await response.json();
    renderPersonalImpactFromCache();
  } catch {
    section.hidden = true;
  }
}

function initImpactActions() {
  document.getElementById('printImpactBtn')?.addEventListener('click', () => window.print());

  document.getElementById('shareImpactBtn')?.addEventListener('click', async () => {
    const shareUrl = location.href;
    if (navigator.share) {
      try {
        await navigator.share({ title: document.title, url: shareUrl });
        return;
      } catch {}
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      if (typeof window.mbtToast === 'function') window.mbtToast(t('linkCopied'), 'success');
    } catch {
      if (typeof window.mbtToast === 'function') window.mbtToast(shareUrl, 'success');
    }
  });
}

async function refreshImpactPage() {
  await Promise.all([refreshPublicImpactSection(), refreshPersonalImpactSection()]);
}

document.addEventListener('DOMContentLoaded', () => {
  initImpactActions();
  refreshImpactPage();
});
document.addEventListener('mbt:languageChanged', () => {
  renderPublicImpactFromCache();
  renderPersonalImpactFromCache();
});
