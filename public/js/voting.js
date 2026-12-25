function vEsc(v) {
  return String(v ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));
}

function vLang() {
  return localStorage.getItem('mbt-language') || 'ar';
}

function vMoney(minor, currency) {
  const lang = vLang();
  const val = (Number(minor) || 0) / 100;
  if (currency === 'SYP') {
    const unit = lang === 'ar' ? 'ل.س' : 'SYP';
    return `${new Intl.NumberFormat(lang === 'ar' ? 'ar-SY' : lang).format(Math.round(val))} ${unit}`;
  }
  if (currency === 'TRY') {
    return `${new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 }).format(val)} ₺`;
  }
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(val);
}

let allFamilies = [];
let allRounds = [];
let currentOverview = null;
let currentRoles = [];

function renderOverviewBanner() {
  const overview = currentOverview;
  if (!overview) return;
  document.getElementById('voteMonthTotalTry').textContent = vMoney(overview.totalMonthTryMinor, 'TRY');
  document.getElementById('voteMonthTotalUsd').textContent = `≈ ${vMoney(overview.totalMonthUsdMinor, 'USD')}`;
  document.getElementById('voteDonorMonthUsd').textContent = vMoney(overview.donorCollectedUsdMinor, 'USD');
  const pendingNote = overview.pendingDonorCount > 0
    ? tFmt('votePendingNoteFmt', { amount: vMoney(overview.pendingDonorUsdMinor, 'USD') })
    : '';
  document.getElementById('voteDonorMonthCount').textContent =
    tFmt('voteApprovedCountFmt', { count: overview.donorCount }) + pendingNote;
  document.getElementById('voteTeamMonthTry').textContent = vMoney(overview.teamCollectedTryMinor, 'TRY');
  document.getElementById('voteTeamParticipation').textContent = tFmt('voteTeamParticipationFmt', {
    paid: overview.paidMembers,
    total: overview.totalMembers,
    pct: overview.participationPct
  });
  const teamBar = document.getElementById('voteTeamProgressBar');
  if (teamBar) {
    teamBar.style.width = `${Math.max(overview.paidMembers > 0 ? 3 : 0, overview.participationPct)}%`;
  }
  document.getElementById('voteAvailableTry').textContent = vMoney(overview.totalAvailableTryMinor, 'TRY');
  const localizedCycleTitle = localizeField({ title: overview.cycleTitle, i18n: overview.cycleI18n }, 'title', overview.monthKey);
  document.getElementById('voteMonthLabel').textContent = localizedCycleTitle || overview.monthKey;
}

function renderVotingHost() {
  const host = document.getElementById('votingRoundsHost');
  if (!host) return;
  renderOverviewBanner();
  const isAdmin = currentRoles.includes('admin');
  if (!allRounds.length) {
    host.innerHTML = `<div class="panel"><p class="muted" style="margin:0">${vEsc(t('noOpenVotingRounds'))}</p></div>`;
    return;
  }
  host.innerHTML = allRounds.map(r => renderRoundPanel(r, isAdmin)).join('');
  bindRoundHandlers();
}

async function loadVotingPortal() {
  try {
    const user = await window.getSessionUser();
    if (!user) {
      location.href = '/login.html';
      return;
    }
    currentRoles = (user.roles || '').split(',').filter(Boolean);

    const [famRes, roundRes, overview] = await Promise.all([
      api('/api/team/families'),
      api('/api/team/voting/rounds'),
      api('/api/team/monthly-overview').catch(() => null)
    ]);

    currentOverview = overview;
    allFamilies = (famRes.families || []).filter(f => f.status === 'active');
    allRounds = roundRes.rounds || [];
    renderVotingHost();
  } catch (err) {
    showMessage('votingMessage', err.message, 'error');
  }
}

