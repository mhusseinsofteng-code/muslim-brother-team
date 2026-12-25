/**
 * Lightweight Trilingual Auto-Translation Service (ar / tr / en)
 * Uses:
 *  1. Fast built-in dictionary for common charity phrases & regions (instant & works offline)
 *  2. Free MyMemory API fallback with short timeout (never blocks or throws on offline/rate-limit)
 */

const PHRASE_MAP = {
  'الأتارب': { tr: 'El-Etarib', en: 'Atarib' },
  'حريتان': { tr: 'Hureytan', en: 'Huraytan' },
  'بيانون': { tr: 'Beyanun', en: 'Bayanun' },
  'إدلب': { tr: 'İdlib', en: 'Idlib' },
  'حلب': { tr: 'Halep', en: 'Aleppo' },
  'حلب – الكلاسة': { tr: 'Halep – El-Kallase', en: 'Aleppo – Al-Kallasa' },
  'حلب – صلاح الدين': { tr: 'Halep – Selahaddin', en: 'Aleppo – Salah al-Din' },
  'حمص المدينة': { tr: 'Humus Şehir Merkezi', en: 'Homs City' },
  'ريف حلب': { tr: 'Halep Kırsalı', en: 'Aleppo Countryside' },
  'غير محدد': { tr: 'Belirtilmedi', en: 'Not specified' },
  'غير محددة حاليًا': { tr: 'Şu an belirtilmedi', en: 'Currently unspecified' },
  'غير متوفرة': { tr: 'Mevcut değil', en: 'Not available' },
  'غير مستكمل': { tr: 'Henüz tamamlanmadı', en: 'Incomplete' },
  'غير مستكملة': { tr: 'Henüz tamamlanmadı', en: 'Incomplete' },
  'دخل معدوم': { tr: 'Gelir yok', en: 'No income' },
  'دخل ضعيف': { tr: 'Düşük gelir', en: 'Low income' },
  'لا يوجد دخل ثابت': { tr: 'Düzenli gelir yok', en: 'No stable income' },
  'بلا عمل نهائيًا': { tr: 'Tamamen işsiz', en: 'Completely unemployed' },
  'وضع مادي سيئ': { tr: 'Maddi durum kötü', en: 'Poor financial situation' },
  'وضع مادي سيئ جدًا': { tr: 'Maddi durum çok kötü', en: 'Very poor financial situation' },
  'مرض جلدي': { tr: 'Cilt hastalığı', en: 'Skin disease' },
  'ربو مزمن': { tr: 'Kronik astım', en: 'Chronic asthma' },
  'ديسك حاد': { tr: 'Şiddetli bel fıtığı', en: 'Severe herniated disc' },
  'ديسك وارتفاع ضغط': { tr: 'Bel fıtığı ve yüksek tansiyon', en: 'Herniated disc and high blood pressure' }
};

function detectLang(text) {
  const str = String(text || '');
  if (/[\u0600-\u06FF]/.test(str)) return 'ar';
  if (/[ğüşöçıİĞÜŞÖÇ]/.test(str)) return 'tr';
  return 'en';
}

async function translateText(text, sourceLang, targetLang) {
  const clean = String(text || '').trim();
  if (!clean) return '';
  if (sourceLang === targetLang) return clean;

  // 1. Exact built-in phrase match (instant, offline-safe)
  const exact = PHRASE_MAP[clean];
  if (exact && exact[targetLang]) return exact[targetLang];

  // 2. Online free MyMemory translation with tight timeout (graceful fallback)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3200);
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean)}&langpair=${sourceLang}|${targetLang}`;
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    clearTimeout(timer);
    if (res.ok) {
      const data = await res.json();
      const translated = data?.responseData?.translatedText;
      if (translated && typeof translated === 'string' && !translated.toUpperCase().includes('MYMEMORY WARNING')) {
        return translated.trim();
      }
    }
  } catch {
    // Offline or timeout — gracefully fall back to original text
  }
  return clean;
}

/**
 * Translates an object of text fields into { ar, tr, en } and returns a JSON string.
 */
async function buildRecordI18n(fields) {
  const entries = Object.entries(fields || {}).filter(([, val]) => typeof val === 'string' && val.trim().length > 0);
  if (!entries.length) return null;

  const result = { ar: {}, tr: {}, en: {} };
  await Promise.all(entries.map(async ([key, rawVal]) => {
    const val = rawVal.trim();
    const src = detectLang(val);
    result[src][key] = val;
    const targets = ['ar', 'tr', 'en'].filter(l => l !== src);
    await Promise.all(targets.map(async (lang) => {
      result[lang][key] = await translateText(val, src, lang);
    }));
  }));

  return JSON.stringify(result);
}

function parseI18n(i18nJson) {
  if (!i18nJson) return null;
  if (typeof i18nJson === 'object') return i18nJson;
  try {
    return JSON.parse(i18nJson);
  } catch {
    return null;
  }
}

module.exports = {
  detectLang,
  translateText,
  buildRecordI18n,
  parseI18n
};
