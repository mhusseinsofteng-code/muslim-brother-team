const DEFAULT_CAMPAIGN_IMAGES = [
  '/images/campaign-food.jpg',
  '/images/campaign-winter.jpg',
  '/images/campaign-education.jpg'
];

let cachedCampaigns = [];
let activeCampaignFilter = 'all';
let activeCampaignSearch = '';
let activeCampaignSort = 'newest';
let isLoggedInForCampaigns = false;

function campaignEscape(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

function resolveCampaignImage(campaign, idx = 0) {
  if (campaign.image_url) return campaign.image_url;
  const slot = Math.abs(Number(campaign.id || idx)) % DEFAULT_CAMPAIGN_IMAGES.length;
  return DEFAULT_CAMPAIGN_IMAGES[slot];
}

function campaignCard(c, idx) {
  const raised = Number(c.raised_usd_minor || 0);
  const target = Number(c.target_usd_minor || 0);
  const donors = Number(c.donor_count || 0);
  const pct = target ? Math.min(100, Math.round((raised / target) * 100)) : 0;
  const image = resolveCampaignImage(c, idx);
  const lang = localStorage.getItem('mbt-language') || 'ar';
  const raisedText = new Intl.NumberFormat(lang, { style: 'currency', currency: 'USD' }).format(raised / 100);
  const targetText = new Intl.NumberFormat(lang, { style: 'currency', currency: 'USD' }).format(target / 100);
  const donorUnit = donors === 1 ? t('donorUnitSingular') : t('donorsUnit');
  const donateBase = isLoggedInForCampaigns ? '/donor.html' : '/login.html';
  const cTitle = localizeField(c, 'title', c.title);
  const cDesc = localizeField(c, 'description', c.description);

  return `<article class="campaign-card">
    <img src="${campaignEscape(image)}" alt="${campaignEscape(cTitle)}" loading="lazy" width="640" height="400" onerror="this.src='/images/campaign-food.jpg'">
    <div class="campaign-content">
      <h3>${campaignEscape(cTitle)}</h3>
      <p>${campaignEscape(cDesc)}</p>
      <div class="campaign-meta">
        <span>${t('raised')}: <strong>${raisedText}</strong></span>
        <strong>${pct}%</strong>
      </div>
      <div class="campaign-progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${campaignEscape(cTitle)}">
        <span style="width:${pct}%"></span>
      </div>
      <div class="campaign-meta">
        <small class="muted">${t('goal')}: ${targetText}</small>
        <small class="campaign-donors-pill">${new Intl.NumberFormat(lang).format(donors)} ${campaignEscape(donorUnit)}</small>
      </div>
      <div class="campaign-card-actions">
        ${c.status === 'active'
          ? `<a class="btn dark" href="${donateBase}?campaign=${encodeURIComponent(c.id)}">${t('donateCampaign')}</a>`
          : `<span class="status approved">${t('campaignCompleted')}</span>`}
        <button type="button" class="btn ghost small" data-preview-campaign="${c.id}">${t('quickDetails')}</button>
      </div>
    </div>
  </article>`;
}

function openCampaignPreview(campaign) {
  if (!campaign) return;
  const lang = localStorage.getItem('mbt-language') || 'ar';
  const raised = Number(campaign.raised_usd_minor || 0);
  const target = Number(campaign.target_usd_minor || 0);
  const pct = target ? Math.min(100, Math.round((raised / target) * 100)) : 0;
  const fmt = (minor) => new Intl.NumberFormat(lang, { style: 'currency', currency: 'USD' }).format(minor / 100);
  const image = resolveCampaignImage(campaign, 0);

  const backdrop = document.createElement('div');
  backdrop.className = 'mbt-modal-backdrop';

  const dialog = document.createElement('div');
  dialog.className = 'mbt-modal';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');

  const cTitle = localizeField(campaign, 'title', campaign.title);
  const cDesc = localizeField(campaign, 'description', campaign.description);

  dialog.innerHTML = `
    <img class="campaign-modal-img" src="${campaignEscape(image)}" alt="${campaignEscape(cTitle)}">
    <h3>${campaignEscape(cTitle)}</h3>
    <p class="muted">${campaignEscape(cDesc)}</p>
    <div class="campaign-modal-stats">
      <div><small class="muted">${t('raised')}</small><strong dir="ltr">${fmt(raised)}</strong></div>
      <div><small class="muted">${t('goal')}</small><strong dir="ltr">${fmt(target)}</strong></div>
      <div><small class="muted">${t('progress')}</small><strong>${pct}%</strong></div>
    </div>
    ${campaign.status === 'active' ? `
      <div class="amount-chips" data-modal-amounts>
        <button type="button" class="amount-chip" data-amount="25" dir="ltr">$25</button>
        <button type="button" class="amount-chip active" data-amount="50" dir="ltr">$50</button>
        <button type="button" class="amount-chip" data-amount="100" dir="ltr">$100</button>
      </div>
    ` : ''}
    <div class="mbt-modal-actions">
      <button type="button" class="btn ghost small" data-close-modal>${t('campaignCancel')}</button>
      ${campaign.status === 'active'
        ? `<a class="btn dark small" data-modal-donate href="/login.html?campaign=${encodeURIComponent(campaign.id)}&amount=50">${t('donateCampaign')}</a>`
        : ''}
    </div>
  `;

  backdrop.appendChild(dialog);
  document.body.appendChild(backdrop);

  const close = () => {
    document.removeEventListener('keydown', onKey);
    backdrop.remove();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  dialog.querySelector('[data-close-modal]')?.addEventListener('click', close);

  const amountWrap = dialog.querySelector('[data-modal-amounts]');
  const donateLink = dialog.querySelector('[data-modal-donate]');
  if (amountWrap && donateLink) {
    amountWrap.addEventListener('click', (e) => {
      const chip = e.target.closest('.amount-chip[data-amount]');
      if (!chip) return;
      amountWrap.querySelectorAll('.amount-chip').forEach(b => b.classList.toggle('active', b === chip));
      donateLink.href = `/login.html?campaign=${encodeURIComponent(campaign.id)}&amount=${encodeURIComponent(chip.dataset.amount)}`;
    });
  }
}

function renderCampaignHosts() {
  const homeHost = document.getElementById('homeCampaigns');
  const listHost = document.getElementById('campaignList');

  if (homeHost) {
    const rows = cachedCampaigns.slice(0, 3);
    homeHost.innerHTML = rows.length
      ? rows.map((c, i) => campaignCard(c, i)).join('')
      : `<p class="muted">${t('noCampaigns')}</p>`;
  }

  if (listHost) {
    const query = activeCampaignSearch.trim().toLowerCase();
    let filtered = cachedCampaigns.filter(c => {
      const matchesStatus = activeCampaignFilter === 'all' || c.status === activeCampaignFilter;
      const matchesQuery = !query ||
        (c.title || '').toLowerCase().includes(query) ||
        (c.description || '').toLowerCase().includes(query);
      return matchesStatus && matchesQuery;
    });

    if (activeCampaignSort === 'funded') {
      filtered.sort((a, b) => Number(b.raised_usd_minor || 0) - Number(a.raised_usd_minor || 0));
    } else if (activeCampaignSort === 'progress') {
      const pctOf = x => (x.target_usd_minor ? Number(x.raised_usd_minor || 0) / Number(x.target_usd_minor) : 0);
      filtered.sort((a, b) => pctOf(b) - pctOf(a));
    }

    listHost.innerHTML = filtered.length
      ? filtered.map((c, i) => campaignCard(c, i)).join('')
      : `<p class="muted">${t(cachedCampaigns.length ? 'noMatchingCampaigns' : 'noCampaigns')}</p>`;
  }
}

async function loadCampaignCards() {
  const hosts = [document.getElementById('campaignList'), document.getElementById('homeCampaigns')].filter(Boolean);
  if (!hosts.length) return;

  try {
    const [sessionUser, data] = await Promise.all([
      typeof window.getSessionUser === 'function' ? window.getSessionUser() : Promise.resolve(null),
      api('/api/public/campaigns')
    ]);
    isLoggedInForCampaigns = Boolean(sessionUser);
    cachedCampaigns = data.campaigns || [];
    renderCampaignHosts();
  } catch {
    hosts.forEach(h => {
      h.textContent = t('genericError');
    });
  }
}

function initCampaignControls() {
  const searchInput = document.getElementById('campaignSearch');
  if (searchInput) {
    searchInput.addEventListener('input', () => {
      activeCampaignSearch = searchInput.value;
      renderCampaignHosts();
    });
  }

  const filterHost = document.getElementById('campaignFilters');
  if (filterHost) {
    filterHost.addEventListener('click', (e) => {
      const pill = e.target.closest('.filter-pill[data-filter]');
      if (!pill) return;
      activeCampaignFilter = pill.dataset.filter;
      filterHost.querySelectorAll('.filter-pill').forEach(p => p.classList.toggle('active', p === pill));
      renderCampaignHosts();
    });
  }

  const sortSelect = document.getElementById('campaignSort');
  if (sortSelect) {
    sortSelect.addEventListener('change', () => {
      activeCampaignSort = sortSelect.value;
      renderCampaignHosts();
    });
  }

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-preview-campaign]');
    if (!btn) return;
    const found = cachedCampaigns.find(c => String(c.id) === btn.dataset.previewCampaign);
    openCampaignPreview(found);
  });
}

document.addEventListener('DOMContentLoaded', () => {
  initCampaignControls();
  loadCampaignCards();
});
document.addEventListener('mbt:languageChanged', renderCampaignHosts);
