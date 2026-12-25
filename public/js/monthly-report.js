let currentReportData = null;
let currentCyclesList = [];
let currentUserRoles = [];

function repEscape(v) {
  return String(v ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));
}

function repLang() {
  return localStorage.getItem('mbt-language') || 'ar';
}

function formatFromTryMinor(tryMinor, targetCurrency, rates) {
  const lang = repLang();
  const tryVal = (Number(tryMinor) || 0) / 100;
  if (targetCurrency === 'USD') {
    const usd = tryVal / (rates.try_per_usd || 35.5);
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(usd);
  }
  if (targetCurrency === 'SYP') {
    const syp = Math.round(tryVal * (rates.syp_per_try || 370));
    const unit = lang === 'ar' ? 'ل.س' : 'SYP';
    return `${new Intl.NumberFormat(lang === 'ar' ? 'ar-SY' : lang).format(syp)} ${unit}`;
  }
  return `${new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(tryVal)} ₺`;
}

function formatOriginalAmount(minor, currency) {
  const lang = repLang();
  const val = (Number(minor) || 0) / 100;
  if (currency === 'SYP') {
    const unit = lang === 'ar' ? 'ل.س' : 'SYP';
    return `${new Intl.NumberFormat(lang === 'ar' ? 'ar-SY' : lang).format(Math.round(val))} ${unit}`;
  }
  if (currency === 'TRY') return `${new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 }).format(val)} ₺`;
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(val);
}

function buildWhatsappText(data, currency) {
  const { cycle, summary, rates, members } = data;
  const f = (minor) => formatFromTryMinor(minor, currency, rates);
  const paidNames = members.filter(m => m.paid).map(m => `✅ ${m.full_name}`);
  const unpaidNames = members.filter(m => !m.paid).map(m => `⏳ ${m.full_name}`);
  const cycleTitle = localizeField(cycle, 'title', cycle.title);

  return [
    t('waTitle'),
    `📅 *${cycleTitle}* (${cycle.month_key})`,
    cycle.collection_date ? tFmt('waCollectionDateFmt', { date: cycle.collection_date }) : '',
    ``,
    t('waFundSummary'),
    tFmt('waCarryoverFmt', { val: f(summary.carryoverInTryMinor) }),
    tFmt('waCollectedFmt', { val: f(summary.collectedTryMinor) }),
    tFmt('waAvailableFmt', { val: f(summary.totalAvailableTryMinor) }),
    tFmt('waDistributedFmt', { val: f(summary.distributedTryMinor) }),
    tFmt('waRemainingFmt', { val: f(summary.remainingTryMinor) }),
    ``,
    tFmt('waParticipationFmt', { paid: summary.paidCount, total: summary.totalMembers, pct: summary.participationPct }),
    ``,
    paidNames.length ? `${tFmt('waPaidHeaderFmt', { count: paidNames.length })}\n${paidNames.join('\n')}` : '',
    unpaidNames.length ? `\n${tFmt('waWaitingHeaderFmt', { count: unpaidNames.length })}\n${unpaidNames.join('\n')}` : '',
    ``,
    t('waPrivacyNote'),
    tFmt('waVotingLinkFmt', { url: `${location.origin}/voting.html` })
  ].filter(Boolean).join('\n');
}

function renderCycleSelectOptions() {
  const select = document.getElementById('cycleSelect');
  if (!select || !currentCyclesList.length) return;
  const prev = select.value;
  select.innerHTML = currentCyclesList.map(c =>
    `<option value="${c.id}">${repEscape(localizeField(c, 'title', c.title))} (${repEscape(c.month_key)})</option>`
  ).join('');
  if (prev) select.value = prev;
}

