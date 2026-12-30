import { createDocument } from './dom';

export function cleanText(htmlElem: any | string | undefined | null): string {
  if (!htmlElem) return "";
  let text = "";
  if (typeof htmlElem === 'string') {
    text = htmlElem;
  } else {
    // Attempt to use innerText if available (browsers), fallback to textContent
    text = htmlElem.innerText || htmlElem.textContent || "";
  }

  const lines = text.split(/\r?\n/).map(line => line.trim());
  const cleanLines: string[] = [];
  let prevEmpty = false;

  for (const line of lines) {
    if (!line) {
      if (!prevEmpty) {
        cleanLines.push("");
        prevEmpty = true;
      }
    } else {
      cleanLines.push(line);
      prevEmpty = false;
    }
  }
  return cleanLines.join("\n").trim();
}

export function findJsonLd(html: string, targetType: string = "JobPosting"): any {
  const targetLower = targetType.toLowerCase();
  const doc = createDocument(html);
  
  let result: any = null;

  const scripts = doc.querySelectorAll('script[type="application/ld+json"]');
  for (let i = 0; i < scripts.length; i++) {
    if (result) return result;
    
    const raw = scripts[i].textContent || scripts[i].innerHTML;
    if (!raw) continue;
    
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      continue;
    }

    const items = Array.isArray(data) ? data : [data];
    for (const item of items) {
      if (typeof item !== 'object' || item === null) continue;
      const itemType = String(item['@type'] || '').toLowerCase();
      if (itemType === targetLower) {
        result = item;
        return result;
      }
      
      const graph = item['@graph'];
      if (Array.isArray(graph)) {
        for (const g of graph) {
          if (typeof g === 'object' && g !== null && String(g['@type'] || '').toLowerCase() === targetLower) {
            result = g;
            return result;
          }
        }
      }
    }
  }
  
  return result;
}

export function normalizeCurrency(curr: string | null | undefined): string | null {
  if (!curr) return null;
  const c = curr.trim().toUpperCase();
  if (['RUB', 'RUR', '₽', 'РУБ', 'РУБ.'].includes(c)) return "RUB";
  if (['USD', '$'].includes(c)) return "USD";
  if (['EUR', '€'].includes(c)) return "EUR";
  if (['GBP', '£'].includes(c)) return "GBP";
  return curr.trim();
}

