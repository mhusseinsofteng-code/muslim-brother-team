let currentReportData = null;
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

function formatFromTryMinor(tryMinor, targetCurrency, rates) {
  const tryVal = (Number(tryMinor) || 0) / 100;
  if (targetCurrency === 'USD') {
    const usd = tryVal / (rates.try_per_usd || 35.5);
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(usd);
  }
  if (targetCurrency === 'SYP') {
    const syp = Math.round(tryVal * (rates.syp_per_try || 370));
    return `${new Intl.NumberFormat('ar-SY').format(syp)} ل.س`;
  }
  return `${new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(tryVal)} ₺`;
}

function formatOriginalAmount(minor, currency) {
  const val = (Number(minor) || 0) / 100;
  if (currency === 'SYP') return `${new Intl.NumberFormat('ar-SY').format(Math.round(val))} ل.س`;
  if (currency === 'TRY') return `${new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 }).format(val)} ₺`;
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(val);
}

function buildWhatsappText(data, currency) {
  const { cycle, summary, rates, members } = data;
  const f = (minor) => formatFromTryMinor(minor, currency, rates);
  const paidNames = members.filter(m => m.paid).map(m => `✅ ${m.full_name}`);
  const unpaidNames = members.filter(m => !m.paid).map(m => `⏳ ${m.full_name}`);

  return [
    `🌿 *التقرير الشهري — فريق المسلم أخو المسلم*`,
    `📅 *${cycle.title}* (${cycle.month_key})`,
    cycle.collection_date ? `🗓️ تاريخ الجمع: ${cycle.collection_date}` : '',
    ``,
    `📊 *ملخص الصندوق:*`,
    `• الرصيد المرحّل من الشهر السابق: ${f(summary.carryoverInTryMinor)}`,
    `• المحصّل هذا الشهر: ${f(summary.collectedTryMinor)}`,
    `• الإجمالي المتاح: ${f(summary.totalAvailableTryMinor)}`,
    `• المُرسل للأسر: ${f(summary.distributedTryMinor)}`,
    `• المتبقي للشهر القادم: ${f(summary.remainingTryMinor)}`,
    ``,
    `👥 *نسبة مشاركة الفريق:* ${summary.paidCount} من ${summary.totalMembers} عضوًا (*${summary.participationPct}%*)`,
    ``,
    paidNames.length ? `*المساهمون هذا الشهر (${paidNames.length}):*\n${paidNames.join('\n')}` : '',
    unpaidNames.length ? `\n*لم يتم التسجيل بعد (${unpaidNames.length}):*\n${unpaidNames.join('\n')}` : '',
    ``,
    `🔒 _ملاحظة: لا تُعرض المبالغ الفردية حفاظًا على خصوصية الأعضاء._`,
    `🗳️ رابط التصويت والتقرير: ${location.origin}/voting.html`
  ].filter(Boolean).join('\n');
}

