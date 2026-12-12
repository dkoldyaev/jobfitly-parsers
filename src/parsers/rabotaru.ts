import { BaseParser } from '../BaseParser';
import { VacancyData } from '../types';
import { cleanText, normalizeWorkplace, parseSalaryString, extractCanonicalUrl, cleanUrlParams } from '../helpers';
import { createDocument } from '../dom';

export class RabotaRuParser extends BaseParser {
  name = "rabotaru";
  source = "Rabota.ru";
  priority = 10;
  needs_extension = false;
  domains = ["rabota.ru"];

  matches(url: string): boolean {
    return url.toLowerCase().includes('rabota.ru');
  }

  extractJobId(url: string): string | null {
    const m = url.match(/\/vacancy\/(\d+)/);
    return m ? m[1] : null;
  }

  normalizeUrl(url: string, html?: string): string {
    if (html) {
      const canonical = extractCanonicalUrl(html);
      if (canonical) return cleanUrlParams(canonical);
    }
    const jid = this.extractJobId(url);
    if (jid) {
      return `https://www.rabota.ru/vacancy/${jid}/`;
    }
    return cleanUrlParams(url);
  }

  async parse(url: string, html?: string): Promise<VacancyData> {
    url = this.normalizeUrl(url, html);
    const job_id = this.extractJobId(url) || undefined;
    if (!html) return { url, source: this.source, job_id };

    const doc = createDocument(html);
    
    let title: string | undefined;
    let company: string | undefined;
    let location: string | undefined;
    let city: string | undefined;
    let description: string | undefined;
    let is_closed = false;
    let salary_min: number | undefined;
    let salary_max: number | undefined;
    let salary_currency: string | undefined;
    let salary_period: string | undefined;

    const h1 = doc.querySelector("h1");
    if (h1) title = h1.textContent?.trim();

    const companyEl = doc.querySelector('.vacancy-company__name');
    if (companyEl) company = companyEl.textContent?.trim();

    const locEl = doc.querySelector('.vacancy-location__text') || doc.querySelector('.vacancy-page__location');
    if (locEl) {
      location = locEl.textContent?.trim();
      city = location;
    }

    const descEl = doc.querySelector('.vacancy-description') || doc.querySelector('.vacancy-card__description');
    if (descEl) description = cleanText(descEl);

    const salaryEl = doc.querySelector('.vacancy-salary__text') || doc.querySelector('.vacancy-page__salary');
    if (salaryEl) {
      const salStr = salaryEl.textContent || "";
      const parsed = parseSalaryString(salStr);
      salary_min = parsed.salary_min;
      salary_max = parsed.salary_max;
      salary_currency = parsed.salary_currency;
      salary_period = parsed.salary_period;
    }

    const workplace_type = normalizeWorkplace(title || "") || normalizeWorkplace(location || "") || normalizeWorkplace(description || "");

    const text = doc.body.textContent?.toLowerCase() || "";
    if (text.includes("вакансия в архиве") || text.includes("вакансия закрыта")) {
      is_closed = true;
    }

    return {
      url,
      source: this.source,
      title,
      company,
      location,
      city,
      country: "Russia",
      description: description?.substring(0, 15000),
      workplace_type: workplace_type || undefined,
      is_closed,
      salary_min,
      salary_max,
      salary_currency,
      salary_period
    };
  }
}