function renderReport() {
  renderCycleSelectOptions();
  if (!currentReportData) return;
  const { cycle, summary, rates, canSeeAmounts, members, distributions } = currentReportData;
  const isSupervisor = currentUserRoles.includes('admin') || currentUserRoles.includes('supervisor');
  const currency = document.getElementById('displayCurrency').value || cycle.report_currency || 'TRY';
  const hideToggle = document.getElementById('hideAmountsToggle');
  const showAmounts = canSeeAmounts && !(hideToggle && hideToggle.checked);

  document.getElementById('reportTitle').textContent = localizeField(cycle, 'title', cycle.title);
  document.getElementById('reportMeta').textContent =
    `${t('reportCycleLabel')} ${cycle.month_key}` +
    (cycle.collection_date ? `  •  ${t('reportCollectionDateLabel')} ${cycle.collection_date}` : '');
  const sourceLabel = rates.source === 'live' ? t('reportSourceLive') : t('reportSourceManual');
  document.getElementById('reportRatesText').textContent =
    `1 TRY = ${rates.syp_per_try} SYP  |  1 USD = ${rates.try_per_usd} TRY (${sourceLabel})`;

  document.getElementById('kpiCarryover').textContent = formatFromTryMinor(summary.carryoverInTryMinor, currency, rates);
  document.getElementById('kpiCollected').textContent = formatFromTryMinor(summary.collectedTryMinor, currency, rates);
  document.getElementById('kpiCollectedAlt').textContent =
    currency === 'TRY'
      ? `≈ ${formatFromTryMinor(summary.collectedTryMinor, 'USD', rates)}`
      : `≈ ${formatFromTryMinor(summary.collectedTryMinor, 'TRY', rates)}`;
  document.getElementById('kpiDistributed').textContent = formatFromTryMinor(summary.distributedTryMinor, currency, rates);
  document.getElementById('kpiRemaining').textContent = formatFromTryMinor(summary.remainingTryMinor, currency, rates);

  document.getElementById('participationHeadline').textContent =
    tFmt('reportParticipationHeadlineFmt', { pct: summary.participationPct });
  document.getElementById('participationCounts').textContent = tFmt('voteTeamParticipationFmt', {
    paid: summary.paidCount,
    total: summary.totalMembers,
    pct: summary.participationPct
  });
  document.getElementById('participationBar').style.width = `${Math.max(summary.paidCount > 0 ? 3 : 0, summary.participationPct)}%`;

  document.querySelectorAll('.amount-col').forEach(th => { th.hidden = !showAmounts; });
  document.querySelectorAll('.admin-col').forEach(th => { th.hidden = !isSupervisor; });

  const paidList = members.filter(m => m.paid);
  const waitingList = members.filter(m => !m.paid);

  document.getElementById('paidListBadge').textContent = `${paidList.length}`;
  document.getElementById('waitingListBadge').textContent = `${waitingList.length}`;

  const branchLabel = (b) => (b === 'syria' ? t('branchSyria') : t('branchTurkey'));

  const paidBody = document.getElementById('paidMembersBody');
  paidBody.innerHTML = paidList.length
    ? paidList.map(m => {
        const amountCell = showAmounts ? `<td dir="ltr">${formatOriginalAmount(m.amount_minor, m.currency)}</td>` : '';
        const adminCell = isSupervisor
          ? `<td class="no-print" style="white-space:nowrap">
              <button type="button" class="btn small ghost" data-record-member="${m.id}" data-member-name="${repEscape(m.full_name)}" data-branch="${m.branch}">${repEscape(t('reportEditBtn'))}</button>
              <button type="button" class="btn small danger" data-clear-member="${m.id}">${repEscape(t('reportDeleteBtn'))}</button>
            </td>`
          : '';
        return `<tr>
          <td><strong>✅ ${repEscape(m.full_name)}</strong>${m.is_me ? ` <small class="muted">${repEscape(t('reportYouTag'))}</small>` : ''}</td>
          <td><small class="campaign-donors-pill">${repEscape(branchLabel(m.branch))}</small></td>
          ${amountCell}
          ${adminCell}
        </tr>`;
      }).join('')
    : `<tr><td colspan="4" class="muted">${repEscape(t('reportNoPaidYet'))}</td></tr>`;

  const waitingBody = document.getElementById('waitingMembersBody');
  waitingBody.innerHTML = waitingList.length
    ? waitingList.map(m => {
        const amountCell = showAmounts
          ? `<td dir="ltr">${m.pending ? formatOriginalAmount(m.amount_minor, m.currency) : '—'}</td>`
          : '';
        const adminCell = isSupervisor
          ? `<td class="no-print" style="white-space:nowrap">
              ${m.pending ? `<button type="button" class="btn small dark" data-approve-member="${m.id}">${repEscape(t('reportApproveBtn'))}</button>` : ''}
              <button type="button" class="btn small ${m.pending ? 'ghost' : 'dark'}" data-record-member="${m.id}" data-member-name="${repEscape(m.full_name)}" data-branch="${m.branch}">
                ${repEscape(m.pending ? t('reportEditBtn') : t('reportRecordPayBtn'))}
              </button>
              ${m.pending ? `<button type="button" class="btn small danger" data-clear-member="${m.id}">${repEscape(t('reportDeleteBtn'))}</button>` : ''}
            </td>`
          : '';
        return `<tr>
          <td><strong>${repEscape(m.full_name)}</strong>${m.is_me ? ` <small class="muted">${repEscape(t('reportYouTag'))}</small>` : ''}</td>
          <td>
            <small class="campaign-donors-pill">${repEscape(branchLabel(m.branch))}</small>
            ${m.pending ? `<span class="status" style="margin-inline-start:4px">${repEscape(t('reportPendingApproval'))}</span>` : ''}
          </td>
          ${amountCell}
          ${adminCell}
        </tr>`;
      }).join('')
    : `<tr><td colspan="4" class="muted">${repEscape(t('reportAllPaid'))}</td></tr>`;

  const distSec = document.getElementById('distributionsSection');
  const distList = document.getElementById('distributionsList');
  if (distributions && distributions.length) {
    distSec.hidden = false;
    distList.innerHTML = distributions.map(d => {
      const famName = localizeField(d, 'full_name', d.full_name);
      return `
        <span class="donor-badge">
          <strong>#${String(d.family_number).padStart(2, '0')}</strong>
          <span>${repEscape(famName)}</span>
          <small dir="ltr">(${formatOriginalAmount(d.amount_minor, d.currency)})</small>
        </span>
      `;
    }).join('');
  } else {
    distSec.hidden = true;
  }

  const waText = buildWhatsappText(currentReportData, currency);
  const waBtn = document.getElementById('openWhatsappBtn');
  if (waBtn) waBtn.href = `https://wa.me/?text=${encodeURIComponent(waText)}`;
}

