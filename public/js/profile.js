function profileEscape(v) {
  return String(v ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));
}

function getInitials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'M';
  return parts.slice(0, 2).map(p => p[0]).join('').toUpperCase();
}

function renderBadges(stats) {
  const host = document.getElementById('profileBadges');
  if (!host) return;

  const badges = [];
  if (stats.approvedCount >= 1) badges.push({ key: 'badgeFirstStep', icon: '★' });
  if (stats.approvedCount >= 3) badges.push({ key: 'badgeGenerous', icon: '◆' });
  if (stats.campaignsSupported >= 2) badges.push({ key: 'badgeMultiCause', icon: '✦' });

  if (!badges.length) {
    host.innerHTML = `<p class="muted" style="margin:0">${profileEscape(t('noBadgesYet'))}</p>`;
    return;
  }

  host.innerHTML = badges.map(b => `
    <span class="donor-badge">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="6"/><path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11"/></svg>
      <span>${profileEscape(t(b.key))}</span>
    </span>
  `).join('');
}

async function loadJoinRequestState(defaultName, isStaff) {
  const sec = document.getElementById('joinTeamSection');
  const form = document.getElementById('joinTeamForm');
  const statusBox = document.getElementById('joinRequestStatusBox');
  if (!sec || !form || !statusBox) return;

  if (isStaff) {
    sec.hidden = true;
    return;
  }

  try {
    const data = await api('/api/auth/join-request');
    if (data.isAlreadyTeam) {
      sec.hidden = true;
      return;
    }
    sec.hidden = false;
    const nameInput = document.getElementById('joinRequestedName');
    if (nameInput && !nameInput.value) {
      nameInput.value = defaultName || '';
    }

    const req = data.request;
    if (req && req.status === 'pending') {
      statusBox.hidden = false;
      statusBox.className = 'notice';
      statusBox.textContent = t('joinPendingNotice');
      form.hidden = true;
    } else if (req && req.status === 'rejected') {
      statusBox.hidden = false;
      statusBox.className = 'notice error';
      statusBox.textContent = t('joinRejectedNotice');
      form.hidden = false;
    } else {
      statusBox.hidden = true;
      form.hidden = false;
    }
  } catch {
    sec.hidden = true;
  }
}

async function loadProfile() {
  try {
    const data = await api('/api/auth/profile');
    const { profile, stats, donations } = data;
    const lang = localStorage.getItem('mbt-language') || 'ar';

    document.getElementById('profileAvatar').textContent = getInitials(profile.full_name);
    document.getElementById('profileFullName').textContent = profile.full_name;
    document.getElementById('profileEmail').textContent = profile.email;

    const roles = (profile.roles || '').split(',').filter(Boolean);
    const isAdmin = roles.includes('admin');
    const isSupervisor = roles.includes('supervisor');
    const isStaff = isAdmin || isSupervisor || roles.includes('team_member');

    document.getElementById('profileRoleBadge').textContent = isAdmin
      ? (lang === 'tr' ? 'Yönetici' : lang === 'en' ? 'Admin' : 'مدير')
      : isSupervisor
        ? (lang === 'tr' ? 'Süpervizör' : lang === 'en' ? 'Supervisor' : 'مشرف')
        : isStaff
          ? (lang === 'tr' ? 'Ekip Üyesi' : lang === 'en' ? 'Team Member' : 'عضو فريق')
          : (lang === 'tr' ? 'Bağışçı' : lang === 'en' ? 'Donor' : 'متبرع');

    const shortcuts = document.getElementById('profileRoleShortcuts');
    if (shortcuts) {
      const links = [];
      if (isAdmin) links.push(`<a class="btn dark small" href="/admin.html">${profileEscape(t('adminTitle'))}</a>`);
      else links.push(`<a class="btn dark small" href="/donor.html">${profileEscape(t('myPortal'))}</a>`);
      if (isStaff) {
        links.push(`<a class="btn small" href="/voting.html">${profileEscape(t('votingPortal'))}</a>`);
        links.push(`<a class="btn ghost small" href="/monthly-report.html">${profileEscape(t('monthlyReportShort'))}</a>`);
      }
      shortcuts.innerHTML = links.join('');
    }

    const joinedDate = new Date(profile.created_at + 'Z').toLocaleDateString(lang, {
      year: 'numeric', month: 'long', day: 'numeric'
    });
    document.getElementById('profileMemberSince').textContent = `${t('memberSince')}: ${joinedDate}`;

    document.getElementById('editFullName').value = profile.full_name;
    document.getElementById('editEmail').value = profile.email;
    document.getElementById('editLang').value = profile.preferred_language || lang;

    document.getElementById('profApprovedUsd').textContent = money(stats.approvedUsdMinor || 0, 'USD');
    document.getElementById('profTotalCount').textContent = stats.totalDonations;
    document.getElementById('profApprovedCount').textContent = stats.approvedCount;
    document.getElementById('profCampaignsCount').textContent = stats.campaignsSupported;

    renderBadges(stats);
    loadJoinRequestState(profile.full_name, isStaff);

    const body = document.getElementById('profileDonationsBody');
    body.innerHTML = '';
    if (!donations.length) {
      body.innerHTML = `<tr><td colspan="7" class="muted">${profileEscape(t('noPersonalDonations'))}</td></tr>`;
      return;
    }

    donations.forEach(d => {
      const tr = document.createElement('tr');
      const methodKey = d.payment_method === 'bank_transfer' ? 'bankTransfer' : d.payment_method === 'cash' ? 'cash' : 'other';
      const statusKey = d.status === 'approved' ? 'approved' : d.status === 'rejected' ? 'rejected' : 'pending';
      const usdVal = d.amount_usd_minor != null ? money(d.amount_usd_minor, 'USD') : '—';
      const dateStr = new Date(d.created_at + 'Z').toLocaleDateString(lang, { year: 'numeric', month: 'short', day: 'numeric' });
      tr.innerHTML = `
        <td>${d.id}</td>
        <td>${profileEscape(d.campaign_title || t('noCampaign'))}</td>
        <td dir="ltr">${money(d.amount_minor, d.currency)}</td>
        <td dir="ltr">${usdVal}</td>
        <td>${profileEscape(t(methodKey))}</td>
        <td><span class="status ${profileEscape(d.status)}">${profileEscape(t(statusKey))}</span></td>
        <td>${profileEscape(dateStr)}</td>
      `;
      body.appendChild(tr);
    });
  } catch {
    location.href = '/login.html';
  }
}

