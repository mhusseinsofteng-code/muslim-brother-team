function vEsc(v) {
  return String(v ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));
}

function vMoney(minor, currency) {
  const val = (Number(minor) || 0) / 100;
  if (currency === 'SYP') return `${new Intl.NumberFormat('ar-SY').format(Math.round(val))} ل.س`;
  if (currency === 'TRY') return `${new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 }).format(val)} ₺`;
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(val);
}

let allFamilies = [];
let allRounds = [];
let currentRoles = [];

async function loadVotingPortal() {
  const host = document.getElementById('votingRoundsHost');
  try {
    const user = await window.getSessionUser();
    if (!user) {
      location.href = '/login.html';
      return;
    }
    currentRoles = (user.roles || '').split(',').filter(Boolean);
    const isAdmin = currentRoles.includes('admin');

    const [famRes, roundRes] = await Promise.all([
      api('/api/team/families'),
      api('/api/team/voting/rounds')
    ]);
    allFamilies = (famRes.families || []).filter(f => f.status === 'active');
    allRounds = roundRes.rounds || [];

    if (!allRounds.length) {
      host.innerHTML = `<div class="panel"><p class="muted" style="margin:0">لا توجد جولات تصويت مفتوحة حاليًا. يمكن للإدارة فتح جولة تصويت شهرية من لوحة الإدارة.</p></div>`;
      return;
    }

    host.innerHTML = allRounds.map(r => renderRoundPanel(r, isAdmin)).join('');
    bindRoundHandlers();
  } catch (err) {
    showMessage('votingMessage', err.message, 'error');
  }
}

function renderRoundPanel(round, isAdmin) {
  const selectedSet = new Set(round.myVotes || []);
  const statusBadge = round.status === 'open'
    ? '<span class="status approved">تصويت مفتوح</span>'
    : round.status === 'closed'
      ? '<span class="status">مغلق — بانتظار الاعتماد</span>'
      : '<span class="status approved">تم التوزيع ✓</span>';

  const eligibleFamilies = allFamilies.filter(f => !round.campaign_id || !f.campaign_id || f.campaign_id === round.campaign_id);
  const canSeeTally = Boolean(round.canSeeTally);
  const tallyMap = new Map((round.tally || []).map(item => [item.family_id, item]));

  const liveChartRows = (round.tally || [])
    .filter(item => item.vote_count > 0)
    .map(item => `
      <div class="chart-row">
        <span>#${String(item.family_number).padStart(2, '0')} ${vEsc(item.full_name)}</span>
        <div class="chart-track"><div class="chart-bar" style="width:${Math.max(4, item.vote_pct)}%"></div></div>
        <strong>${item.vote_pct}% (${item.vote_count})</strong>
      </div>
    `).join('');

  const liveChartHtml = canSeeTally
    ? `<div class="voting-live-chart">
        <h3>الرسم البياني المباشر لنتائج التصويت (قبل الاعتماد)</h3>
        ${liveChartRows
          ? `<div class="monthly-chart">${liveChartRows}</div>`
          : '<p class="muted" style="margin:0">لم تُسجّل أصوات بعد في هذه الجولة. كن أول من يصوّت!</p>'}
      </div>`
    : `<div class="notice" style="margin-bottom:16px">
        🔒 <strong>التصويت سري ومحايد:</strong> ستظهر لك النسب المئوية والرسم البياني المباشر للأسر فور اعتماد تصويتك.
      </div>`;

  let bodyHtml = '';
  if (round.status === 'open') {
    bodyHtml = `
      ${liveChartHtml}
      <div class="voting-counter-bar">
        <span>اختر حتى <strong>${round.max_selections}</strong> أسر (بواقع <strong dir="ltr">${vMoney(round.per_family_minor, round.currency)}</strong> لكل أسرة):</span>
        <strong class="voting-pill-count" data-round-counter="${round.id}">المختار: ${selectedSet.size} / ${round.max_selections}</strong>
      </div>
      <div class="family-vote-grid" data-round-grid="${round.id}" data-max="${round.max_selections}">
        ${eligibleFamilies.map(f => {
          const checked = selectedSet.has(f.id);
          const num = String(f.family_number).padStart(2, '0');
          const stats = tallyMap.get(f.id) || { vote_count: 0, vote_pct: 0 };
          const lastAssist = f.last_assisted_at
            ? `آخر مساعدة: ${new Date(f.last_assisted_at + 'Z').toLocaleDateString('ar')}`
            : 'لم تستلم سابقًا';
          return `<label class="family-vote-card ${checked ? 'is-selected' : ''}">
            <input type="checkbox" value="${f.id}" ${checked ? 'checked' : ''}>
            <div class="family-vote-head">
              <span class="family-num-badge">${num}</span>
              <strong>${vEsc(f.full_name)}</strong>
            </div>
            <div class="family-vote-meta">
              ${f.region ? `<span>📍 ${vEsc(f.region)}</span>` : ''}
              ${f.members_count ? `<span>👨‍👩‍👧‍👦 ${f.members_count} أفراد</span>` : ''}
            </div>
            ${f.financial_status ? `<p class="muted"><small>المادي: ${vEsc(f.financial_status)}</small></p>` : ''}
            ${f.family_status ? `<p class="muted"><small>الأسري: ${vEsc(f.family_status)}</small></p>` : ''}
            ${f.health_status ? `<p class="muted"><small>الصحي: ${vEsc(f.health_status)}</small></p>` : ''}
            ${canSeeTally ? `<div class="family-vote-pct">
              <div class="campaign-meta">
                <small class="muted">نسبة التصويت</small>
                <strong>${stats.vote_pct}% (${stats.vote_count})</strong>
              </div>
              <div class="campaign-progress"><span style="width:${stats.vote_pct}%"></span></div>
            </div>` : ''}
            <small class="family-last-assist">${vEsc(lastAssist)}</small>
          </label>`;
        }).join('')}
      </div>
      <div class="form-actions">
        <button type="button" class="btn dark" data-submit-vote="${round.id}">اعتماد تصويتي</button>
        ${isAdmin ? `<button type="button" class="btn ghost" data-close-round="${round.id}">إغلاق التصويت وإظهار الترتيب النهائي</button>` : ''}
      </div>
    `;
  } else {
    const tallyRows = (round.tally || []).map((t, idx) => `
      <tr class="${idx < round.max_selections && t.vote_count > 0 ? 'winner-row' : ''}">
        <td><strong>#${String(t.family_number).padStart(2, '0')}</strong></td>
        <td>${vEsc(t.full_name)}</td>
        <td>${vEsc(t.region || '—')}</td>
        <td><strong>${t.vote_pct}%</strong> (${t.vote_count} صوت)</td>
        <td>${t.last_assisted_at ? new Date(t.last_assisted_at + 'Z').toLocaleDateString('ar') : '—'}</td>
      </tr>
    `).join('');

    bodyHtml = `
      ${liveChartHtml}
      <div class="table-wrap" style="margin-top:14px">
        <table>
          <thead>
            <tr>
              <th>الرقم</th>
              <th>الأسرة</th>
              <th>المنطقة</th>
              <th>النسبة والأصوات</th>
              <th>آخر مساعدة</th>
            </tr>
          </thead>
          <tbody>${tallyRows}</tbody>
        </table>
      </div>
      ${isAdmin && round.status === 'closed' ? `
        <div class="form-actions">
          <button type="button" class="btn dark" data-distribute-round="${round.id}">اعتماد التوزيع لأعلى ${round.max_selections} أسر وتحديث السجل</button>
        </div>
      ` : ''}
    `;
  }

  return `<section class="panel" style="margin-bottom:24px">
    <div class="section-header" style="margin-bottom:14px">
      <div>
        <div class="campaign-impact-title-row">
          <h2 style="margin:0">${vEsc(round.title)}</h2>
          ${statusBadge}
        </div>
        <p class="muted" style="margin:6px 0 0">
          الميزانية المتاحة: <strong dir="ltr">${vMoney(round.total_budget_minor, round.currency)}</strong>
          • حصة الأسرة: <strong dir="ltr">${vMoney(round.per_family_minor, round.currency)}</strong>
          • عدد المصوّتين حتى الآن: <strong>${round.voterCount}</strong>
        </p>
      </div>
    </div>
    ${bodyHtml}
  </section>`;
}