async function loadCycleReport(cycleId) {
  try {
    currentReportData = await api(`/api/team/cycles/${cycleId}/report`);
    const hideWrap = document.getElementById('hideAmountsWrap');
    if (hideWrap) hideWrap.hidden = !currentReportData.canSeeAmounts;
    const editDistBtn = document.getElementById('editDistributedBtn');
    if (editDistBtn) editDistBtn.hidden = !currentUserRoles.includes('admin');
    const curSel = document.getElementById('displayCurrency');
    if (curSel && currentReportData.cycle.report_currency) {
      curSel.value = currentReportData.cycle.report_currency;
    }
    renderReport();
  } catch (err) {
    showMessage('reportMessage', err.message, 'error');
  }
}

async function initMonthlyReport() {
  try {
    const user = await window.getSessionUser();
    if (!user) {
      location.href = '/login.html';
      return;
    }
    currentUserRoles = (user.roles || '').split(',').filter(Boolean);

    const { cycles } = await api('/api/team/cycles');
    currentCyclesList = cycles || [];
    const select = document.getElementById('cycleSelect');
    if (!currentCyclesList.length) {
      select.innerHTML = `<option value="">${repEscape(t('reportNoCyclesOpt'))}</option>`;
      showMessage('reportMessage', t('reportNoCyclesErr'), 'error');
      return;
    }

    renderCycleSelectOptions();
    await loadCycleReport(currentCyclesList[0].id);

    select.addEventListener('change', () => loadCycleReport(select.value));
    document.getElementById('displayCurrency').addEventListener('change', renderReport);
    document.getElementById('hideAmountsToggle')?.addEventListener('change', renderReport);

    document.getElementById('printPdfBtn').addEventListener('click', () => window.print());
    document.getElementById('editDistributedBtn')?.addEventListener('click', async () => {
      if (!currentReportData) return;
      const curTry = (Number(currentReportData.summary.distributedTryMinor || 0) / 100).toFixed(2);
      const raw = await mbtModal.prompt({
        title: t('reportEditDistTitle'),
        message: t('reportEditDistMsg'),
        value: curTry,
        inputMode: 'decimal'
      });
      if (raw === null) return;
      const val = Number(raw.replace(',', '.'));
      if (!Number.isFinite(val) || val < 0) {
        showMessage('reportMessage', t('reportInvalidAmountZero'), 'error');
        return;
      }
      try {
        await api(`/api/team/cycles/${select.value}`, {
          method: 'PATCH',
          body: JSON.stringify({ distributedTry: val })
        });
        showMessage('reportMessage', t('reportDistUpdated'), 'success');
        await loadCycleReport(select.value);
      } catch (err) {
        showMessage('reportMessage', err.message, 'error');
      }
    });
    document.getElementById('copyWhatsappBtn').addEventListener('click', async () => {
      if (!currentReportData) return;
      const cur = document.getElementById('displayCurrency').value || 'TRY';
      const txt = buildWhatsappText(currentReportData, cur);
      try {
        await navigator.clipboard.writeText(txt);
        window.mbtToast(t('reportWaCopied'), 'success');
      } catch {
        window.mbtToast(t('reportWaCopyFail'), 'error');
      }
    });

    document.getElementById('myContributionBtn')?.addEventListener('click', async () => {
      const raw = await mbtModal.prompt({
        title: t('reportMyContribTitle'),
        message: t('reportMyContribMsg'),
        placeholder: '500 TRY',
        inputMode: 'text'
      });
      if (!raw) return;
      const parts = raw.trim().split(/\s+/);
      const amount = Number(parts[0].replace(',', '.'));
      const currency = ['TRY', 'SYP', 'USD', 'EUR'].includes((parts[1] || '').toUpperCase())
        ? parts[1].toUpperCase()
        : 'TRY';
      if (!Number.isFinite(amount) || amount <= 0) {
        showMessage('reportMessage', t('reportInvalidAmount'), 'error');
        return;
      }
      try {
        await api(`/api/team/cycles/${select.value}/my-contribution`, {
          method: 'POST',
          body: JSON.stringify({ amount, currency })
        });
        showMessage('reportMessage', t('reportMyContribSent'), 'success');
        await loadCycleReport(select.value);
      } catch (err) {
        showMessage('reportMessage', err.message, 'error');
      }
    });

    document.getElementById('pdfSheet').addEventListener('click', async (e) => {
      const approveBtn = e.target.closest('[data-approve-member]');
      if (approveBtn) {
        try {
          await api(`/api/team/cycles/${select.value}/contributions/${approveBtn.dataset.approveMember}/approve`, { method: 'PATCH' });
          showMessage('reportMessage', t('reportApprovedMsg'), 'success');
          await loadCycleReport(select.value);
        } catch (err) {
          showMessage('reportMessage', err.message, 'error');
        }
        return;
      }
      const recBtn = e.target.closest('[data-record-member]');
      if (recBtn) {
        const defaultCurrency = recBtn.dataset.branch === 'syria' ? 'SYP' : 'TRY';
        const raw = await mbtModal.prompt({
          title: tFmt('reportRecordTitleFmt', { name: recBtn.dataset.memberName }),
          message: tFmt('reportRecordMsgFmt', { currency: defaultCurrency }),
          placeholder: defaultCurrency === 'SYP' ? '100000 SYP' : '500 TRY',
          inputMode: 'text'
        });
        if (!raw) return;
        const parts = raw.trim().split(/\s+/);
        const amount = Number(parts[0].replace(',', '.'));
        const currency = ['TRY', 'SYP', 'USD', 'EUR'].includes((parts[1] || '').toUpperCase())
          ? parts[1].toUpperCase()
          : defaultCurrency;
        if (!Number.isFinite(amount) || amount <= 0) {
          showMessage('reportMessage', t('reportInvalidAmount'), 'error');
          return;
        }
        try {
          await api(`/api/team/cycles/${select.value}/contributions`, {
            method: 'POST',
            body: JSON.stringify({ memberId: Number(recBtn.dataset.recordMember), amount, currency })
          });
          showMessage('reportMessage', t('reportRecordedMsg'), 'success');
          await loadCycleReport(select.value);
        } catch (err) {
          showMessage('reportMessage', err.message, 'error');
        }
        return;
      }

      const clearBtn = e.target.closest('[data-clear-member]');
      if (clearBtn) {
        const ok = await mbtModal.confirm({
          title: t('reportClearTitle'),
          message: t('reportClearMsg'),
          danger: true
        });
        if (!ok) return;
        try {
          await api(`/api/team/cycles/${select.value}/contributions/${clearBtn.dataset.clearMember}`, { method: 'DELETE' });
          showMessage('reportMessage', t('reportClearedMsg'), 'success');
          await loadCycleReport(select.value);
        } catch (err) {
          showMessage('reportMessage', err.message, 'error');
        }
      }
    });
  } catch (err) {
    showMessage('reportMessage', err.message, 'error');
  }
}

document.addEventListener('mbt:languageChanged', renderReport);

document.addEventListener('DOMContentLoaded', () => {
  initMonthlyReport();
  document.getElementById('logout')?.addEventListener('click', async () => {
    await api('/api/auth/logout', { method: 'POST' });
    location.href = '/';
  });
});