/** Per-period abbreviations sites write next to a rate: LinkedIn's `€60,000.00/yr`, `$90/hr`, `£5,000/mo`. */
const PERIOD_ABBREVIATIONS: Record<string, string> = { yr: "year", hr: "hour", mo: "month", wk: "week" };
/** Only as a word of its own: `hr` also ends the German `Jahr`, and `mo` starts `Monat`. */
const PERIOD_ABBREVIATION = /(?:^|[\s\/(.,-])(yr|hr|mo|wk)s?(?![a-z])/;

export function normalizePeriod(periodStr: string | null | undefined): string | null {
  if (!periodStr) return null;
  const p = periodStr.trim().toLowerCase();
  const abbreviation = p.match(PERIOD_ABBREVIATION);
  if (abbreviation) return PERIOD_ABBREVIATIONS[abbreviation[1]];
  // A page comes in the language the site picked, which for LinkedIn follows the reader's country
  if (['hour', 'час', 'stunde', 'heure', 'hora'].some(k => p.includes(k))) return "hour";
  if (['day', 'смен', 'день', 'shift', 'tag', 'jour', 'día'].some(k => p.includes(k))) return "day";
  if (['week', 'недел', 'woche', 'semaine', 'semana'].some(k => p.includes(k))) return "week";
  if (['month', 'месяц', 'мес', 'monat', 'mois'].some(k => p.includes(k))) return "month";
  if (['year', 'год', 'annual', 'annum', 'jahr', 'année', 'anual', 'año'].some(k => p.includes(k))) return "year";
  return null;
}

export function parseJsonLdSalary(data: any): { salary_min?: number; salary_max?: number; salary_currency?: string; salary_period?: string } {
  const result: { salary_min?: number; salary_max?: number; salary_currency?: string; salary_period?: string } = {};
  
  const base = data?.baseSalary;
  if (typeof base !== 'object' || base === null) return result;

  const rawCurrency = base.currency;
  if (rawCurrency) {
    const norm = normalizeCurrency(rawCurrency);
    if (norm) result.salary_currency = norm;
  }

  const valObj = base.value;
  let unitText = base.unitText;
  let minVal: any = null;
  let maxVal: any = null;

  if (typeof valObj === 'object' && valObj !== null) {
    unitText = valObj.unitText || unitText;
    minVal = valObj.minValue;
    maxVal = valObj.maxValue;
    if (minVal == null && maxVal == null) {
      minVal = maxVal = valObj.value;
    }
  } else if (typeof valObj === 'number') {
    minVal = maxVal = valObj;
  }

  if (unitText) {
    const p = normalizePeriod(String(unitText));
    if (p) result.salary_period = p;
  }

  if (minVal != null) {
    const m = Number(minVal);
    if (!isNaN(m) && m > 0) result.salary_min = m;
  }

  if (maxVal != null) {
    const m = Number(maxVal);
    if (!isNaN(m) && m > 0) result.salary_max = m;
  }

  return result;
}

/** Short forms of a figure: LinkedIn's `60K EUR/yr`, `1.5M`, Russian `150 тыс.`. */
const MULTIPLIER = String.raw`k|m|тыс\.?|млн\.?`;

/**
 * A figure as job boards write it, in either convention: `1 234`, `150000`, `60,000.00` (LinkedIn, Indeed),
 * `1.234,56` (European boards), `60K` (LinkedIn's own job view). The last separator is the decimal point
 * unless three digits follow it, which makes it a thousands separator.
 */
export function parseAmount(value: string): number {
  const text = value.replace(/[\s\u00a0\u202f'\u2019]/g, '').toLowerCase();
  const short = text.match(new RegExp(String.raw`(${MULTIPLIER})$`));
  const scale = short ? (short[1].startsWith('k') || short[1].startsWith('т') ? 1000 : 1000000) : 1;
  const digits = short ? text.slice(0, short.index) : text;
  const lastSeparator = Math.max(digits.lastIndexOf(','), digits.lastIndexOf('.'));
  if (lastSeparator === -1) return parseFloat(digits) * scale;
  const fraction = digits.slice(lastSeparator + 1);
  if (/^\d{3}$/.test(fraction)) return parseFloat(digits.replace(/[.,]/g, '')) * scale;
  return parseFloat(digits.slice(0, lastSeparator).replace(/[.,]/g, '') + '.' + fraction) * scale;
}

/** A figure with its thousands separators or its short form: `60,000.00`, `261 900`, Swiss `120'000`, `60K`. */
const AMOUNT = String.raw`(?:\d[\d\s\u00a0.,'\u2019]*\d|\d)(?:\s*(?:${MULTIPLIER})(?![a-zа-яё0-9]))?`;
/** What may sit between the two ends of a range: the currency and the period of the first figure. */
const AMOUNT_SUFFIX = String.raw`(?:\s*(?:₽|руб\.?|usd|\$|eur|€|gbp|£))?(?:\s*\/\s*[a-zа-я.]{2,8})?`;
const RANGE = new RegExp(
  String.raw`(?:от\s+)?(?:\$|€|£|₽)?\s*(${AMOUNT})${AMOUNT_SUFFIX}\s*(?:—|-|–|до|to)\s*(?:до\s+)?(?:\$|€|£|₽)?\s*(${AMOUNT})`,
  'i'
);

export function parseSalaryString(text: string | null | undefined): { salary_min?: number; salary_max?: number; salary_currency?: string; salary_period?: string } {
  const result: { salary_min?: number; salary_max?: number; salary_currency?: string; salary_period?: string } = {};
  if (!text) return result;

  const raw = text.replace(/\xa0/g, " ").replace(/&nbsp;/g, " ").trim();

  if (['₽', 'руб', 'RUR', 'RUB'].some(c => raw.includes(c))) result.salary_currency = "RUB";
  else if (['$', 'USD'].some(c => raw.includes(c))) result.salary_currency = "USD";
  else if (['€', 'EUR'].some(c => raw.includes(c))) result.salary_currency = "EUR";
  else if (['£', 'GBP'].some(c => raw.includes(c))) result.salary_currency = "GBP";
  else if (['₸', 'KZT'].some(c => raw.includes(c))) result.salary_currency = "KZT";

  const period = normalizePeriod(raw);
  if (period) result.salary_period = period;
  else if (result.salary_currency === "RUB") result.salary_period = "month";

  const rangeMatch = raw.match(RANGE);
  if (rangeMatch) {
    const sMin = parseAmount(rangeMatch[1]);
    const sMax = parseAmount(rangeMatch[2]);
    if (!isNaN(sMin)) result.salary_min = sMin;
    if (!isNaN(sMax)) result.salary_max = sMax;
    return result;
  }

  const minMatch = raw.match(new RegExp(String.raw`от\s+(${AMOUNT})`, 'i'));
  if (minMatch) {
    const val = parseAmount(minMatch[1]);
    if (!isNaN(val)) result.salary_min = val;
    return result;
  }

  const maxMatch = raw.match(new RegExp(String.raw`до\s+(${AMOUNT})`, 'i'));
  if (maxMatch) {
    const val = parseAmount(maxMatch[1]);
    if (!isNaN(val)) result.salary_max = val;
    return result;
  }

  // A lone figure is a rate only when it is long enough to be one, or carries a currency ("$90/hr")
  const numMatch = raw.match(new RegExp(`(${AMOUNT})`, 'i'));
  if (numMatch && (numMatch[1].length >= 3 || result.salary_currency !== undefined)) {
    const val = parseAmount(numMatch[1]);
    if (!isNaN(val)) {
      result.salary_min = val;
      result.salary_max = val;
      return result;
    }
  }

  return result;
}

export function normalizeWorkplace(text: string | null | undefined): string | null {
  if (!text) return null;
  const t = text.toLowerCase().replace(/ё/g, 'е');
  if (['remote', 'удален', 'дистанцион', 'telecommute', 'wfh', 'worldwide'].some(k => t.includes(k))) return "remote";
  if (['hybrid', 'гибрид'].some(k => t.includes(k))) return "hybrid";
  if (['on-site', 'onsite', 'on site', 'в офисе', 'очно', 'на месте'].some(k => t.includes(k))) return "on-site";
  return null;
}

export function extractCanonicalUrl(html: string): string | null {
  if (!html) return null;
  const doc = createDocument(html);
  const linkCanonical = doc.querySelector('link[rel="canonical"]');
  if (linkCanonical) {
    const href = linkCanonical.getAttribute('href');
    if (href && href.trim()) return href.trim();
  }
  const ogUrl = doc.querySelector('meta[property="og:url"], meta[name="og:url"]');
  if (ogUrl) {
    const content = ogUrl.getAttribute('content');
    if (content && content.trim()) return content.trim();
  }
  return null;
}

export function cleanUrlParams(url: string): string {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  } catch {
    return url.split('?')[0].split('#')[0];
  }
}