function renderReport() {
  if (!currentReportData) return;
  const { cycle, summary, rates, canSeeAmounts, members, distributions } = currentReportData;
  const isSupervisor = currentUserRoles.includes('admin') || currentUserRoles.includes('supervisor');
  const currency = document.getElementById('displayCurrency').value || cycle.report_currency || 'TRY';
  const hideToggle = document.getElementById('hideAmountsToggle');
  const showAmounts = canSeeAmounts && !(hideToggle && hideToggle.checked);

  document.getElementById('reportTitle').textContent = cycle.title;
  document.getElementById('reportMeta').textContent =
    `الدورة: ${cycle.month_key}` + (cycle.collection_date ? `  •  تاريخ الجمع: ${cycle.collection_date}` : '');
  const sourceLabel = rates.source === 'live' ? 'مباشر' : 'يدوي';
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

  document.getElementById('participationHeadline').textContent = `نسبة مساهمة الأعضاء: ${summary.participationPct}%`;
  document.getElementById('participationCounts').textContent = `${summary.paidCount} / ${summary.totalMembers} عضوًا`;
  document.getElementById('participationBar').style.width = `${summary.participationPct}%`;

  document.querySelectorAll('.amount-col').forEach(th => { th.hidden = !showAmounts; });
  document.querySelectorAll('.admin-col').forEach(th => { th.hidden = !isSupervisor; });

  const paidList = members.filter(m => m.paid);
  const waitingList = members.filter(m => !m.paid);

  document.getElementById('paidListBadge').textContent = `${paidList.length}`;
  document.getElementById('waitingListBadge').textContent = `${waitingList.length}`;

  const branchLabel = (b) => (b === 'syria' ? 'سوريا' : 'تركيا');

  const paidBody = document.getElementById('paidMembersBody');
  paidBody.innerHTML = paidList.length
    ? paidList.map(m => {
        const amountCell = showAmounts ? `<td dir="ltr">${formatOriginalAmount(m.amount_minor, m.currency)}</td>` : '';
        const adminCell = isSupervisor
          ? `<td class="no-print" style="white-space:nowrap">
              <button type="button" class="btn small ghost" data-record-member="${m.id}" data-member-name="${repEscape(m.full_name)}" data-branch="${m.branch}">تعديل</button>
              <button type="button" class="btn small danger" data-clear-member="${m.id}">حذف</button>
            </td>`
          : '';
        return `<tr>
          <td><strong>✅ ${repEscape(m.full_name)}</strong>${m.is_me ? ' <small class="muted">(أنت)</small>' : ''}</td>
          <td><small class="campaign-donors-pill">${branchLabel(m.branch)}</small></td>
          ${amountCell}
          ${adminCell}
        </tr>`;
      }).join('')
    : `<tr><td colspan="4" class="muted">لم تُسجّل مساهمات معتمدة بعد في هذا الشهر.</td></tr>`;

  const waitingBody = document.getElementById('waitingMembersBody');
  waitingBody.innerHTML = waitingList.length
    ? waitingList.map(m => {
        const amountCell = showAmounts
          ? `<td dir="ltr">${m.pending ? formatOriginalAmount(m.amount_minor, m.currency) : '—'}</td>`
          : '';
        const adminCell = isSupervisor
          ? `<td class="no-print" style="white-space:nowrap">
              ${m.pending ? `<button type="button" class="btn small dark" data-approve-member="${m.id}">قبول ✓</button>` : ''}
              <button type="button" class="btn small ${m.pending ? 'ghost' : 'dark'}" data-record-member="${m.id}" data-member-name="${repEscape(m.full_name)}" data-branch="${m.branch}">
                ${m.pending ? 'تعديل' : 'تسجيل دفع'}
              </button>
              ${m.pending ? `<button type="button" class="btn small danger" data-clear-member="${m.id}">حذف</button>` : ''}
            </td>`
          : '';
        return `<tr>
          <td><strong>${repEscape(m.full_name)}</strong>${m.is_me ? ' <small class="muted">(أنت)</small>' : ''}</td>
          <td>
            <small class="campaign-donors-pill">${branchLabel(m.branch)}</small>
            ${m.pending ? '<span class="status" style="margin-inline-start:4px">بانتظار القبول</span>' : ''}
          </td>
          ${amountCell}
          ${adminCell}
        </tr>`;
      }).join('')
    : `<tr><td colspan="4" class="muted">ما شاء الله! ساهم جميع الأعضاء هذا الشهر 🎉</td></tr>`;

  const distSec = document.getElementById('distributionsSection');
  const distList = document.getElementById('distributionsList');
  if (distributions && distributions.length) {
    distSec.hidden = false;
    distList.innerHTML = distributions.map(d => `
      <span class="donor-badge">
        <strong>#${String(d.family_number).padStart(2, '0')}</strong>
        <span>${repEscape(d.full_name)}</span>
        <small dir="ltr">(${formatOriginalAmount(d.amount_minor, d.currency)})</small>
      </span>
    `).join('');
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
    const select = document.getElementById('cycleSelect');
    if (!cycles.length) {
      select.innerHTML = '<option value="">لا توجد دورات شهرية بعد</option>';
      showMessage('reportMessage', 'أنشئ دورة شهرية من لوحة الإدارة أولاً لعرض التقرير.', 'error');
      return;
    }

    select.innerHTML = cycles.map(c =>
      `<option value="${c.id}">${repEscape(c.title)} (${repEscape(c.month_key)})</option>`
    ).join('');

    await loadCycleReport(cycles[0].id);

    select.addEventListener('change', () => loadCycleReport(select.value));
    document.getElementById('displayCurrency').addEventListener('change', renderReport);
    document.getElementById('hideAmountsToggle')?.addEventListener('change', renderReport);

    document.getElementById('printPdfBtn').addEventListener('click', () => window.print());
    document.getElementById('editDistributedBtn')?.addEventListener('click', async () => {
      if (!currentReportData) return;
      const curTry = (Number(currentReportData.summary.distributedTryMinor || 0) / 100).toFixed(2);
      const raw = await mbtModal.prompt({
        title: 'تحديث المبلغ المُرسل للأسر (TRY)',
        message: 'أدخل إجمالي المبلغ الذي تم إرساله للأسر في هذا الشهر بالليرة التركية (TRY):',
        value: curTry,
        inputMode: 'decimal'
      });
      if (raw === null) return;
      const val = Number(raw.replace(',', '.'));
      if (!Number.isFinite(val) || val < 0) {
        showMessage('reportMessage', 'أدخل مبلغًا صحيحًا (0 أو أكثر).', 'error');
        return;
      }
      try {
        await api(`/api/team/cycles/${select.value}`, {
          method: 'PATCH',
          body: JSON.stringify({ distributedTry: val })
        });
        showMessage('reportMessage', 'تم تحديث المبلغ المُرسل وحساب المتبقي للشهر القادم.', 'success');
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
        window.mbtToast('تم نسخ رسالة الواتساب الجاهزة بنجاح!', 'success');
      } catch {
        window.mbtToast('تعذر النسخ التلقائي — استخدم زر فتح في واتساب.', 'error');
      }
    });

    document.getElementById('myContributionBtn')?.addEventListener('click', async () => {
      const raw = await mbtModal.prompt({
        title: 'إرسال مساهمتك لهذا الشهر',
        message: 'أدخل المبلغ الذي دفعته مع العملة (مثال: 500 TRY أو 100000 SYP أو 20 USD) ليتم إرساله لقبول المشرف:',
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
        showMessage('reportMessage', 'أدخل مبلغًا صحيحًا أكبر من الصفر.', 'error');
        return;
      }
      try {
        await api(`/api/team/cycles/${select.value}/my-contribution`, {
          method: 'POST',
          body: JSON.stringify({ amount, currency })
        });
        showMessage('reportMessage', 'تم إرسال مساهمتك وهي الآن بانتظار قبول المشرف.', 'success');
        await loadCycleReport(select.value);
      } catch (err) {
        showMessage('reportMessage', err.message, 'error');
      }
    });

    // Supervisor/Admin inline payment approval, recording & deletion
    document.getElementById('pdfSheet').addEventListener('click', async (e) => {
      const approveBtn = e.target.closest('[data-approve-member]');
      if (approveBtn) {
        try {
          await api(`/api/team/cycles/${select.value}/contributions/${approveBtn.dataset.approveMember}/approve`, { method: 'PATCH' });
          showMessage('reportMessage', 'تم قبول المساهمة واحتسابها في التقرير الشهري.', 'success');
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
          title: `تسجيل مساهمة: ${recBtn.dataset.memberName}`,
          message: `أدخل المبلغ (${defaultCurrency}) — أو اكتب العملة بعد الرقم مثل: 500 TRY أو 100000 SYP أو 50 USD`,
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
          showMessage('reportMessage', 'أدخل مبلغًا صحيحًا أكبر من الصفر.', 'error');
          return;
        }
        try {
          await api(`/api/team/cycles/${select.value}/contributions`, {
            method: 'POST',
            body: JSON.stringify({ memberId: Number(recBtn.dataset.recordMember), amount, currency })
          });
          showMessage('reportMessage', 'تم تسجيل المساهمة وتحديث التقرير تلقائيًا.', 'success');
          await loadCycleReport(select.value);
        } catch (err) {
          showMessage('reportMessage', err.message, 'error');
        }
        return;
      }

      const clearBtn = e.target.closest('[data-clear-member]');
      if (clearBtn) {
        const ok = await mbtModal.confirm({
          title: 'إلغاء تسجيل الدفع',
          message: 'هل تريد إزالة تسجيل مساهمة هذا العضو في هذه الدورة؟',
          danger: true
        });
        if (!ok) return;
        try {
          await api(`/api/team/cycles/${select.value}/contributions/${clearBtn.dataset.clearMember}`, { method: 'DELETE' });
          showMessage('reportMessage', 'تم إلغاء التسجيل.', 'success');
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

document.addEventListener('DOMContentLoaded', () => {
  initMonthlyReport();
  document.getElementById('logout')?.addEventListener('click', async () => {
    await api('/api/auth/logout', { method: 'POST' });
    location.href = '/';
  });
});