function renderRoundPanel(round, isAdmin) {
  const lang = vLang();
  const selectedSet = new Set(round.myVotes || []);
  const statusBadge = round.status === 'open'
    ? `<span class="status approved">${vEsc(t('voteStatusOpen'))}</span>`
    : round.status === 'closed'
      ? `<span class="status">${vEsc(t('voteStatusClosed'))}</span>`
      : `<span class="status approved">${vEsc(t('voteStatusDistributed'))}</span>`;

  const eligibleFamilies = allFamilies.filter(f => !round.campaign_id || !f.campaign_id || f.campaign_id === round.campaign_id);
  const canSeeTally = Boolean(round.canSeeTally);
  const tallyMap = new Map((round.tally || []).map(item => [item.family_id, item]));
  const roundTitle = localizeField(round, 'title', round.title);

  const liveChartRows = (round.tally || [])
    .filter(item => item.vote_count > 0)
    .map(item => {
      const famName = localizeField(item, 'full_name', item.full_name);
      return `
        <div class="chart-row">
          <span>#${String(item.family_number).padStart(2, '0')} ${vEsc(famName)}</span>
          <div class="chart-track"><div class="chart-bar" style="width:${Math.max(4, item.vote_pct)}%"></div></div>
          <strong>${item.vote_pct}% (${item.vote_count})</strong>
        </div>
      `;
    }).join('');

  const liveChartHtml = canSeeTally
    ? `<div class="voting-live-chart">
        <h3>${vEsc(t('voteLiveChartTitle'))}</h3>
        ${liveChartRows
          ? `<div class="monthly-chart">${liveChartRows}</div>`
          : `<p class="muted" style="margin:0">${vEsc(t('voteNoVotesYet'))}</p>`}
      </div>`
    : `<div class="notice" style="margin-bottom:16px">
        🔒 <strong>${vEsc(t('voteSecretNoticeTitle'))}</strong> ${vEsc(t('voteSecretNoticeBody'))}
      </div>`;

  let bodyHtml = '';
  if (round.status === 'open') {
    bodyHtml = `
      ${liveChartHtml}
      <div class="voting-counter-bar">
        <span>${vEsc(t('voteChooseUpToPrefix'))} <strong>${round.max_selections}</strong> ${vEsc(t('voteFamiliesWord'))} (${vEsc(t('votePerFamilyPrefix'))} <strong dir="ltr">${vMoney(round.per_family_minor, round.currency)}</strong> ${vEsc(t('votePerFamilySuffix'))}):</span>
        <div class="search-box" style="max-width:260px">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
          <input type="search" data-family-search="${round.id}" placeholder="${vEsc(t('voteSearchPlaceholder'))}">
        </div>
        <strong class="voting-pill-count" data-round-counter="${round.id}">${vEsc(tFmt('voteSelectedFmt', { selected: selectedSet.size, max: round.max_selections }))}</strong>
      </div>
      <div class="family-vote-grid" data-round-grid="${round.id}" data-max="${round.max_selections}">
        ${eligibleFamilies.map(f => {
          const checked = selectedSet.has(f.id);
          const num = String(f.family_number).padStart(2, '0');
          const stats = tallyMap.get(f.id) || { vote_count: 0, vote_pct: 0 };
          const famName = localizeField(f, 'full_name', f.full_name);
          const famRegion = localizeField(f, 'region', f.region || '');
          const famFinancial = localizeField(f, 'financial_status', f.financial_status || '');
          const famFamily = localizeField(f, 'family_status', f.family_status || '');
          const famHealth = localizeField(f, 'health_status', f.health_status || '');
          const lastAssist = f.last_assisted_at
            ? tFmt('voteLastAssistFmt', { date: new Date(f.last_assisted_at + 'Z').toLocaleDateString(lang) })
            : t('voteNeverAssisted');
          return `<label class="family-vote-card ${checked ? 'is-selected' : ''}">
            <input type="checkbox" value="${f.id}" ${checked ? 'checked' : ''}>
            <div class="family-vote-head">
              <span class="family-num-badge">${num}</span>
              <strong>${vEsc(famName)}</strong>
            </div>
            <div class="family-vote-meta">
              ${famRegion ? `<span>📍 ${vEsc(famRegion)}</span>` : ''}
              ${f.members_count ? `<span>👨‍👩‍👧‍👦 ${vEsc(tFmt('voteMembersFmt', { count: f.members_count }))}</span>` : ''}
            </div>
            ${famFinancial ? `<p class="muted"><small>${vEsc(t('voteFinancialLabel'))} ${vEsc(famFinancial)}</small></p>` : ''}
            ${famFamily ? `<p class="muted"><small>${vEsc(t('voteFamilyLabel'))} ${vEsc(famFamily)}</small></p>` : ''}
            ${famHealth ? `<p class="muted"><small>${vEsc(t('voteHealthLabel'))} ${vEsc(famHealth)}</small></p>` : ''}
            ${canSeeTally ? `<div class="family-vote-pct">
              <div class="campaign-meta">
                <small class="muted">${vEsc(t('votePctLabel'))}</small>
                <strong>${stats.vote_pct}% (${stats.vote_count})</strong>
              </div>
              <div class="campaign-progress"><span style="width:${stats.vote_pct}%"></span></div>
            </div>` : ''}
            <small class="family-last-assist">${vEsc(lastAssist)}</small>
          </label>`;
        }).join('')}
      </div>
      <div class="form-actions">
        <button type="button" class="btn dark" data-submit-vote="${round.id}">${vEsc(t('voteSubmitBtn'))}</button>
        ${isAdmin ? `<button type="button" class="btn ghost" data-close-round="${round.id}">${vEsc(t('voteCloseBtn'))}</button>` : ''}
      </div>
    `;
  } else {
    const tallyRows = (round.tally || []).map((item, idx) => {
      const famName = localizeField(item, 'full_name', item.full_name);
      const famRegion = localizeField(item, 'region', item.region || '');
      return `
        <tr class="${idx < round.max_selections && item.vote_count > 0 ? 'winner-row' : ''}">
          <td><strong>#${String(item.family_number).padStart(2, '0')}</strong></td>
          <td>${vEsc(famName)}</td>
          <td>${vEsc(famRegion || '—')}</td>
          <td><strong>${item.vote_pct}%</strong> (${item.vote_count} ${vEsc(t('voteVotesUnit'))})</td>
          <td>${item.last_assisted_at ? new Date(item.last_assisted_at + 'Z').toLocaleDateString(lang) : '—'}</td>
        </tr>
      `;
    }).join('');

    bodyHtml = `
      ${liveChartHtml}
      <div class="table-wrap" style="margin-top:14px">
        <table>
          <thead>
            <tr>
              <th>${vEsc(t('voteColNum'))}</th>
              <th>${vEsc(t('voteColFamily'))}</th>
              <th>${vEsc(t('voteColRegion'))}</th>
              <th>${vEsc(t('voteColPctVotes'))}</th>
              <th>${vEsc(t('voteColLastAssist'))}</th>
            </tr>
          </thead>
          <tbody>${tallyRows}</tbody>
        </table>
      </div>
      ${isAdmin && round.status === 'closed' ? `
        <div class="form-actions">
          <button type="button" class="btn dark" data-distribute-round="${round.id}">${vEsc(tFmt('voteDistributeBtnFmt', { max: round.max_selections }))}</button>
        </div>
      ` : ''}
    `;
  }

  return `<section class="panel" style="margin-bottom:24px">
    <div class="section-header" style="margin-bottom:14px">
      <div>
        <div class="campaign-impact-title-row">
          <h2 style="margin:0">${vEsc(roundTitle)}</h2>
          ${statusBadge}
        </div>
        <p class="muted" style="margin:6px 0 0">
          ${vEsc(t('voteBudgetLabel'))} <strong dir="ltr">${vMoney(round.total_budget_minor, round.currency)}</strong>
          • ${vEsc(t('voteShareLabel'))} <strong dir="ltr">${vMoney(round.per_family_minor, round.currency)}</strong>
          • ${vEsc(t('voteVotersCountLabel'))} <strong>${round.voterCount}</strong>
        </p>
      </div>
      ${isAdmin ? `<button type="button" class="btn small danger" data-delete-round="${round.id}">${vEsc(t('voteDeleteRoundBtn'))}</button>` : ''}
    </div>
    ${bodyHtml}
  </section>`;
}

