const translations = window.MBT_TRANSLATIONS;

function t(key) {
    const lang = localStorage.getItem('mbt-language') || 'ar';
    return translations[lang]?.[key] ?? translations.ar[key] ?? key;
}

function tFmt(key, vars = {}) {
    let text = t(key);
    for (const [k, v] of Object.entries(vars)) {
        text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v ?? ''));
    }
    return text;
}

function localizeField(record, fieldName, fallback = '') {
    if (!record) return fallback;
    const lang = localStorage.getItem('mbt-language') || 'ar';
    const localized = record.i18n?.[lang]?.[fieldName];
    if (typeof localized === 'string' && localized.trim()) return localized;
    const raw = record[fieldName];
    if (typeof raw === 'string' && raw.trim()) return raw;
    return fallback;
}
window.tFmt = tFmt;
window.localizeField = localizeField;

if (typeof window.getSessionUser !== 'function') {
    let _sessionUserPromise = null;
    window.getSessionUser = function () {
        if (!_sessionUserPromise) {
            _sessionUserPromise = fetch('/api/auth/me', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
                .then(r => (r.ok ? r.json() : null))
                .then(d => d?.user || null)
                .catch(() => null);
        }
        return _sessionUserPromise;
    };
}

function setLanguage(lang, { notify = true } = {}) {
    const dict = translations[lang] || translations.ar;
    const isRtl = lang === 'ar';

    document.documentElement.lang = lang;
    document.documentElement.dir = isRtl ? 'rtl' : 'ltr';
    if (document.body) {
        document.body.dir = isRtl ? 'rtl' : 'ltr';
    }

    document.querySelectorAll('input[type="date"]').forEach(input => {
        input.lang = lang;
    });

    document.querySelectorAll('[data-i18n]').forEach(el => {
        const key = el.dataset.i18n;
        if (dict[key] !== undefined) {
            el.textContent = dict[key];
        }
    });

    document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
        const key = el.dataset.i18nPlaceholder;
        if (dict[key] !== undefined) {
            el.placeholder = dict[key];
        }
    });

    document.querySelectorAll('[data-i18n-aria]').forEach(el => {
        const key = el.dataset.i18nAria;
        if (dict[key] !== undefined) {
            el.setAttribute('aria-label', dict[key]);
        }
    });

    document.querySelectorAll('[data-i18n-alt]').forEach(el => {
        const key = el.dataset.i18nAlt;
        if (dict[key] !== undefined) {
            el.setAttribute('alt', dict[key]);
        }
    });

    localStorage.setItem('mbt-language', lang);

    document.querySelectorAll('[data-language]').forEach(btn => {
        const active = btn.dataset.language === lang;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', String(active));
    });

    const pageTitleEl = document.querySelector('[data-page-title]');
    if (pageTitleEl) {
        const mapped = dict[pageTitleEl.dataset.pageTitle];
        if (mapped) {
            document.title = `${mapped} — ${dict.brand || ''}`.trim();
        }
    }

    const scrollTopBtn = document.getElementById('scrollTopBtn');
    if (scrollTopBtn && dict.backToTop) {
        scrollTopBtn.setAttribute('aria-label', dict.backToTop);
    }

    if (notify) {
        document.dispatchEvent(new CustomEvent('mbt:languageChanged', { detail: { language: lang } }));
    }
}

function initMobileNav() {
    const toggle = document.getElementById('navToggle');
    const navBar = document.querySelector('.topbar');
    if (!toggle || !navBar) return;

    const closeNav = () => {
        navBar.classList.remove('nav-open');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.setAttribute('aria-label', t('menu'));
    };

    toggle.addEventListener('click', () => {
        const isOpen = navBar.classList.toggle('nav-open');
        toggle.setAttribute('aria-expanded', String(isOpen));
        toggle.setAttribute('aria-label', t(isOpen ? 'closeMenu' : 'menu'));
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && navBar.classList.contains('nav-open')) {
            closeNav();
            toggle.focus();
        }
    });

    document.addEventListener('click', (e) => {
        if (navBar.classList.contains('nav-open') && !navBar.contains(e.target)) {
            closeNav();
        }
    });

    navBar.querySelectorAll('.navlinks a').forEach(link => {
        link.addEventListener('click', closeNav);
    });
}

function initPasswordToggle() {
    const toggle = document.getElementById('togglePassword');
    const field = document.getElementById('password');
    if (!toggle || !field) return;

    toggle.setAttribute('aria-pressed', 'false');
    toggle.addEventListener('click', () => {
        const visible = field.type === 'password';
        field.type = visible ? 'text' : 'password';
        toggle.textContent = t(visible ? 'hidePassword' : 'showPassword');
        toggle.setAttribute('aria-pressed', String(visible));
    });
}

