let cachedDonorDonations = [];
let cachedDonorUser = null;
let cachedDonorCampaigns = [];
let activeDonorStatusFilter = 'all';

function statusLabel(s) {
  return t(s === 'approved' ? 'approved' : s === 'rejected' ? 'rejected' : 'pending');
}

function escapeDonor(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

function renderDonorTable() {
  const body = document.getElementById('donationsBody');
  if (!body) return;
  body.innerHTML = '';

  const rows = activeDonorStatusFilter === 'all'
    ? cachedDonorDonations
    : cachedDonorDonations.filter(d => d.status === activeDonorStatusFilter);

  if (!rows.length) {
    body.innerHTML = `<tr><td colspan="6" class="muted">${escapeDonor(t('noPersonalDonations'))}</td></tr>`;
    return;
  }

  const lang = localStorage.getItem('mbt-language') || 'ar';
  rows.forEach(d => {
    const tr = document.createElement('tr');
    const methodKey = d.payment_method === 'bank_transfer' ? 'bankTransfer' : d.payment_method === 'cash' ? 'cash' : 'other';
    const campaignLabel = d.campaign_title || t('noCampaign');
    const dateStr = new Date(d.created_at + 'Z').toLocaleDateString(lang, { year: 'numeric', month: 'short', day: 'numeric' });
    tr.innerHTML = `
      <td>${d.id}</td>
      <td>${escapeDonor(campaignLabel)}</td>
      <td dir="ltr">${money(d.amount_minor, d.currency)}</td>
      <td>${escapeDonor(t(methodKey))}</td>
      <td><span class="status ${escapeDonor(d.status)}">${escapeDonor(statusLabel(d.status))}</span></td>
      <td>${escapeDonor(dateStr)}</td>
    `;
    body.appendChild(tr);
  });
}

function renderDonorGreetingAndCampaigns() {
  if (cachedDonorUser) {
    const w = document.getElementById('welcome');
    if (w) w.textContent = `${t('welcome')} ${cachedDonorUser.full_name}`;
  }
  const select = document.getElementById('campaignId');
  if (select && cachedDonorCampaigns.length) {
    const prevVal = select.value;
    const activeCamps = cachedDonorCampaigns.filter(c => c.status === 'active');
    select.innerHTML = `<option value="" data-i18n="noCampaign">${escapeDonor(t('noCampaign'))}</option>` +
      activeCamps.map(c => `<option value="${c.id}">${escapeDonor(localizeField(c, 'title', c.title))}</option>`).join('');
    if (prevVal) select.value = prevVal;
  }
}

async function loadDonor() {
  try {
    const me = await api('/api/auth/me');
    cachedDonorUser = me.user;
    renderDonorGreetingAndCampaigns();

    const data = await api('/api/donations/mine');
    cachedDonorDonations = data.donations || [];

    const totalEl = document.getElementById('donorTotalCount');
    const approvedEl = document.getElementById('donorApprovedCount');
    const pendingEl = document.getElementById('donorPendingCount');
    if (totalEl) totalEl.textContent = cachedDonorDonations.length;
    if (approvedEl) approvedEl.textContent = cachedDonorDonations.filter(d => d.status === 'approved').length;
    if (pendingEl) pendingEl.textContent = cachedDonorDonations.filter(d => d.status === 'pending').length;

    renderDonorTable();
  } catch {
    location.href = '/login.html';
  }
}

document.addEventListener('mbt:languageChanged', () => {
  renderDonorGreetingAndCampaigns();
  renderDonorTable();
});

async function loadDonorCampaigns() {
  const select = document.getElementById('campaignId');
  if (!select) return;
  try {
    const { campaigns } = await api('/api/public/campaigns');
    cachedDonorCampaigns = campaigns || [];
    renderDonorGreetingAndCampaigns();
    const selected = new URLSearchParams(location.search).get('campaign');
    if (selected) select.value = selected;
  } catch {}
}

document.addEventListener('DOMContentLoaded', () => {
  loadDonor();
  loadDonorCampaigns();

  // Pre-fill amount from ?amount= query parameter if provided
  const presetAmount = new URLSearchParams(location.search).get('amount');
  const amountInput = document.getElementById('amount');
  if (presetAmount && amountInput && Number(presetAmount) > 0) {
    amountInput.value = presetAmount;
  }

  // Quick-amount chips
  const chipsHost = document.getElementById('donorAmountChips');
  if (chipsHost && amountInput) {
    chipsHost.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-quick-amount]');
      if (!chip) return;
      amountInput.value = chip.dataset.quickAmount;
      chipsHost.querySelectorAll('.amount-chip').forEach(b => b.classList.toggle('active', b === chip));
      amountInput.focus();
    });
  }

  // Status filter pills
  const filterHost = document.getElementById('donorStatusFilters');
  if (filterHost) {
    filterHost.addEventListener('click', (e) => {
      const pill = e.target.closest('[data-status-filter]');
      if (!pill) return;
      activeDonorStatusFilter = pill.dataset.statusFilter;
      filterHost.querySelectorAll('.filter-pill').forEach(p => p.classList.toggle('active', p === pill));
      renderDonorTable();
    });
  }

  const form = document.getElementById('donationForm');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    setSubmitting(form, true);
    try {
      await api('/api/donations', {
        method: 'POST',
        body: JSON.stringify({
          amount: document.getElementById('amount').value,
          currency: document.getElementById('currency').value,
          paymentMethod: document.getElementById('paymentMethod').value,
          paymentReference: document.getElementById('paymentReference').value.trim(),
          note: document.getElementById('note').value.trim(),
          campaignId: document.getElementById('campaignId').value || null
        })
      });
      showMessage('message', t('donationSuccess'), 'success');
      form.reset();
      loadDonor();
    } catch (err) {
      showMessage('message', err.message, 'error');
    } finally {
      setSubmitting(form, false);
    }
  });

  document.getElementById('logout')?.addEventListener('click', async () => {
    await api('/api/auth/logout', { method: 'POST' });
    location.href = '/';
  });
});