document.addEventListener('mbt:languageChanged', loadProfile);

document.addEventListener('DOMContentLoaded', () => {
  loadProfile();

  const profileForm = document.getElementById('profileForm');
  profileForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    setSubmitting(profileForm, true);
    try {
      const preferredLanguage = document.getElementById('editLang').value;
      await api('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: document.getElementById('editFullName').value.trim(),
          preferredLanguage
        })
      });
      if (preferredLanguage && preferredLanguage !== localStorage.getItem('mbt-language')) {
        setLanguage(preferredLanguage, { notify: true });
      } else {
        loadProfile();
      }
      showMessage('profileMessage', t('profileSaved'), 'success');
    } catch (err) {
      showMessage('profileMessage', err.message, 'error');
    } finally {
      setSubmitting(profileForm, false);
    }
  });

  const passwordForm = document.getElementById('passwordForm');
  passwordForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    setSubmitting(passwordForm, true);
    try {
      await api('/api/auth/password', {
        method: 'PATCH',
        body: JSON.stringify({
          currentPassword: document.getElementById('currentPassword').value,
          newPassword: document.getElementById('newPassword').value
        })
      });
      passwordForm.reset();
      showMessage('profileMessage', t('passwordUpdated'), 'success');
    } catch (err) {
      showMessage('profileMessage', err.message, 'error');
    } finally {
      setSubmitting(passwordForm, false);
    }
  });

  document.getElementById('printProfileHistory')?.addEventListener('click', () => window.print());

  const joinForm = document.getElementById('joinTeamForm');
  if (joinForm) {
    joinForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      setSubmitting(joinForm, true);
      try {
        await api('/api/auth/join-request', {
          method: 'POST',
          body: JSON.stringify({
            requestedName: document.getElementById('joinRequestedName').value.trim(),
            branch: document.getElementById('joinBranch').value,
            note: document.getElementById('joinNote').value.trim()
          })
        });
        showMessage('profileMessage', t('joinSentSuccess'), 'success');
        loadProfile();
      } catch (err) {
        showMessage('profileMessage', err.message, 'error');
      } finally {
        setSubmitting(joinForm, false);
      }
    });
  }

  document.getElementById('logout')?.addEventListener('click', async () => {
    await api('/api/auth/logout', { method: 'POST' });
    location.href = '/';
  });
});