function bindRoundHandlers() {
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
        window.mbtToast(`الحد الأقصى للاختيار هو ${max} أسر فقط.`, 'error');
        return;
      }
      cb.closest('.family-vote-card')?.classList.toggle('is-selected', cb.checked);
      if (counter) counter.textContent = `المختار: ${checked.length} / ${max}`;
    });
  });

  document.querySelectorAll('[data-submit-vote]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const roundId = btn.dataset.submitVote;
      const grid = document.querySelector(`[data-round-grid="${roundId}"]`);
      const familyIds = [...grid.querySelectorAll('input[type="checkbox"]:checked')].map(i => Number(i.value));
      if (!familyIds.length) {
        showMessage('votingMessage', 'اختر أسرة واحدة على الأقل قبل اعتماد التصويت.', 'error');
        return;
      }
      try {
        await api(`/api/team/voting/rounds/${roundId}/vote`, {
          method: 'POST',
          body: JSON.stringify({ familyIds })
        });
        showMessage('votingMessage', `تم تسجيل تصويتك السري لـ ${familyIds.length} أسر بنجاح!`, 'success');
        loadVotingPortal();
      } catch (err) {
        showMessage('votingMessage', err.message, 'error');
      }
    });
  });

  document.querySelectorAll('[data-close-round]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const ok = await mbtModal.confirm({
        title: 'إغلاق جولة التصويت',
        message: 'بعد الإغلاق لن يتمكن الأعضاء من تعديل أصواتهم وستظهر النتائج للترتيب النهائي.'
      });
      if (!ok) return;
      try {
        await api(`/api/team/voting/rounds/${btn.dataset.closeRound}/close`, { method: 'PATCH' });
        showMessage('votingMessage', 'تم إغلاق التصويت وإظهار النتائج.', 'success');
        loadVotingPortal();
      } catch (err) {
        showMessage('votingMessage', err.message, 'error');
      }
    });
  });

  document.querySelectorAll('[data-distribute-round]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const ok = await mbtModal.confirm({
        title: 'اعتماد التوزيع الشهري',
        message: 'سيتم تسجيل التوزيع لأعلى الأسر أصواتًا وتحديث تاريخ آخر مساعدة وتحديث التقرير الشهري.'
      });
      if (!ok) return;
      try {
        await api(`/api/team/voting/rounds/${btn.dataset.distributeRound}/distribute`, {
          method: 'POST',
          body: JSON.stringify({})
        });
        showMessage('votingMessage', 'تم اعتماد التوزيع وتحديث سجل الأسر والتقرير الشهري بنجاح!', 'success');
        loadVotingPortal();
      } catch (err) {
        showMessage('votingMessage', err.message, 'error');
      }
    });
  });
}

document.addEventListener('DOMContentLoaded', () => {
  loadVotingPortal();
  document.getElementById('logout')?.addEventListener('click', async () => {
    await api('/api/auth/logout', { method: 'POST' });
    location.href = '/';
  });
});
