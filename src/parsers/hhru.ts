import { BaseParser } from '../BaseParser';
import { VacancyData } from '../types';
import { cleanText, extractCanonicalUrl, findJsonLd, normalizeCurrency, normalizePeriod, normalizeWorkplace } from '../helpers';
import { normalizeCountry } from '../locationParser';
import { createDocument } from '../dom';

/** The vacancy in the page's embedded state. The state may be of a page opened before this one: then undefined. */
function embeddedVacancy(doc: Document, job_id?: string): any {
  const state = doc.querySelector<HTMLTemplateElement>('template#HH-Lux-InitialState')?.content.textContent;
  try {
    const vacancy = state && JSON.parse(state).vacancyView?.vacancyFull?.vacancy;
    return vacancy && String(vacancy.vacancyId) === job_id ? vacancy : undefined;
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
    const m = url.match(/\/vacancy\/(\d+)/i);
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

    const embedded = embeddedVacancy(doc, job_id);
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

    // `from` and `to` are recalculated per month (per day for a rotation), `perMode*` are the figures on the page.
    // Rotations and services have no period of ours. Without the state the pay comes from JSON-LD (see the registry).
    const pay = embedded?.compensation;
    const salary: VacancyData = pay?.perModeFrom || pay?.perModeTo ? {
      salary_min: pay.perModeFrom ?? undefined,
      salary_max: pay.perModeTo ?? undefined,
      salary_currency: normalizeCurrency(pay.currencyCode) ?? undefined,
      salary_period: normalizePeriod(pay.mode) ?? undefined,
    } : {};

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
