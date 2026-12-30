import { BaseParser } from '../BaseParser';
import { VacancyData } from '../types';
import { cleanText, extractCanonicalUrl, findJsonLd, normalizePeriod, normalizeWorkplace, parseJsonLdSalary, parseSalaryString } from '../helpers';
import { normalizeCountry } from '../locationParser';
import { createDocument } from '../dom';

/** The vacancy in the page's embedded state, or undefined. */
function embeddedVacancy(doc: Document): any {
  const state = doc.querySelector<HTMLTemplateElement>('template#HH-Lux-InitialState')?.content.textContent;
  try {
    return state ? JSON.parse(state).vacancyView?.vacancyFull?.vacancy : undefined;
  } catch {
    return undefined;
  }
}

export class HhRuParser extends BaseParser {
  name = "hhru";
  source = "hh.ru";
  priority = 10;
  needs_extension = false;
  domains = ["hh.ru"];

  matches(url: string): boolean {
    return /^https?:\/\/([a-z0-9-]+\.)*hh\.ru([:\/?#]|$)/i.test(url.trim());
  }

  extractJobId(url: string): string | null {
    const m = url.match(/hh\.ru\/vacancy\/(\d+)/i);
    return m ? m[1] : null;
  }

  /** Every city subdomain (spb.hh.ru, …) shows the same vacancy under the same id. */
  normalizeUrl(url: string, html?: string): string {
    const jid = this.extractJobId(url) ?? this.extractJobId((html && extractCanonicalUrl(html)) || '');
    // The query of other links stays: an ad link (adsrv.hh.ru/click?…) leads to its vacancy only with it
    return jid ? `https://hh.ru/vacancy/${jid}` : url.trim();
  }

  // hh.ru has two layouts, for signed-in readers and for guests; both keep these data-qa names.
  // An archived vacancy has no JSON-LD and often hides its text: the embedded state still has the text and the city.
  async parse(url: string, html?: string): Promise<VacancyData> {
    url = this.normalizeUrl(url, html);
    const job_id = this.extractJobId(url) || undefined;
    if (!html) return { url, source: this.source, job_id };

    const doc = createDocument(html);
    const text = (selector: string) => doc.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim() || undefined;

    const is_closed = /вакансия в архиве/i.test(doc.title) || doc.querySelector('[data-qa="vacancy-title-archived-text"]') !== null;
    doc.querySelector('[data-qa="vacancy-title-archived-text"]')?.remove(); // sits inside the title

    const embedded = embeddedVacancy(doc);
    const descEl = doc.querySelector('[data-qa="vacancy-description"]')
      ?? (typeof embedded?.description === 'string' ? createDocument(embedded.description).body : null);
    // The markup has no line breaks between paragraphs and list items
    descEl?.querySelectorAll('p, li, ul, ol, div, br, h1, h2, h3, h4').forEach(el => el.before('\n'));

    const posting = findJsonLd(html);
    const address = posting?.jobLocation?.address;
    const city: string | undefined = address?.addressLocality || embedded?.area?.name || undefined;
    const countryCode = address?.addressCountry ?? embedded?.area?.countryIsoCode;
    const country = /^[A-Z]{2}$/.test(countryCode)
      ? normalizeCountry(new Intl.DisplayNames(['en'], { type: 'region' }).of(countryCode)!)
      : undefined;

    let salary = parseJsonLdSalary(posting);
    if (salary.salary_min === undefined && salary.salary_max === undefined) {
      const shown = text('[data-qa="vacancy-salary"]');
      salary = parseSalaryString(shown);
      // "за вахту", "за услугу": not a monthly pay, which is the default for roubles
      if (shown && /\sза\s/.test(shown) && !normalizePeriod(shown)) delete salary.salary_period;
    }

    return {
      url,
      source: this.source,
      job_id,
      title: text('[data-qa="vacancy-title"]'),
      company: text('[data-qa="vacancy-company-name"]'),
      location: [city, country].filter(Boolean).join(', ') || undefined,
      city,
      country,
      description: cleanText(descEl?.textContent).substring(0, 15000) || undefined,
      workplace_type: normalizeWorkplace(text('[data-qa="work-formats-text"], [data-qa="vacancy-header-terms"]')) || undefined,
      is_closed,
      ...salary,
    };
  }
}
