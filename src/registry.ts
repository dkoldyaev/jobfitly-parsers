import { BaseParser } from './BaseParser';
import { VacancyData } from './types';
import { cleanText, findJsonLd, normalizeWorkplace, parseJsonLdSalary } from './helpers';
import { createDocument } from './dom';

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

/** What a site parser did not find, taken from the page's schema.org JobPosting (JSON-LD), when it has one. */
export function fillFromJobPosting(data: VacancyData, html: string): VacancyData {
  const posting = html ? findJsonLd(html, 'JobPosting') : null;
  if (!posting) return data;
  const filled: VacancyData = { ...data };
  filled.title ??= text(posting.title);
  if (!filled.description && text(posting.description)) {
    filled.description = cleanText(createDocument(posting.description).body).substring(0, 15000) || undefined;
  }
  const organization = posting.hiringOrganization;
  filled.company ??= text(typeof organization === 'string' ? organization : organization?.name);
  if (filled.salary_min === undefined && filled.salary_max === undefined) {
    const salary = parseJsonLdSalary(posting);
    if (salary.salary_min !== undefined || salary.salary_max !== undefined) Object.assign(filled, salary);
  }
  // schema.org states remote work as jobLocationType: TELECOMMUTE; some boards put a word in workplaceType
  filled.workplace_type ??= normalizeWorkplace(posting.jobLocationType ?? posting.workplaceType) ?? undefined;
  if (!filled.location) {
    const place = [].concat(posting.jobLocation ?? [])[0] as any;
    const address = place?.address;
    const country = text(typeof address?.addressCountry === 'string' ? address.addressCountry : address?.addressCountry?.name);
    const city = text(address?.addressLocality);
    if (city || country) {
      filled.location = [city, country].filter(Boolean).join(', ');
      filled.city ??= city;
      filled.country ??= country;
    }
  }
  return filled;
}

export class Registry {
  private parsers: BaseParser[] = [];

  register(parser: BaseParser) {
    this.parsers.push(parser);
    // Sort by priority (highest first)
    this.parsers.sort((a, b) => {
      const pA = (a as any).priority ?? 0;
      const pB = (b as any).priority ?? 0;
      return pB - pA;
    });
  }

  find(url: string): BaseParser | undefined {
    return this.parsers.find(p => p.matches && p.matches(url));
  }

  async parse(url: string, html?: string): Promise<VacancyData> {
    const parser = this.find(url);
    if (!parser) {
      throw new Error(`No parser found for url: ${url}`);
    }
    return fillFromJobPosting(await parser.parse(url, html || ""), html || "");
  }

  extractJobId(url: string): string | null {
    const parser = this.find(url);
    if (parser && (parser as any).extractJobId) {
      return (parser as any).extractJobId(url);
    }
    return null;
  }

  normalizeUrl(url: string, html?: string): string {
    const parser = this.find(url);
    if (parser && parser.normalizeUrl) {
      return parser.normalizeUrl(url, html);
    }
    return url.trim();
  }

  allParsers(): BaseParser[] {
    return this.parsers;
  }
}

export const registry = new Registry();