function setSubmitting(form, isLoading) {
    if (!form) return;
    const submitBtn = form.querySelector('button[type="submit"], button:not([type])');
    if (!submitBtn) return;

    if (isLoading) {
        if (!submitBtn.dataset.originalText) {
            submitBtn.dataset.originalText = submitBtn.textContent;
        }
        submitBtn.disabled = true;
        submitBtn.setAttribute('aria-busy', 'true');
        submitBtn.classList.add('is-loading');
        submitBtn.textContent = t('submitting');
    } else {
        submitBtn.disabled = false;
        submitBtn.removeAttribute('aria-busy');
        submitBtn.classList.remove('is-loading');
        if (submitBtn.dataset.originalText) {
            submitBtn.textContent = submitBtn.dataset.originalText;
            delete submitBtn.dataset.originalText;
        }
    }
}

function initTheme() {
    const saved = localStorage.getItem('mbt-theme');
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const theme = saved || (prefersDark ? 'dark' : 'light');
    applyTheme(theme);

    const btn = document.getElementById('themeToggle');
    if (btn) {
        btn.addEventListener('click', () => {
            const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
            localStorage.setItem('mbt-theme', next);
            applyTheme(next);
        });
    }
}

function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    const btn = document.getElementById('themeToggle');
    if (btn) {
        btn.setAttribute('aria-pressed', String(theme === 'dark'));
    }
}

function initScrollEffects() {
    const topbar = document.querySelector('.topbar');
    let scrollTopBtn = document.getElementById('scrollTopBtn');
    if (!scrollTopBtn) {
        scrollTopBtn = document.createElement('button');
        scrollTopBtn.id = 'scrollTopBtn';
        scrollTopBtn.type = 'button';
        scrollTopBtn.className = 'scroll-top-btn';
        scrollTopBtn.setAttribute('aria-label', t('backToTop'));
        scrollTopBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m18 15-6-6-6 6"/></svg>';
        scrollTopBtn.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
        document.body.appendChild(scrollTopBtn);
    }

    const onScroll = () => {
        const y = window.scrollY || 0;
        if (topbar) topbar.classList.toggle('is-scrolled', y > 16);
        scrollTopBtn.classList.toggle('is-visible', y > 420);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    // Progressive scroll reveal (respects prefers-reduced-motion)
    const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const targets = document.querySelectorAll('[data-reveal]');
    if (!targets.length) return;
    if (reduceMotion || !('IntersectionObserver' in window)) {
        targets.forEach(el => el.classList.add('is-revealed'));
        return;
    }
    const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.classList.add('is-revealed');
                observer.unobserve(entry.target);
            }
        });
    }, { threshold: 0.12 });
    targets.forEach(el => observer.observe(el));
}

function animateCounter(el, targetValue, formatter) {
    if (!el) return;
    const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion || !Number.isFinite(targetValue) || targetValue === 0) {
        el.textContent = formatter(targetValue);
        return;
    }
    const duration = 680;
    const start = performance.now();
    const step = (now) => {
        const progress = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        el.textContent = formatter(targetValue * eased);
        if (progress < 1) {
            requestAnimationFrame(step);
        } else {
            el.textContent = formatter(targetValue);
        }
    };
    requestAnimationFrame(step);
}

document.addEventListener('DOMContentLoaded', () => {
    initTheme();
    const lang = localStorage.getItem('mbt-language') || 'ar';
    setLanguage(lang, { notify: false });
    initPasswordToggle();
    initMobileNav();
    initScrollEffects();

    document.querySelectorAll('[data-language]').forEach(btn => {
        btn.addEventListener('click', () => {
            setLanguage(btn.dataset.language, { notify: true });
        });
    });

    // Global keyboard shortcut: press "/" outside inputs to focus the page's search box
    document.addEventListener('keydown', (e) => {
        if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
        const tag = (document.activeElement?.tagName || '').toLowerCase();
        if (['input', 'textarea', 'select'].includes(tag)) return;
        const search = document.querySelector('input[type="search"]');
        if (search) {
            e.preventDefault();
            search.focus();
        }
    });
});