function bindRoundHandlers() {
  document.querySelectorAll('[data-family-search]').forEach(input => {
    const grid = document.querySelector(`[data-round-grid="${input.dataset.familySearch}"]`);
    if (!grid) return;
    input.addEventListener('input', () => {
      const q = input.value.trim().toLowerCase();
      grid.querySelectorAll('.family-vote-card').forEach(card => {
        card.hidden = q ? !card.textContent.toLowerCase().includes(q) : false;
      });
    });
  });

  document.querySelectorAll('[data-round-grid]').forEach(grid => {
    const roundId = grid.dataset.roundGrid;
    const max = Number(grid.dataset.max);
    const counter = document.querySelector(`[data-round-counter="${roundId}"]`);

    grid.addEventListener('change', (e) => {
      const cb = e.target;
      if (cb.type !== 'checkbox') return;
      const checked = grid.querySelectorAll('input[type="checkbox"]:checked');
      if (checked.length > max) {
        cb.checked = false;
        window.mbtToast(tFmt('voteMaxErrorFmt', { max }), 'error');
        return;
      }
      cb.closest('.family-vote-card')?.classList.toggle('is-selected', cb.checked);
      if (counter) counter.textContent = tFmt('voteSelectedFmt', { selected: checked.length, max });
    });
  });

  document.querySelectorAll('[data-submit-vote]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const roundId = btn.dataset.submitVote;
      const grid = document.querySelector(`[data-round-grid="${roundId}"]`);
      const familyIds = [...grid.querySelectorAll('input[type="checkbox"]:checked')].map(i => Number(i.value));
      if (!familyIds.length) {
        showMessage('votingMessage', t('voteMinError'), 'error');
        return;
      }
      try {
        await api(`/api/team/voting/rounds/${roundId}/vote`, {
          method: 'POST',
          body: JSON.stringify({ familyIds })
        });
        showMessage('votingMessage', tFmt('voteSuccessFmt', { count: familyIds.length }), 'success');
        loadVotingPortal();
      } catch (err) {
        showMessage('votingMessage', err.message, 'error');
      }
    });
  });

  document.querySelectorAll('[data-delete-round]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const ok = await mbtModal.confirm({
        title: t('voteDeleteTitle'),
        message: t('voteDeleteConfirm'),
        danger: true
      });
      if (!ok) return;
      try {
        await api(`/api/team/voting/rounds/${btn.dataset.deleteRound}`, { method: 'DELETE' });
        showMessage('votingMessage', t('voteDeletedMsg'), 'success');
        loadVotingPortal();
      } catch (err) {
        showMessage('votingMessage', err.message, 'error');
      }
    });
  });

  document.querySelectorAll('[data-close-round]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const ok = await mbtModal.confirm({
        title: t('voteCloseTitle'),
        message: t('voteCloseConfirm')
      });
      if (!ok) return;
      try {
        await api(`/api/team/voting/rounds/${btn.dataset.closeRound}/close`, { method: 'PATCH' });
        showMessage('votingMessage', t('voteClosedMsg'), 'success');
        loadVotingPortal();
      } catch (err) {
        showMessage('votingMessage', err.message, 'error');
      }
    });
  });

  document.querySelectorAll('[data-distribute-round]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const ok = await mbtModal.confirm({
        title: t('voteDistTitle'),
        message: t('voteDistConfirm')
      });
      if (!ok) return;
      try {
        await api(`/api/team/voting/rounds/${btn.dataset.distributeRound}/distribute`, {
          method: 'POST',
          body: JSON.stringify({})
        });
        showMessage('votingMessage', t('voteDistSuccessMsg'), 'success');
        loadVotingPortal();
      } catch (err) {
        showMessage('votingMessage', err.message, 'error');
      }
    });
  });
}

document.addEventListener('mbt:languageChanged', renderVotingHost);

document.addEventListener('DOMContentLoaded', () => {
  loadVotingPortal();
  document.getElementById('logout')?.addEventListener('click', async () => {
    await api('/api/auth/logout', { method: 'POST' });
    location.href = '/';
  });
});
