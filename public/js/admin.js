/**
 * Administrator Dashboard Controller
 * Clean, readable multi-line implementation using custom <mbt-modal> dialogs
 * and accessible toast feedback (zero browser prompt()/confirm() popups).
 */

function statusText(status) {
  return t(status === 'approved' ? 'approved' : status === 'rejected' ? 'rejected' : 'pending');
}

function paymentMethodText(method) {
  return t(method === 'bank_transfer' ? 'bankTransfer' : method === 'cash' ? 'cash' : 'other');
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));
}

function campaignStatusText(status) {
  const map = {
    draft: 'campaignDraft',
    active: 'campaignActive',
    completed: 'campaignCompleted',
    archived: 'campaignArchived'
  };
  return t(map[status] || 'campaignDraft');
}

const userUiText = {
  ar: {
    donor: 'متبرع',
    team_member: 'عضو فريق',
    supervisor: 'مشرف',
    admin: 'مدير',
    active: 'نشط',
    inactive: 'معطّل',
    activate: 'تفعيل',
    deactivate: 'تعطيل',
    usersError: 'تعذر تحميل المستخدمين.',
    roleSaved: 'تم تحديث الصلاحية.',
    statusSaved: 'تم تحديث حالة الحساب.',
    adminProtected: 'مدير (محمي)',
    confirmDeactivate: 'هل تريد تعطيل هذا الحساب؟',
    confirmActivate: 'هل تريد تفعيل هذا الحساب؟'
  },
  tr: {
    donor: 'Bağışçı',
    team_member: 'Ekip üyesi',
    supervisor: 'Denetmen / Süpervizör',
    admin: 'Yönetici',
    active: 'Aktif',
    inactive: 'Devre dışı',
    activate: 'Etkinleştir',
    deactivate: 'Devre dışı bırak',
    usersError: 'Kullanıcılar yüklenemedi.',
    roleSaved: 'Rol güncellendi.',
    statusSaved: 'Hesap durumu güncellendi.',
    adminProtected: 'Yönetici (korumalı)',
    confirmDeactivate: 'Bu hesabı devre dışı bırakmak istiyor musunuz?',
    confirmActivate: 'Bu hesabı etkinleştirmek istiyor musunuz?'
  },
  en: {
    donor: 'Donor',
    team_member: 'Team member',
    supervisor: 'Supervisor',
    admin: 'Administrator',
    active: 'Active',
    inactive: 'Disabled',
    activate: 'Activate',
    deactivate: 'Deactivate',
    usersError: 'Could not load users.',
    roleSaved: 'Role updated.',
    statusSaved: 'Account status updated.',
    adminProtected: 'Administrator (protected)',
    confirmDeactivate: 'Deactivate this account?',
    confirmActivate: 'Activate this account?'
  }
};

function userText(key) {
  const lang = localStorage.getItem('mbt-language') || 'ar';
  return userUiText[lang]?.[key] || userUiText.ar[key] || key;
}

let cachedAdminDonations = [];
let adminDonationStatusFilter = 'all';
let adminDonationQuery = '';

function renderAdminDonationsTable() {
  const body = document.getElementById('donationsBody');
  if (!body) return;
  body.innerHTML = '';

  const q = adminDonationQuery.trim().toLowerCase();
  const rows = cachedAdminDonations.filter(d => {
    const matchesStatus = adminDonationStatusFilter === 'all' || d.status === adminDonationStatusFilter;
    const matchesQuery = !q ||
      (d.full_name || '').toLowerCase().includes(q) ||
      (d.email || '').toLowerCase().includes(q) ||
      (d.campaign_title || '').toLowerCase().includes(q) ||
      (d.payment_reference || '').toLowerCase().includes(q);
    return matchesStatus && matchesQuery;
  });

  if (!rows.length) {
    body.innerHTML = `<tr><td colspan="11" class="muted">${escapeHtml(t('noDonations'))}</td></tr>`;
    return;
  }

  const lang = localStorage.getItem('mbt-language') || 'ar';
  rows.forEach(d => {
    const tr = document.createElement('tr');
    const usd = d.amount_usd_minor == null ? '—' : money(d.amount_usd_minor, 'USD');

    const actionBtns = [];
    if (d.status === 'pending') {
      actionBtns.push(`<button class="btn small dark" type="button" data-id="${d.id}" data-status="approved" data-currency="${d.currency}">${escapeHtml(t('accept'))}</button>`);
      actionBtns.push(`<button class="btn small danger" type="button" data-id="${d.id}" data-status="rejected">${escapeHtml(t('reject'))}</button>`);
    } else if (d.status === 'approved' && d.amount_usd_minor == null) {
      actionBtns.push(`<button class="btn small ghost" type="button" data-id="${d.id}" data-legacy-rate="1" data-currency="${d.currency}">${escapeHtml(t('setHistoricalRate'))}</button>`);
    }
    actionBtns.push(`<button class="btn small ghost" type="button" data-edit-donation="${d.id}" data-amount="${(d.amount_minor / 100).toFixed(2)}" data-currency="${d.currency}">${escapeHtml(t('reportEditBtn'))}</button>`);
    actionBtns.push(`<button class="btn small danger" type="button" data-delete-donation="${d.id}">${escapeHtml(t('reportDeleteBtn'))}</button>`);
    const actions = actionBtns.join(' ');

    tr.innerHTML = `
      <td>${d.id}</td>
      <td>${escapeHtml(d.full_name)}</td>
      <td>${escapeHtml(d.campaign_title || '—')}</td>
      <td>${escapeHtml(d.email)}</td>
      <td dir="ltr">${money(d.amount_minor, d.currency)}</td>
      <td dir="ltr">${usd}</td>
      <td>${escapeHtml(paymentMethodText(d.payment_method))}</td>
      <td>${escapeHtml(d.payment_reference || '—')}</td>
      <td>${escapeHtml(new Date(d.created_at + 'Z').toLocaleString(lang))}</td>
      <td><span class="status ${escapeHtml(d.status)}">${escapeHtml(statusText(d.status))}</span></td>
      <td>${actions}</td>
    `;
    body.appendChild(tr);
  });
}