async function api(url, options = {}) {
    const response = await fetch(url, {
        ...options,
        headers: {
            'Content-Type': 'application/json',
            ...(options.headers || {})
        }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw new Error(localizeServerError(data.error) || t('genericError'));
    }
    return data;
}

function localizeServerError(message) {
    const map = {
        'البريد الإلكتروني أو كلمة المرور غير صحيحة.': { ar: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.', tr: 'E-posta adresi veya şifre hatalı.', en: 'Incorrect email or password.' },
        'هذا البريد مسجل مسبقًا.': { ar: 'هذا البريد مسجل مسبقًا.', tr: 'Bu e-posta zaten kayıtlı.', en: 'This email is already registered.' },
        'يجب تسجيل الدخول أولاً.': { ar: 'يجب تسجيل الدخول أولاً.', tr: 'Lütfen önce giriş yapın.', en: 'Please sign in first.' },
        'ليس لديك صلاحية الوصول إلى هذه الصفحة.': { ar: 'ليس لديك صلاحية الوصول إلى هذه الصفحة.', tr: 'Bu sayfaya erişim yetkiniz yok.', en: 'You do not have permission to access this page.' },
        'انتهت الجلسة. سجّل الدخول مجددًا.': { ar: 'انتهت الجلسة. سجّل الدخول مجددًا.', tr: 'Oturumunuz sona erdi. Yeniden giriş yapın.', en: 'Your session expired. Please sign in again.' },
        'لا يمكنك تعطيل حسابك الحالي.': { ar: 'لا يمكنك تعطيل حسابك الحالي.', tr: 'Mevcut hesabınızı devre dışı bırakamazsınız.', en: 'You cannot deactivate your current account.' },
        'لا يمكن تعطيل آخر حساب مدير نشط.': { ar: 'لا يمكن تعطيل آخر حساب مدير نشط.', tr: 'Son aktif yönetici hesabı devre dışı bırakılamaz.', en: 'The last active administrator cannot be deactivated.' },
        'لا يمكن تغيير صلاحية المدير من هذه الصفحة.': { ar: 'لا يمكن تغيير صلاحية المدير من هذه الصفحة.', tr: 'Yönetici rolü bu sayfadan değiştirilemez.', en: 'Administrator roles cannot be changed here.' },
        'الحساب غير موجود.': { ar: 'الحساب غير موجود.', tr: 'Hesap bulunamadı.', en: 'Account not found.' },
        'قيمة حالة الحساب غير صحيحة.': { ar: 'قيمة حالة الحساب غير صحيحة.', tr: 'Hesap durumu geçersiz.', en: 'Invalid account status.' },
        'الدور المطلوب غير صالح.': { ar: 'الدور المطلوب غير صالح.', tr: 'İstenen rol geçersiz.', en: 'Invalid role.' },
        'الحملة المحددة غير متاحة حاليًا.': { ar: 'الحملة المحددة غير متاحة حاليًا.', tr: 'Seçilen kampanya şu anda kullanılamıyor.', en: 'The selected campaign is not currently available.' },
        'هذه الحملة مرتبطة بتبرعات؛ يمكنك أرشفتها بدل حذفها.': { ar: 'هذه الحملة مرتبطة بتبرعات؛ يمكنك أرشفتها بدل حذفها.', tr: 'Bu kampanya bağışlarla ilişkili; silmek yerine arşivleyin.', en: 'This campaign has donations; archive it instead of deleting it.' },
        'أدخل أعدادًا صحيحة غير سالبة.': { ar: 'أدخل أعدادًا صحيحة غير سالبة.', tr: 'Sıfır veya daha büyük tam sayılar girin.', en: 'Enter non-negative whole numbers.' },
        'تم إيقاف هذا الحساب. يرجى التواصل مع الإدارة.': { ar: 'تم إيقاف هذا الحساب. يرجى التواصل مع الإدارة.', tr: 'Bu hesap devre dışı bırakılmıştır. Lütfen yönetimle iletişime geçin.', en: 'This account has been deactivated. Please contact an administrator.' },
        'تم تجاوز عدد محاولات الدخول المسموح بها. يرجى الانتظار دقيقة ثم المحاولة مجددًا.': { ar: 'تم تجاوز عدد محاولات الدخول المسموح بها. يرجى الانتظار دقيقة ثم المحاولة مجددًا.', tr: 'Çok fazla deneme yapıldı. Lütfen bir dakika bekleyip tekrar deneyin.', en: 'Too many attempts. Please wait a minute and try again.' },
        'تم إرسال عدة رسائل مؤخرًا. يرجى الانتظار قليلاً قبل إرسال رسالة جديدة.': { ar: 'تم إرسال عدة رسائل مؤخرًا. يرجى الانتظار قليلاً قبل إرسال رسالة جديدة.', tr: 'Yakın zamanda çok fazla mesaj gönderildi. Lütfen biraz bekleyin.', en: 'Too many messages sent recently. Please wait a moment before trying again.' },
        'أدخل بريدًا إلكترونيًا صالحًا.': { ar: 'أدخل بريدًا إلكترونيًا صالحًا.', tr: 'Geçerli bir e-posta adresi girin.', en: 'Please enter a valid email address.' },
        'يجب أن تتراوح الرسالة بين 10 و2000 حرف.': { ar: 'يجب أن تتراوح الرسالة بين 10 و2000 حرف.', tr: 'Mesajınız 10 ile 2000 karakter arasında olmalıdır.', en: 'Your message must be between 10 and 2000 characters.' }
    };
    const lang = localStorage.getItem('mbt-language') || 'ar';
    return map[message]?.[lang] || message;
}

function showMessage(target, message, type = 'error') {
    const el = document.getElementById(target);
    if (el) {
        el.textContent = message;
        el.className = `notice ${type}`;
        el.setAttribute('role', type === 'error' ? 'alert' : 'status');
        el.setAttribute('aria-live', type === 'error' ? 'assertive' : 'polite');
        el.hidden = false;
    }
    if (typeof window.mbtToast === 'function') {
        window.mbtToast(message, type);
    }
    if (typeof window.mbtSound === 'object' && window.mbtSound.play) {
        window.mbtSound.play(type === 'error' ? 'error' : 'success');
    }
}

function money(minor, currency) {
    return new Intl.NumberFormat(localStorage.getItem('mbt-language') || 'ar', {
        style: 'currency',
        currency
    }).format(minor / 100);
}
