/**
 * Native Vanilla JS Web Components & UI Primitives (zero external frameworks):
 *  - Shared window.getSessionUser() (defined here so <mbt-header> always detects active login!)
 *  - Subtle Web Audio API sound engine (window.mbtSound) with mute toggle
 *  - <mbt-header active="..." mode="public|auth|dashboard">
 *  - <mbt-footer active="...">
 *  - window.mbtModal (accessible confirm & prompt dialogs)
 *  - window.mbtToast (accessible floating toast notifications)
 */

(function () {
  // Single shared session check across header, impact page, campaigns, and auth pages.
  let _sessionPromise = null;
  window.getSessionUser = function (forceRefresh = false) {
    if (!_sessionPromise || forceRefresh) {
      _sessionPromise = fetch('/api/auth/me', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' }
      })
        .then(r => (r.ok ? r.json() : null))
        .then(d => d?.user || null)
        .catch(() => null);
    }
    return _sessionPromise;
  };

  // =========================================================================
  // Subtle Web Audio API Sound Engine (zero audio files, respectful & toggleable)
  // =========================================================================
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  let audioCtx = null;
  let welcomePlayed = false;

  function isSoundEnabled() {
    return localStorage.getItem('mbt-sound') !== 'off';
  }

  function ensureAudioCtx() {
    if (!AudioCtx || !isSoundEnabled()) return null;
    if (!audioCtx) {
      try {
        audioCtx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, duration, startOffset = 0, gainPeak = 0.045, type = 'sine') {
    const ctx = ensureAudioCtx();
    if (!ctx || ctx.state !== 'running') return false;
    try {
      const now = ctx.currentTime + startOffset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
      return true;
    } catch {
      return false;
    }
  }

  window.mbtSound = {
    isEnabled: isSoundEnabled,
    setEnabled(enabled) {
      localStorage.setItem('mbt-sound', enabled ? 'on' : 'off');
      const btn = document.getElementById('soundToggle');
      if (btn) {
        btn.setAttribute('aria-pressed', String(enabled));
        btn.classList.toggle('is-muted', !enabled);
      }
      if (enabled) this.play('click');
    },
    play(kind = 'click') {
      if (!isSoundEnabled()) return false;
      if (kind === 'welcome') {
        const ok = playTone(523.25, 0.24, 0, 0.035, 'sine');
        if (ok) {
          playTone(659.25, 0.26, 0.09, 0.035, 'sine');
          playTone(783.99, 0.34, 0.18, 0.03, 'sine');
        }
        return ok;
      }
      if (kind === 'success') {
        playTone(587.33, 0.16, 0, 0.04, 'sine');
        return playTone(880, 0.26, 0.08, 0.04, 'sine');
      }
      if (kind === 'error') {
        return playTone(220, 0.22, 0, 0.04, 'triangle');
      }
      return playTone(640, 0.06, 0, 0.022, 'sine');
    }
  };

  function tryWelcomeChime() {
    if (welcomePlayed || !isSoundEnabled()) return;
    const ctx = ensureAudioCtx();
    if (ctx && ctx.state === 'running') {
      welcomePlayed = true;
      window.mbtSound.play('welcome');
    }
  }

  // Attempt welcome chime on load; if browser autoplay policy suspends AudioContext,
  // play gracefully on the very first user gesture.
  window.addEventListener('load', () => {
    setTimeout(tryWelcomeChime, 180);
  });

  const unlockOnce = () => {
    if (!welcomePlayed && isSoundEnabled()) {
      const ctx = ensureAudioCtx();
      if (ctx) {
        ctx.resume().then(() => {
          if (!welcomePlayed) {
            welcomePlayed = true;
            window.mbtSound.play('welcome');
          }
        }).catch(() => {});
      }
    }
    document.removeEventListener('pointerdown', unlockOnce);
    document.removeEventListener('keydown', unlockOnce);
  };
  document.addEventListener('pointerdown', unlockOnce, { passive: true });
  document.addEventListener('keydown', unlockOnce, { passive: true });

  // Soft tactile click sound for primary buttons & filter pills
  document.addEventListener('click', (e) => {
    if (e.target.closest('.btn, .amount-chip, .filter-pill, .lang, .theme-toggle')) {
      window.mbtSound.play('click');
    }
  });

  // =========================================================================
  // <mbt-header> & <mbt-footer> Web Components
  // =========================================================================
  const NAV_ITEMS = [
    { id: 'home', href: '/', key: 'home', fallback: 'الرئيسية' },
    { id: 'campaigns', href: '/campaigns.html', key: 'campaigns', fallback: 'الحملات' },
    { id: 'impact', href: '/impact.html', key: 'impact', fallback: 'أثرنا' },
    { id: 'about', href: '/about.html', key: 'about', fallback: 'من نحن' },
    { id: 'contact', href: '/contact.html', key: 'contact', fallback: 'تواصل معنا' }
  ];

  class MbtHeader extends HTMLElement {
    connectedCallback() {
      const active = this.getAttribute('active') || '';
      const mode = this.getAttribute('mode') || 'public';

      const navLinksHtml = NAV_ITEMS.map(item => {
        const current = item.id === active ? ' aria-current="page"' : '';
        return `<a href="${item.href}" data-i18n="${item.key}"${current}>${item.fallback}</a>`;
      }).join('');

      let authActionHtml = '';
      if (mode === 'dashboard') {
        authActionHtml = `
          <a class="btn small secondary" href="/profile.html" data-i18n="myProfile">ملفي الشخصي</a>
          <button type="button" id="logout" class="nav-logout" data-i18n="logout">تسجيل الخروج</button>
        `;
      } else if (mode === 'public') {
        authActionHtml = `<a class="btn small secondary" id="navAuthPrimary" href="/login.html" data-i18n="login">تسجيل الدخول</a>`;
      }

      const soundOn = isSoundEnabled();

      this.innerHTML = `
        <a class="skip-link" href="#main-content" data-i18n="skipToContent">انتقل إلى المحتوى الرئيسي</a>
        <header class="topbar">
          <div class="container nav">
            <a class="brand" href="/">
              <img class="brand-emblem" src="/images/team-logo.webp" data-i18n-alt="brandLogoAlt" alt="شعار فريق المسلم أخو المسلم" width="46" height="46">
              <span data-i18n="brand">فريق المسلم أخو المسلم</span>
            </a>

            <nav class="navlinks" id="navMenu" data-i18n-aria="navMainAria" aria-label="التنقل الرئيسي">
              ${navLinksHtml}
            </nav>

            <div class="nav-actions">
              <div class="nav-session-slot" id="navSessionSlot">${authActionHtml}</div>
              <button type="button" id="soundToggle" class="theme-toggle${soundOn ? '' : ' is-muted'}" data-i18n-aria="toggleSound" aria-label="تفعيل أو كتم الصوت" aria-pressed="${soundOn}">
                <svg class="icon-sound-on" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>
                <svg class="icon-sound-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>
              </button>
              <button type="button" id="themeToggle" class="theme-toggle" data-i18n-aria="toggleTheme" aria-label="تبديل المظهر" aria-pressed="false">
                <svg class="icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>
                <svg class="icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>
              </button>
              <div class="lang-group" role="group" aria-label="Language">
                <button type="button" class="lang" data-language="ar">عربي</button>
                <button type="button" class="lang" data-language="tr">TR</button>
                <button type="button" class="lang" data-language="en">EN</button>
              </div>
              <button type="button" id="navToggle" class="nav-toggle" aria-expanded="false" aria-controls="navMenu" data-i18n-aria="menu" aria-label="القائمة">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                  <line x1="4" y1="6" x2="20" y2="6"/>
                  <line x1="4" y1="12" x2="20" y2="12"/>
                  <line x1="4" y1="18" x2="20" y2="18"/>
                </svg>
              </button>
            </div>
          </div>
        </header>
      `;

      const soundBtn = this.querySelector('#soundToggle');
      if (soundBtn) {
        soundBtn.addEventListener('click', () => {
          window.mbtSound.setEnabled(!isSoundEnabled());
        });
      }

      if (mode === 'public' || mode === 'dashboard') {
        this.hydrateSessionActions(mode);
      }
    }

    async hydrateSessionActions(mode = 'public') {
      try {
        const user = await window.getSessionUser();
        if (!user) return;

        const roles = (user.roles || '').split(',');
        const isAdmin = roles.includes('admin');
        const isStaff = isAdmin || roles.includes('supervisor') || roles.includes('team_member');
        const portalHref = isAdmin ? '/admin.html' : '/donor.html';
        const slot = this.querySelector('#navSessionSlot');
        if (!slot) return;

        const labelProfile = typeof t === 'function' ? t('myProfile') : 'ملفي';
        const labelPortal = typeof t === 'function' ? t('myPortal') : 'لوحتي';
        const labelLogout = typeof t === 'function' ? t('logout') : 'تسجيل الخروج';
        const firstName = String(user.full_name || '').trim().split(/\s+/)[0] || labelProfile;

        slot.innerHTML = `
          <div class="user-menu" id="userMenu">
            <button type="button" class="btn small user-menu-trigger" id="userMenuBtn" aria-expanded="false" aria-haspopup="menu">
              <span class="user-menu-name">${firstName}</span>
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
            </button>
            <div class="user-menu-dropdown" id="userMenuDropdown" role="menu" hidden>
              <a role="menuitem" href="${portalHref}" data-i18n="myPortal">${labelPortal}</a>
              ${isStaff ? `<a role="menuitem" href="/voting.html">بوابة التصويت</a>` : ''}
              ${isStaff ? `<a role="menuitem" href="/monthly-report.html">التقرير الشهري (PDF)</a>` : ''}
              <a role="menuitem" href="/profile.html" data-i18n="myProfile">${labelProfile}</a>
              <hr class="user-menu-divider">
              <button type="button" role="menuitem" class="user-menu-logout" id="${mode === 'dashboard' ? 'logout' : 'navPublicLogout'}" data-i18n="logout">${labelLogout}</button>
            </div>
          </div>
        `;

        const trigger = slot.querySelector('#userMenuBtn');
        const dropdown = slot.querySelector('#userMenuDropdown');
        if (trigger && dropdown) {
          const closeMenu = () => {
            dropdown.hidden = true;
            trigger.setAttribute('aria-expanded', 'false');
          };
          trigger.addEventListener('click', (e) => {
            e.stopPropagation();
            const open = dropdown.hidden;
            dropdown.hidden = !open;
            trigger.setAttribute('aria-expanded', String(open));
          });
          document.addEventListener('click', (e) => {
            if (!slot.contains(e.target)) closeMenu();
          });
          document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') closeMenu();
          });
        }

        // Also update any Hero/CTA login links on the page to point directly to the portal!
        document.querySelectorAll('a[href="/login.html"][data-i18n="enter"]').forEach(link => {
          link.href = portalHref;
          link.textContent = labelPortal;
          link.dataset.i18n = 'myPortal';
        });

        const logoutBtn = slot.querySelector('.user-menu-logout');
        if (logoutBtn) {
          logoutBtn.addEventListener('click', async () => {
            await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
            location.href = '/';
          });
        }
      } catch {
        // Guest visitor: keep default Login button.
      }
    }
  }

  class MbtFooter extends HTMLElement {
    connectedCallback() {
      const active = this.getAttribute('active') || '';
      const navLinksHtml = NAV_ITEMS.map(item => {
        const current = item.id === active ? ' aria-current="page"' : '';
        return `<a href="${item.href}" data-i18n="${item.key}"${current}>${item.fallback}</a>`;
      }).join('');

      this.innerHTML = `
        <footer class="footer">
          <div class="container footer-grid">
            <div>
              <a class="brand footer-brand" href="/">
                <img class="brand-emblem" src="/images/team-logo.webp" data-i18n-alt="brandLogoAlt" alt="شعار الفريق" width="46" height="46">
                <span data-i18n="brand">فريق المسلم أخو المسلم</span>
              </a>
              <p data-i18n="footerNote">نعمل بروح التكافل، ونؤمن أن العطاء مسؤولية وأمانة.</p>
            </div>
            <div>
              <h3 data-i18n="quickLinks">روابط سريعة</h3>
              ${navLinksHtml}
            </div>
            <div>
              <h3 data-i18n="contactTitle">معلومات التواصل</h3>
              <a href="/privacy.html" data-i18n="privacyTitle"${active === 'privacy' ? ' aria-current="page"' : ''}>سياسة الخصوصية</a>
              <a href="/faq.html" data-i18n="faqTitle"${active === 'faq' ? ' aria-current="page"' : ''}>الأسئلة الشائعة</a>
              <a href="/contact.html" data-i18n="contactFormTitle">أرسل لنا رسالة</a>
            </div>
          </div>
          <div class="container footer-bottom" data-i18n="footer">فريق المسلم أخو المسلم — منصة تنظيمية لخدمة العمل الخيري</div>
        </footer>
      `;
    }
  }

  if (!customElements.get('mbt-header')) {
    customElements.define('mbt-header', MbtHeader);
  }
  if (!customElements.get('mbt-footer')) {
    customElements.define('mbt-footer', MbtFooter);
  }

  // Accessible Toast Notification System
  function getToastStack() {
    let stack = document.getElementById('mbtToastStack');
    if (!stack) {
      stack = document.createElement('div');
      stack.id = 'mbtToastStack';
      stack.className = 'mbt-toast-stack';
      stack.setAttribute('aria-live', 'polite');
      stack.setAttribute('aria-atomic', 'false');
      document.body.appendChild(stack);
    }
    return stack;
  }

  window.mbtToast = function (message, type = 'success') {
    if (!message) return;
    const stack = getToastStack();
    const toast = document.createElement('div');
    toast.className = `mbt-toast ${type}`;
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
    toast.textContent = message;
    stack.appendChild(toast);

    const ttl = type === 'error' ? 5500 : 3800;
    setTimeout(() => {
      toast.classList.add('is-leaving');
      setTimeout(() => toast.remove(), 220);
    }, ttl);
  };

  // Accessible Custom Modal Dialog (Confirm & Prompt)
  function openModal({ title, message, input = null, confirmText, cancelText, danger = false }) {
    return new Promise((resolve) => {
      const previousFocus = document.activeElement;
      const backdrop = document.createElement('div');
      backdrop.className = 'mbt-modal-backdrop';

      const dialog = document.createElement('div');
      dialog.className = 'mbt-modal';
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('aria-labelledby', 'mbtModalTitle');

      const heading = document.createElement('h3');
      heading.id = 'mbtModalTitle';
      heading.textContent = title || '';

      const body = document.createElement('p');
      body.className = 'muted';
      body.textContent = message || '';

      const form = document.createElement('form');
      form.append(heading, body);

      let inputEl = null;
      if (input) {
        if (input.label) {
          const lbl = document.createElement('label');
          lbl.htmlFor = 'mbtModalInput';
          lbl.textContent = input.label;
          form.appendChild(lbl);
        }
        inputEl = document.createElement('input');
        inputEl.id = 'mbtModalInput';
        inputEl.type = input.type || 'text';
        inputEl.placeholder = input.placeholder || '';
        inputEl.value = input.value || '';
        if (input.inputMode) inputEl.inputMode = input.inputMode;
        inputEl.required = true;
        form.appendChild(inputEl);
      }

      const actions = document.createElement('div');
      actions.className = 'mbt-modal-actions';

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'btn ghost small';
      cancelBtn.textContent = cancelText || (typeof t === 'function' ? t('campaignCancel') : 'إلغاء');

      const confirmBtn = document.createElement('button');
      confirmBtn.type = 'submit';
      confirmBtn.className = `btn small ${danger ? 'danger' : 'dark'}`;
      confirmBtn.textContent = confirmText || (typeof t === 'function' ? t('confirm') : 'تأكيد');

      actions.append(cancelBtn, confirmBtn);
      form.appendChild(actions);
      dialog.appendChild(form);
      backdrop.appendChild(dialog);
      document.body.appendChild(backdrop);

      const close = (result) => {
        document.removeEventListener('keydown', onKeyDown);
        backdrop.remove();
        if (previousFocus && typeof previousFocus.focus === 'function') {
          previousFocus.focus();
        }
        resolve(result);
      };

      const onKeyDown = (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          close(input ? null : false);
        }
      };

      document.addEventListener('keydown', onKeyDown);
      cancelBtn.addEventListener('click', () => close(input ? null : false));
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) close(input ? null : false);
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        close(input ? inputEl.value : true);
      });

      setTimeout(() => {
        (inputEl || confirmBtn).focus();
      }, 20);
    });
  }

  window.mbtModal = {
    confirm(options) {
      return openModal({ ...options, input: null });
    },
    prompt(options) {
      return openModal({
        ...options,
        input: {
          label: options.label || '',
          placeholder: options.placeholder || '',
          value: options.value || '',
          inputMode: options.inputMode || 'decimal'
        }
      });
    }
  };
})();