async function loadAdmin() {
  try {
    const summary = await api('/api/admin/summary');
    document.getElementById('total').textContent = summary.totalDonations;
    document.getElementById('pending').textContent = summary.pendingDonations;
    document.getElementById('users').textContent = summary.users;

    const campaignCount = document.getElementById('campaignCount');
    if (campaignCount) campaignCount.textContent = summary.campaigns ?? 0;

    document.getElementById('approvedUsd').textContent = money(summary.approvedUsdMinor || 0, 'USD');
    renderMonthly(summary.monthly || []);

    const financeNotice = document.getElementById('financeNotice');
    if (summary.unconvertedApproved) {
      financeNotice.hidden = false;
      financeNotice.textContent = t('legacyFinanceNotice').replace('{count}', summary.unconvertedApproved);
    } else {
      financeNotice.hidden = true;
    }

    const data = await api('/api/admin/donations');
    cachedAdminDonations = data.donations || [];
    renderAdminDonationsTable();
  } catch (err) {
    if (err.message.includes('صلاحية') || err.message.toLowerCase().includes('permission')) {
      showMessage('message', err.message, 'error');
    } else {
      location.href = '/login.html';
    }
  }
}

async function loadUsers() {
  const body = document.getElementById('usersBody');
  if (!body) return;

  try {
    const [{ users }, membersRes] = await Promise.all([
      api('/api/admin/users'),
      api('/api/team/members').catch(() => ({ members: [] }))
    ]);
    const roster = membersRes.members || [];
    body.replaceChildren();

    if (!users.length) {
      const tr = document.createElement('tr');
      tr.innerHTML = '<td colspan="7" class="muted">—</td>';
      body.appendChild(tr);
      return;
    }

    const lang = localStorage.getItem('mbt-language') || 'ar';
    users.forEach(user => {
      const roles = (user.roles || '').split(',').filter(Boolean);
      const isAdmin = roles.includes('admin');
      const tr = document.createElement('tr');

      const values = [
        user.id,
        user.full_name,
        user.email,
        roles.map(r => userText(r)).join(', ') || '—',
        user.is_active ? userText('active') : userText('inactive'),
        new Date(user.created_at + 'Z').toLocaleDateString(lang)
      ];

      values.forEach(value => {
        const td = document.createElement('td');
        td.textContent = String(value ?? '');
        tr.appendChild(td);
      });

      const actionCell = document.createElement('td');
      if (!isAdmin) {
        const roleSelect = document.createElement('select');
        roleSelect.className = 'user-role-select';
        roleSelect.setAttribute('aria-label', `${user.full_name} role`);

        [['donor', userText('donor')], ['team_member', userText('team_member')], ['supervisor', userText('supervisor')]].forEach(([value, label]) => {
          const option = document.createElement('option');
          option.value = value;
          option.textContent = label;
          option.selected = roles.includes(value);
          roleSelect.appendChild(option);
        });

        roleSelect.addEventListener('change', async () => {
          try {
            await api(`/api/admin/users/${user.id}/role`, {
              method: 'PATCH',
              body: JSON.stringify({ role: roleSelect.value })
            });
            showMessage('message', userText('roleSaved'), 'success');
          } catch (error) {
            showMessage('message', error.message, 'error');
            loadUsers();
          }
        });
        actionCell.appendChild(roleSelect);

        // Secure Member-Account Linking dropdown (links email to official 27-member roster without public exposure)
        if (roster.length) {
          const memberSelect = document.createElement('select');
          memberSelect.className = 'user-role-select';
          memberSelect.setAttribute('aria-label', t('linkMemberPlaceholder'));
          const emptyOpt = document.createElement('option');
          emptyOpt.value = '';
          emptyOpt.textContent = t('linkMemberPlaceholder');
          memberSelect.appendChild(emptyOpt);

          roster.forEach(m => {
            const opt = document.createElement('option');
            opt.value = m.id;
            opt.textContent = `${m.full_name} (${m.branch === 'syria' ? t('branchSyria') : t('branchTurkey')})`;
            opt.selected = Number(user.linked_member_id) === Number(m.id);
            memberSelect.appendChild(opt);
          });

          memberSelect.addEventListener('change', async () => {
            try {
              await api(`/api/admin/users/${user.id}/link-member`, {
                method: 'PATCH',
                body: JSON.stringify({ memberId: memberSelect.value || null })
              });
              showMessage('message', t('linkMemberSuccess'), 'success');
              loadUsers();
            } catch (error) {
              showMessage('message', error.message, 'error');
            }
          });
          actionCell.appendChild(memberSelect);
        }

        const statusButton = document.createElement('button');
        statusButton.type = 'button';
        statusButton.className = `btn small ${user.is_active ? 'danger' : 'dark'}`;
        statusButton.textContent = user.is_active ? userText('deactivate') : userText('activate');

        statusButton.addEventListener('click', async () => {
          const next = !Boolean(user.is_active);
          const confirmed = await mbtModal.confirm({
            title: t('confirmActionTitle'),
            message: next ? userText('confirmActivate') : userText('confirmDeactivate'),
            danger: !next
          });
          if (!confirmed) return;

          try {
            await api(`/api/admin/users/${user.id}/status`, {
              method: 'PATCH',
              body: JSON.stringify({ isActive: next })
            });
            showMessage('message', userText('statusSaved'), 'success');
            loadUsers();
          } catch (error) {
            showMessage('message', error.message, 'error');
          }
        });
        actionCell.appendChild(statusButton);
      } else {
        actionCell.textContent = userText('adminProtected');
      }

      tr.appendChild(actionCell);
      body.appendChild(tr);
    });
  } catch (error) {
    showMessage('message', error.message || userText('usersError'), 'error');
  }
}

function renderMonthly(rows) {
  const host = document.getElementById('monthlyChart');
  if (!host) return;
  host.replaceChildren();

  if (!rows.length) {
    host.innerHTML = `<p class="muted">${escapeHtml(t('noMonthlyFinance'))}</p>`;
    return;
  }

  const max = Math.max(1, ...rows.map(x => x.amountUsdMinor || 0));
  rows.forEach(item => {
    const row = document.createElement('div');
    row.className = 'chart-row';

    const label = document.createElement('span');
    label.textContent = item.month;

    const track = document.createElement('div');
    track.className = 'chart-track';

    const bar = document.createElement('div');
    bar.className = 'chart-bar';
    bar.style.width = `${Math.max(2, (item.amountUsdMinor / max) * 100)}%`;
    bar.title = money(item.amountUsdMinor, 'USD');
    track.appendChild(bar);

    const value = document.createElement('strong');
    value.setAttribute('dir', 'ltr');
    value.textContent = money(item.amountUsdMinor, 'USD');

    row.append(label, track, value);
    host.appendChild(row);
  });
}

async function loadCampaignsAdmin() {
  const host = document.getElementById('campaignAdminList');
  if (!host) return;

  try {
    const { campaigns } = await api('/api/admin/campaigns');
    host.replaceChildren();

    if (!campaigns.length) {
      host.innerHTML = `<p class="muted">${escapeHtml(t('noCampaigns'))}</p>`;
      return;
    }

    campaigns.forEach(c => {
      const row = document.createElement('div');
      row.className = 'campaign-admin-row';

      const title = document.createElement('strong');
      title.textContent = `${localizeField(c, 'title', c.title)} — ${money(c.raised_usd_minor || 0, 'USD')} / ${money(c.target_usd_minor, 'USD')}`;

      const state = document.createElement('span');
      state.className = `status ${c.status === 'active' || c.status === 'completed' ? 'approved' : ''}`;
      state.textContent = campaignStatusText(c.status);

      const actions = document.createElement('div');

      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'btn small dark';
      edit.textContent = t('campaignEdit');
      edit.addEventListener('click', () => editCampaign(c));

      const archive = document.createElement('button');
      archive.type = 'button';
      archive.className = 'btn small ghost';
      archive.textContent = t('campaignArchive');
      archive.addEventListener('click', async () => {
        try {
          await api(`/api/admin/campaigns/${c.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'archived' })
          });
          showMessage('message', t('campaignSaved'), 'success');
          loadCampaignsAdmin();
        } catch (err) {
          showMessage('message', err.message, 'error');
        }
      });

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn small danger';
      del.textContent = t('campaignDelete');
      del.addEventListener('click', async () => {
        const confirmed = await mbtModal.confirm({
          title: t('confirmActionTitle'),
          message: t('campaignDeleteConfirm'),
          danger: true
        });
        if (!confirmed) return;

        try {
          await api(`/api/admin/campaigns/${c.id}`, { method: 'DELETE' });
          showMessage('message', t('campaignSaved'), 'success');
          loadCampaignsAdmin();
          loadAdmin();
        } catch (err) {
          showMessage('message', err.message, 'error');
        }
      });

      actions.append(edit, archive, del);
      row.append(title, state, actions);
      host.appendChild(row);
    });
  } catch (err) {
    showMessage('message', err.message, 'error');
  }
}

function editCampaign(c) {
  if (!c) return;
  document.getElementById('campaignEditId').value = c.id;
  document.getElementById('campaignTitle').value = c.title;
  document.getElementById('campaignDescription').value = c.description;
  document.getElementById('campaignTarget').value = (c.target_usd_minor / 100).toFixed(2);
  document.getElementById('campaignImage').value = c.image_url || '';
  document.getElementById('campaignStatus').value = c.status;
  document.getElementById('campaignStart').value = (c.starts_at || '').slice(0, 10);
  document.getElementById('campaignEnd').value = (c.ends_at || '').slice(0, 10);
  const famCheck = document.getElementById('campaignIsFamily');
  if (famCheck) famCheck.checked = Boolean(c.is_family_campaign);
  document.getElementById('campaignSubmit').textContent = t('campaignSave');
  document.getElementById('campaignCancel').hidden = false;
  document.getElementById('campaignForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function resetCampaignForm() {
  document.getElementById('campaignForm').reset();
  document.getElementById('campaignEditId').value = '';
  document.getElementById('campaignSubmit').textContent = t('campaignCreate');
  const cancelBtn = document.getElementById('campaignCancel');
  cancelBtn.hidden = true;
  cancelBtn.textContent = t('campaignCancel');
}

async function loadImpactMetricsAdmin() {
  const form = document.getElementById('impactMetricsForm');
  if (!form) return;

  try {
    const { metrics } = await api('/api/admin/impact-metrics');
    document.getElementById('familiesSupported').value = metrics.families_supported ?? '';
    document.getElementById('volunteersCount').value = metrics.volunteers ?? '';
    document.getElementById('projectsCompleted').value = metrics.projects_completed ?? '';
  } catch (err) {
    showMessage('message', err.message, 'error');
  }
}

async function loadContactMessages() {
  const body = document.getElementById('messagesBody');
  if (!body) return;

  try {
    const { messages } = await api('/api/admin/messages');
    body.replaceChildren();

    if (!messages.length) {
      body.innerHTML = `<tr><td colspan="6" class="muted">${escapeHtml(t('contactMessagesEmpty'))}</td></tr>`;
      return;
    }

    const lang = localStorage.getItem('mbt-language') || 'ar';
    messages.forEach(m => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${escapeHtml(m.sender_name)}</td>
        <td>${escapeHtml(m.sender_email)}</td>
        <td>${escapeHtml(m.message_body)}</td>
        <td>${escapeHtml(new Date(m.created_at + 'Z').toLocaleString(lang))}</td>
        <td><span class="status ${m.is_read ? 'approved' : ''}">${escapeHtml(t(m.is_read ? 'readStatus' : 'unreadStatus'))}</span></td>
        <td>${m.is_read ? '—' : `<button type="button" class="btn small ghost" data-mark-read="${m.id}">${escapeHtml(t('markRead'))}</button>`}</td>
      `;
      body.appendChild(tr);
    });
  } catch (err) {
    body.innerHTML = `<tr><td colspan="6" class="muted">${escapeHtml(err.message)}</td></tr>`;
  }
}

document.addEventListener('mbt:languageChanged', () => {
  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    loadAdmin();
    loadUsers();
    loadCampaignsAdmin();
    loadContactMessages();
    loadFamiliesAdmin();
    loadRoundSelectors();
    loadJoinRequestsAdmin();
  }
});

document.addEventListener('DOMContentLoaded', () => {
  loadAdmin();
  loadUsers();
  loadCampaignsAdmin();
  loadImpactMetricsAdmin();
  loadContactMessages();

  const donationSearch = document.getElementById('adminDonationSearch');
  if (donationSearch) {
    donationSearch.addEventListener('input', () => {
      adminDonationQuery = donationSearch.value;
      renderAdminDonationsTable();
    });
  }

  const donationFilters = document.getElementById('adminDonationFilters');
  if (donationFilters) {
    donationFilters.addEventListener('click', (e) => {
      const pill = e.target.closest('[data-admin-filter]');
      if (!pill) return;
      adminDonationStatusFilter = pill.dataset.adminFilter;
      donationFilters.querySelectorAll('.filter-pill').forEach(p => p.classList.toggle('active', p === pill));
      renderAdminDonationsTable();
    });
  }

  // 1-click UTF-8 BOM Excel-compatible CSV export for donations
  document.getElementById('exportDonationsCsvBtn')?.addEventListener('click', () => {
    if (!cachedAdminDonations.length) {
      showMessage('message', t('noDonations'), 'error');
      return;
    }
    const headers = ['ID', 'Donor', 'Email', 'Campaign', 'Amount', 'Currency', 'USD', 'Method', 'Reference', 'Status', 'Date'];
    const csvCell = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [headers.join(',')];
    cachedAdminDonations.forEach(d => {
      lines.push([
        d.id,
        d.full_name,
        d.email,
        d.campaign_title || '',
        (Number(d.amount_minor || 0) / 100).toFixed(2),
        d.currency,
        d.amount_usd_minor != null ? (Number(d.amount_usd_minor) / 100).toFixed(2) : '',
        d.payment_method,
        d.payment_reference || '',
        d.status,
        d.created_at
      ].map(csvCell).join(','));
    });
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `donations-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showMessage('message', t('exportCsvSuccess'), 'success');
  });

  const donationsBody = document.getElementById('donationsBody');
  if (donationsBody) {
    donationsBody.addEventListener('click', async (e) => {
      const editDon = e.target.closest('button[data-edit-donation]');
      if (editDon) {
        const raw = await mbtModal.prompt({
          title: t('editDonationTitle'),
          message: t('editDonationMsg'),
          value: `${editDon.dataset.amount} ${editDon.dataset.currency}`,
          inputMode: 'text'
        });
        if (!raw) return;
        const parts = raw.trim().split(/\s+/);
        const amount = Number(parts[0].replace(',', '.'));
        const currency = ['TRY', 'SYP', 'USD', 'EUR'].includes((parts[1] || '').toUpperCase())
          ? parts[1].toUpperCase()
          : editDon.dataset.currency;
        if (!Number.isFinite(amount) || amount <= 0) {
          showMessage('message', t('reportInvalidAmount'), 'error');
          return;
        }
        try {
          await api(`/api/admin/donations/${editDon.dataset.editDonation}`, {
            method: 'PATCH',
            body: JSON.stringify({ amount, currency })
          });
          showMessage('message', t('editDonationSuccess'), 'success');
          loadAdmin();
          loadCampaignsAdmin();
        } catch (err) {
          showMessage('message', err.message, 'error');
        }
        return;
      }

      const delDon = e.target.closest('button[data-delete-donation]');
      if (delDon) {
        const ok = await mbtModal.confirm({
          title: t('deleteDonationTitle'),
          message: t('deleteDonationMsg'),
          danger: true
        });
        if (!ok) return;
        try {
          await api(`/api/admin/donations/${delDon.dataset.deleteDonation}`, { method: 'DELETE' });
          showMessage('message', t('deleteDonationSuccess'), 'success');
          loadAdmin();
          loadCampaignsAdmin();
        } catch (err) {
          showMessage('message', err.message, 'error');
        }
        return;
      }

      const btn = e.target.closest('button[data-id]');
      if (!btn) return;

      try {
        if (btn.dataset.legacyRate) {
          await api(`/api/admin/donations/${btn.dataset.id}/exchange-rate`, {
            method: 'PATCH',
            body: JSON.stringify({})
          });
          showMessage('message', t('statusUpdated'), 'success');
          loadAdmin();
          loadCampaignsAdmin();
          return;
        }

        await api(`/api/admin/donations/${btn.dataset.id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: btn.dataset.status })
        });
        showMessage('message', t('statusUpdated'), 'success');
        loadAdmin();
        loadCampaignsAdmin();
      } catch (err) {
        showMessage('message', err.message, 'error');
      }
    });
  }

  const messagesBody = document.getElementById('messagesBody');
  if (messagesBody) {
    messagesBody.addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-mark-read]');
      if (!btn) return;
      try {
        await api(`/api/admin/messages/${btn.dataset.markRead}/read`, { method: 'PATCH' });
        loadContactMessages();
      } catch (err) {
        showMessage('message', err.message, 'error');
      }
    });
  }

  const campaignForm = document.getElementById('campaignForm');
  if (campaignForm) {
    // Auto-insert slashes while typing dates (DD/MM/YYYY)
    ['campaignStart', 'campaignEnd'].forEach(id => {
      const input = document.getElementById(id);
      if (!input) return;
      input.addEventListener('input', (e) => {
        const digits = input.value.replace(/\D/g, '').slice(0, 8);
        let formatted = digits;
        if (digits.length > 4) {
          formatted = `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
        } else if (digits.length > 2) {
          formatted = `${digits.slice(0, 2)}/${digits.slice(2)}`;
        } else if (digits.length === 2 && e.inputType !== 'deleteContentBackward') {
          formatted = `${digits}/`;
        }
        if (digits.length === 4 && e.inputType !== 'deleteContentBackward') {
          formatted = `${digits.slice(0, 2)}/${digits.slice(2, 4)}/`;
        }
        input.value = formatted;
      });
    });

    document.getElementById('campaignCancel').addEventListener('click', resetCampaignForm);
    campaignForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      setSubmitting(campaignForm, true);

      const id = document.getElementById('campaignEditId').value;
      const payload = {
        title: document.getElementById('campaignTitle').value.trim(),
        description: document.getElementById('campaignDescription').value.trim(),
        targetUsd: document.getElementById('campaignTarget').value,
        imageUrl: document.getElementById('campaignImage').value.trim() || null,
        status: document.getElementById('campaignStatus').value,
        startsAt: document.getElementById('campaignStart').value.trim() || null,
        endsAt: document.getElementById('campaignEnd').value.trim() || null,
        isFamilyCampaign: Boolean(document.getElementById('campaignIsFamily')?.checked)
      };

      try {
        await api(id ? `/api/admin/campaigns/${id}` : '/api/admin/campaigns', {
          method: id ? 'PATCH' : 'POST',
          body: JSON.stringify(payload)
        });
        showMessage('message', t('campaignSaved'), 'success');
        resetCampaignForm();
        loadCampaignsAdmin();
        loadAdmin();
      } catch (error) {
        showMessage('message', error.message, 'error');
      } finally {
        setSubmitting(campaignForm, false);
      }
    });
  }

  const metricsForm = document.getElementById('impactMetricsForm');
  if (metricsForm) {
    metricsForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      setSubmitting(metricsForm, true);
      try {
        await api('/api/admin/impact-metrics', {
          method: 'PATCH',
          body: JSON.stringify({
            familiesSupported: document.getElementById('familiesSupported').value,
            volunteers: document.getElementById('volunteersCount').value,
            projectsCompleted: document.getElementById('projectsCompleted').value
          })
        });
        showMessage('message', t('metricsSaved'), 'success');
      } catch (error) {
        showMessage('message', error.message, 'error');
      } finally {
        setSubmitting(metricsForm, false);
      }
    });
  }

  const logoutBtn = document.getElementById('logout');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', async () => {
      await api('/api/auth/logout', { method: 'POST' });
      location.href = '/';
    });
  }
});


// ============================================================================
// Team Operations: FX Rates, Families (auto-numbered), Cycles, Voting Rounds
// ============================================================================
async function loadFxRatesAdmin() {
  const form = document.getElementById('fxRatesForm');
  if (!form) return;
  try {
    const { rates } = await api('/api/team/rates');
    document.getElementById('rateSypPerTry').value = rates.syp_per_try;
    document.getElementById('rateTryPerUsd').value = rates.try_per_usd;
    document.getElementById('rateUsdPerEur').value = rates.usd_per_eur;
  } catch {}
}

let cachedAdminFamilies = [];

async function loadRoundSelectors() {
  try {
    const [cyclesRes, campRes] = await Promise.all([
      api('/api/team/cycles'),
      api('/api/admin/campaigns')
    ]);
    const cycleSel = document.getElementById('roundCycleId');
    if (cycleSel) {
      cycleSel.innerHTML = `<option value="">${escapeHtml(t('roundNoLink'))}</option>` +
        (cyclesRes.cycles || []).map(c => `<option value="${c.id}">${escapeHtml(localizeField(c, 'title', c.title))} (${escapeHtml(c.month_key)})</option>`).join('');
    }
    const campSel = document.getElementById('roundCampaignId');
    if (campSel) {
      const famCamps = (campRes.campaigns || []).filter(c => c.is_family_campaign || c.status === 'active');
      campSel.innerHTML = `<option value="">${escapeHtml(t('roundAllActiveFamilies'))}</option>` +
        famCamps.map(c => `<option value="${c.id}">${escapeHtml(localizeField(c, 'title', c.title))}</option>`).join('');
    }
  } catch {}
}

function editFamily(f) {
  if (!f) return;
  document.getElementById('familyEditId').value = f.id;
  document.getElementById('famName').value = f.full_name || '';
  document.getElementById('famRegion').value = f.region || '';
  document.getElementById('famMembers').value = f.members_count ?? '';
  document.getElementById('famStatus').value = f.status || 'active';
  document.getElementById('famFinancial').value = f.financial_status || '';
  document.getElementById('famFamily').value = f.family_status || '';
  document.getElementById('famHealth').value = f.health_status || '';
  document.getElementById('familySubmit').textContent = tFmt('famSaveEditFmt', { num: String(f.family_number).padStart(2, '0') });
  document.getElementById('familyCancel').hidden = false;
  document.getElementById('familyForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function resetFamilyForm() {
  document.getElementById('familyForm')?.reset();
  const editId = document.getElementById('familyEditId');
  if (editId) editId.value = '';
  const submitBtn = document.getElementById('familySubmit');
  if (submitBtn) submitBtn.textContent = t('famAddBtn');
  const cancelBtn = document.getElementById('familyCancel');
  if (cancelBtn) cancelBtn.hidden = true;
}

async function loadFamiliesAdmin() {
  const body = document.getElementById('familiesAdminBody');
  if (!body) return;
  try {
    const { families } = await api('/api/team/families');
    cachedAdminFamilies = families || [];
    if (!cachedAdminFamilies.length) {
      body.innerHTML = `<tr><td colspan="8" class="muted">${escapeHtml(t('famNoRecords'))}</td></tr>`;
      return;
    }
    const lang = localStorage.getItem('mbt-language') || 'ar';
    body.innerHTML = cachedAdminFamilies.map(f => {
      const num = String(f.family_number).padStart(2, '0');
      const famName = localizeField(f, 'full_name', f.full_name);
      const famRegion = localizeField(f, 'region', f.region || '');
      const famFin = localizeField(f, 'financial_status', f.financial_status || '');
      const famFam = localizeField(f, 'family_status', f.family_status || '');
      const famHealth = localizeField(f, 'health_status', f.health_status || '');
      const finFam = [famFin, famFam].filter(Boolean).join(' • ') || '—';
      const last = f.last_assisted_at ? new Date(f.last_assisted_at + 'Z').toLocaleDateString(lang) : '—';
      return `<tr>
        <td><strong>${num}</strong></td>
        <td><strong>${escapeHtml(famName)}</strong></td>
        <td>${escapeHtml(famRegion || '—')}</td>
        <td>${f.members_count ?? '—'}</td>
        <td>${escapeHtml(finFam)}</td>
        <td>${escapeHtml(famHealth || '—')}</td>
        <td>${escapeHtml(last)}</td>
        <td style="white-space:nowrap">
          <button type="button" class="btn small dark" data-edit-family="${f.id}">${escapeHtml(t('reportEditBtn'))}</button>
          <button type="button" class="btn small danger" data-delete-family="${f.id}">${escapeHtml(t('reportDeleteBtn'))}</button>
        </td>
      </tr>`;
    }).join('');
  } catch (err) {
    body.innerHTML = `<tr><td colspan="8" class="muted">${escapeHtml(err.message)}</td></tr>`;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  // Clean 4-tab Admin workspace switcher
  const tabsHost = document.getElementById('adminTabs');
  if (tabsHost) {
    const activateTab = (tabName) => {
      tabsHost.querySelectorAll('.admin-tab').forEach(btn => {
        const isActive = btn.dataset.tab === tabName;
        btn.classList.toggle('active', isActive);
        btn.setAttribute('aria-selected', String(isActive));
      });
      document.querySelectorAll('[data-tab-panel]').forEach(panel => {
        panel.hidden = panel.dataset.tabPanel !== tabName;
      });
    };
    tabsHost.addEventListener('click', (e) => {
      const btn = e.target.closest('.admin-tab[data-tab]');
      if (btn) activateTab(btn.dataset.tab);
    });
  }

  loadFxRatesAdmin();
  loadFamiliesAdmin();
  loadRoundSelectors();
  loadJoinRequestsAdmin();

  document.getElementById('familyCancel')?.addEventListener('click', resetFamilyForm);

  document.getElementById('syncLiveRatesBtn')?.addEventListener('click', async () => {
    try {
      const res = await api('/api/team/rates/sync', { method: 'POST' });
      document.getElementById('rateSypPerTry').value = res.rates.syp_per_try;
      document.getElementById('rateTryPerUsd').value = res.rates.try_per_usd;
      document.getElementById('rateUsdPerEur').value = res.rates.usd_per_eur;
      showMessage('message', tFmt('fxSyncedMsgFmt', { rate: res.rates.try_per_usd }), 'success');
    } catch (err) {
      showMessage('message', err.message, 'error');
    }
  });

  document.getElementById('fxRatesForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/team/rates', {
        method: 'PATCH',
        body: JSON.stringify({
          sypPerTry: document.getElementById('rateSypPerTry').value,
          tryPerUsd: document.getElementById('rateTryPerUsd').value,
          usdPerEur: document.getElementById('rateUsdPerEur').value
        })
      });
      showMessage('message', t('fxSavedMsg'), 'success');
    } catch (err) {
      showMessage('message', err.message, 'error');
    }
  });

  document.getElementById('cycleForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/team/cycles', {
        method: 'POST',
        body: JSON.stringify({
          monthKey: document.getElementById('cycleMonthKey').value.trim(),
          title: document.getElementById('cycleTitle').value.trim(),
          collectionDate: document.getElementById('cycleCollectionDate').value.trim(),
          reportCurrency: document.getElementById('cycleCurrency').value
        })
      });
      e.target.reset();
      showMessage('message', t('cycleCreatedMsg'), 'success');
      loadRoundSelectors();
    } catch (err) {
      showMessage('message', err.message, 'error');
    }
  });

  const updateRoundPreview = () => {
    const budget = Number(document.getElementById('roundBudget')?.value || 0);
    const perFam = Number(document.getElementById('roundPerFamily')?.value || 0);
    const preview = document.getElementById('roundSeatsPreview');
    if (!preview) return;
    if (budget > 0 && perFam > 0) {
      const seats = Math.max(1, Math.floor(budget / perFam));
      preview.textContent = tFmt('roundSeatsPreviewFmt', { seats });
    } else {
      preview.textContent = '';
    }
  };
  document.getElementById('roundBudget')?.addEventListener('input', updateRoundPreview);
  document.getElementById('roundPerFamily')?.addEventListener('input', updateRoundPreview);

  document.getElementById('votingRoundForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await api('/api/team/voting/rounds', {
        method: 'POST',
        body: JSON.stringify({
          title: document.getElementById('roundTitle').value.trim(),
          totalBudget: document.getElementById('roundBudget').value || null,
          perFamily: document.getElementById('roundPerFamily').value,
          currency: document.getElementById('roundCurrency').value,
          cycleId: document.getElementById('roundCycleId')?.value || null,
          campaignId: document.getElementById('roundCampaignId')?.value || null,
          autoFromCycle: Boolean(document.getElementById('roundAutoFromCycle')?.checked)
        })
      });
      e.target.reset();
      updateRoundPreview();
      showMessage('message', tFmt('roundOpenedMsgFmt', { max: res.maxSelections }), 'success');
    } catch (err) {
      showMessage('message', err.message, 'error');
    }
  });

  document.getElementById('teamMemberForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/team/members', {
        method: 'POST',
        body: JSON.stringify({
          fullName: document.getElementById('newMemberName').value.trim(),
          branch: document.getElementById('newMemberBranch').value
        })
      });
      e.target.reset();
      showMessage('message', t('memberAddedMsg'), 'success');
    } catch (err) {
      showMessage('message', err.message, 'error');
    }
  });

  document.getElementById('familyForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const editId = document.getElementById('familyEditId')?.value;
    const payload = {
      fullName: document.getElementById('famName').value.trim(),
      region: document.getElementById('famRegion').value.trim(),
      membersCount: document.getElementById('famMembers').value,
      status: document.getElementById('famStatus')?.value || 'active',
      financialStatus: document.getElementById('famFinancial').value.trim(),
      familyStatus: document.getElementById('famFamily').value.trim(),
      healthStatus: document.getElementById('famHealth').value.trim()
    };
    try {
      if (editId) {
        await api(`/api/team/families/${editId}`, { method: 'PATCH', body: JSON.stringify(payload) });
        showMessage('message', t('famUpdatedMsg'), 'success');
      } else {
        const res = await api('/api/team/families', { method: 'POST', body: JSON.stringify(payload) });
        showMessage('message', tFmt('famAddedMsgFmt', { num: String(res.family_number).padStart(2, '0') }), 'success');
      }
      resetFamilyForm();
      loadFamiliesAdmin();
    } catch (err) {
      showMessage('message', err.message, 'error');
    }
  });

  document.getElementById('familiesAdminBody')?.addEventListener('click', async (e) => {
    const editBtn = e.target.closest('[data-edit-family]');
    if (editBtn) {
      const fam = cachedAdminFamilies.find(x => String(x.id) === editBtn.dataset.editFamily);
      editFamily(fam);
      return;
    }
    const delBtn = e.target.closest('[data-delete-family]');
    if (!delBtn) return;
    const ok = await mbtModal.confirm({
      title: t('famDeleteTitle'),
      message: t('famDeleteMsg'),
      danger: true
    });
    if (!ok) return;
    try {
      await api(`/api/team/families/${delBtn.dataset.deleteFamily}`, { method: 'DELETE' });
      showMessage('message', t('famDeletedMsg'), 'success');
      loadFamiliesAdmin();
    } catch (err) {
      showMessage('message', err.message, 'error');
    }
  });

  document.getElementById('joinRequestsBody')?.addEventListener('click', async (e) => {
    const approveBtn = e.target.closest('[data-approve-join]');
    if (approveBtn) {
      const reqId = approveBtn.dataset.approveJoin;
      const select = document.querySelector(`[data-join-link-select="${reqId}"]`);
      const existingMemberId = select && select.value ? Number(select.value) : null;
      try {
        await api(`/api/admin/join-requests/${reqId}/approve`, {
          method: 'POST',
          body: JSON.stringify({ existingMemberId })
        });
        showMessage('message', existingMemberId ? t('joinApprovedLinkMsg') : t('joinApprovedNewMsg'), 'success');
        loadJoinRequestsAdmin();
        loadUsers();
      } catch (err) {
        showMessage('message', err.message, 'error');
      }
      return;
    }

    const rejectBtn = e.target.closest('[data-reject-join]');
    if (rejectBtn) {
      const ok = await mbtModal.confirm({
        title: t('joinRejectTitle'),
        message: t('joinRejectConfirm'),
        danger: true
      });
      if (!ok) return;
      try {
        await api(`/api/admin/join-requests/${rejectBtn.dataset.rejectJoin}/reject`, { method: 'POST' });
        showMessage('message', t('joinRejectedMsg'), 'success');
        loadJoinRequestsAdmin();
      } catch (err) {
        showMessage('message', err.message, 'error');
      }
    }
  });
});

async function loadJoinRequestsAdmin() {
  const body = document.getElementById('joinRequestsBody');
  const badge = document.getElementById('pendingJoinBadge');
  if (!body) return;
  try {
    const { requests, availableMembers } = await api('/api/admin/join-requests');
    const pendingCount = (requests || []).filter(r => r.status === 'pending').length;
    if (badge) {
      badge.hidden = pendingCount === 0;
      badge.textContent = String(pendingCount);
    }

    if (!requests || !requests.length) {
      body.innerHTML = `<tr><td colspan="6" class="muted">${escapeHtml(t('joinEmptyList'))}</td></tr>`;
      return;
    }

    const branchLabel = (b) => (b === 'syria' ? t('branchSyria') : b === 'other' ? t('other') : t('branchTurkey'));
    const memberOptions = (availableMembers || []).map(m =>
      `<option value="${m.id}">${escapeHtml(t('joinOptLinkPrefix'))} ${escapeHtml(m.full_name)} (${escapeHtml(branchLabel(m.branch))})</option>`
    ).join('');

    body.innerHTML = requests.map(r => {
      const statusBadge = `<span class="status ${escapeHtml(r.status)}">${escapeHtml(statusText(r.status))}</span>`;
      const branchAndNote = `<small class="campaign-donors-pill">${escapeHtml(branchLabel(r.branch))}</small>${r.note ? `<div class="muted"><small>${escapeHtml(r.note)}</small></div>` : ''}`;

      if (r.status === 'pending') {
        return `<tr>
          <td><strong>${escapeHtml(r.requested_name)}</strong></td>
          <td>${escapeHtml(r.email)}</td>
          <td>${branchAndNote}</td>
          <td>${statusBadge}</td>
          <td>
            <select class="user-role-select" data-join-link-select="${r.id}" style="min-width:210px">
              <option value="">${escapeHtml(t('joinOptNewMember'))}</option>
              ${memberOptions}
            </select>
          </td>
          <td style="white-space:nowrap">
            <button type="button" class="btn small dark" data-approve-join="${r.id}">${escapeHtml(t('joinApproveBtn'))}</button>
            <button type="button" class="btn small danger" data-reject-join="${r.id}">${escapeHtml(t('joinRejectBtn'))}</button>
          </td>
        </tr>`;
      }

      const linkedInfo = r.linked_member_name
        ? escapeHtml(tFmt('joinLinkedToFmt', { name: r.linked_member_name }))
        : '—';
      return `<tr>
        <td><strong>${escapeHtml(r.requested_name)}</strong></td>
        <td>${escapeHtml(r.email)}</td>
        <td>${branchAndNote}</td>
        <td>${statusBadge}</td>
        <td class="muted">${linkedInfo}</td>
        <td class="muted">—</td>
      </tr>`;
    }).join('');
  } catch (err) {
    body.innerHTML = `<tr><td colspan="6" class="muted">${escapeHtml(err.message)}</td></tr>`;
  }
}
