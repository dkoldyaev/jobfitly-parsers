import { BaseParser } from '../BaseParser';
import { VacancyData } from '../types';
import { cleanText, findJsonLd, normalizeWorkplace, parseSalaryString } from '../helpers';
import { createDocument } from '../dom';

const LINKEDIN_JOB_ID_PATTERNS: RegExp[] = [
  /\/jobs\/view\/(?:[^/?#]*?-)?(\d{6,})(?=[/?#]|$)/i,
  /[?&]currentJobId=(\d{6,})/i,
  /jobPosting:(\d{6,})/i,
];

/**
 * The pills and badges the signed-in job view puts under the title ("60K EUR/yr - 145K EUR/yr", "Remote",
 * "Full-time"), and the insight line of its older layout. The guest page states neither pay nor workplace
 * type there, and no longer carries a JSON-LD JobPosting either.
 */
const PILL_SELECTORS = [
  '.job-details-fit-level-preferences button',
  '.job-details-preferences-and-skills__pill',
  '.job-details-jobs-unified-top-card__job-insight',
  '.jobs-unified-top-card__job-insight',
];

/** The pay range, where each view of the page puts it. */
const SALARY_SELECTORS = [
  '.compensation__salary',
  '.topcard__flavor--salary',
  '.jobs-unified-top-card__salary-details',
  ...PILL_SELECTORS,
].join(', ');

/** Where a page states the workplace type ("Remote" / "Hybrid" / "On-site"). */
const WORKPLACE_SELECTORS = [
  '.topcard__flavor--workplace-type',
  '.job-details-jobs-unified-top-card__workplace-type',
  '.jobs-unified-top-card__workplace-type',
  ...PILL_SELECTORS,
].join(', ');

/** A figure with a currency: tells the pay pill from the ones beside it (workplace type, employment type). */
const CURRENCY = /[$€£₽]|руб|\b(?:usd|eur|gbp|rub|chf|cad|pln)\b/i;

/**
 * "No longer accepting applications". The full page comes in the language of the vacancy's country
 * (de.linkedin.com for a job in Berlin, whatever Accept-Language says), so the phrase is known in several.
 */
const CLOSED_TEXT = new RegExp([
  'no longer accepting applications',
  'job is closed',
  'заявки больше не принимаются',
  'при[её]м заявок (?:закрыт|заверш[её]н)',
  'при[её]м откликов (?:закрыт|заверш[её]н|приостановлен)',
  'вакансия закрыта',
  'es werden keine bewerbungen mehr angenommen',
  'les candidatures ne sont plus acceptées',
  'ya no se aceptan solicitudes',
].join('|'), 'i');

/** The closed badge, whatever the language. */
const CLOSED_MARKERS = '.closed-job, .topcard__flavor--closed, .job-details-jobs-unified-top-card__closed-badge';

interface SignedInTopCard {
  title?: string;
  company?: string;
  company_url?: string;
  location?: string;
  /** Texts of the card's pills: pay range, workplace type, employment type. */
  pills: string[];
}

export class LinkedInParser extends BaseParser {
  name = "linkedin";
  source = "LinkedIn";
  priority = 20;
  needs_extension = false;
  domains = ["linkedin.com"];

  /** Job URLs, including the /comm/jobs/view/<id> links of LinkedIn's job alert emails. */
  matches(url: string): boolean {
    return /linkedin\.com\/(?:comm\/)?jobs/i.test(url);
  }

  /**
   * The posting id, wherever the URL carries it: /jobs/view/<id>, /jobs/view/<slug>-<id> (the slug may be
   * percent-encoded, e.g. d%C3%A9veloppeur-...), any country subdomain, ?currentJobId=<id> or jobPosting:<id>.
   */
  extractJobId(url: string): string | null {
    for (const pattern of LINKEDIN_JOB_ID_PATTERNS) {
      const match = url.match(pattern);
      if (match) return match[1];
    }
    return null;
  }

  normalizeUrl(url: string, html?: string): string {
    const jobId = this.extractJobId(url);
    if (jobId) {
      return `https://www.linkedin.com/jobs/view/${jobId}/`;
    }
    return url.trim();
  }

  async parse(url: string, html?: string): Promise<VacancyData> {
    url = this.normalizeUrl(url, html);
    const job_id = this.extractJobId(url) || undefined;
    if (!html) return { url, source: this.source, job_id };

    const doc = createDocument(html);

    let title: string | undefined;
    let company: string | undefined;
    let company_url: string | undefined;
    let location: string | undefined;
    let city: string | undefined;
    let description: string | undefined;
    let is_closed = false;

    // Guest view title
    const h1Guest = doc.querySelector('.top-card-layout__title');
    // Auth view title
    const h1Auth = doc.querySelector('.job-details-jobs-unified-top-card__job-title');
    const h1Auth2 = doc.querySelector('h1.t-24');

    if (h1Auth) title = h1Auth.textContent?.trim();
    else if (h1Auth2) title = h1Auth2.textContent?.trim();
    else if (h1Guest) title = h1Guest.textContent?.trim();

    // Guest view company
    const companyGuest = doc.querySelector('.topcard__org-name-link');
    // Auth view company
    const companyAuth = doc.querySelector('.job-details-jobs-unified-top-card__company-name a');

    if (companyAuth) {
      company = companyAuth.textContent?.trim();
      const href = companyAuth.getAttribute('href');
      if (href) {
        company_url = href.startsWith('http') ? href : `https://www.linkedin.com${href}`;
        company_url = company_url.split('?')[0];
      }
    } else if (companyGuest) {
      company = companyGuest.textContent?.trim();
      const href = companyGuest.getAttribute('href');
      if (href) {
        company_url = href.startsWith('http') ? href : `https://www.linkedin.com${href}`;
        company_url = company_url.split('?')[0];
      }
    }

    const locGuest = doc.querySelector('.topcard__flavor--bullet');
    const locAuth = doc.querySelector('.job-details-jobs-unified-top-card__primary-description-container span.tvm__text');

    if (locAuth) {
      location = locAuth.textContent?.trim();
      city = location;
    } else if (locGuest) {
      location = locGuest.textContent?.trim();
      city = location;
    }

    // The signed-in job view of late 2026 (server-driven UI): hashed class names, stable ARIA labels and test ids
    const card = this.signedInTopCard(doc);
    if (card) {
      title ??= card.title;
      company ??= card.company;
      company_url ??= card.company_url;
      if (!location && card.location) location = city = card.location;
    }

    const descGuest = doc.querySelector('.show-more-less-html__markup');
    const descAuth = doc.querySelector('.jobs-description__container')
      || doc.querySelector('#job-details')
      || doc.querySelector('[data-testid="expandable-text-box"]');

    if (descAuth) description = cleanText(descAuth);
    else if (descGuest) description = cleanText(descGuest);

    const criteria = this.jobCriteria(doc);
    const workplace_type =
      this.statedWorkplace(doc, criteria, html, card?.pills ?? []) ||
      normalizeWorkplace(title || "") ||
      normalizeWorkplace(location || "") ||
      normalizeWorkplace(description || "");
    const salary = this.salary(doc, card?.pills ?? []);

    if (doc.querySelector(CLOSED_MARKERS) || CLOSED_TEXT.test(doc.body.textContent || "")) {
      is_closed = true;
    }

    return {
      url,
      source: this.source,
      job_id,
      title,
      company,
      company_url,
      location,
      city,
      description: description?.substring(0, 15000),
      workplace_type: workplace_type || undefined,
      ...salary,
      is_closed
    };
  }

  /** The "Seniority level / Employment type / Industries" table under the description, by its heading. */
  private jobCriteria(doc: any): Record<string, string> {
    const criteria: Record<string, string> = {};
    const items = doc.querySelectorAll('.description__job-criteria-item');
    for (let i = 0; i < items.length; i++) {
      const key = items[i].querySelector('.description__job-criteria-subheader')?.textContent?.trim();
      const value = items[i].querySelector('.description__job-criteria-text')?.textContent?.trim();
      if (key && value) criteria[key.toLowerCase()] = value;
    }
    return criteria;
  }

  /** The workplace type as the page states it, before guessing it from the title, the location or the text. */
  private statedWorkplace(doc: any, criteria: Record<string, string>, html: string, pills: string[]): string | null {
    for (const [key, value] of Object.entries(criteria)) {
      if (key.includes('workplace') || key.includes('формат')) {
        const stated = normalizeWorkplace(value);
        if (stated) return stated;
      }
    }
    // The full page carries a JobPosting for clients it treats as crawlers: TELECOMMUTE is its "remote"
    const posting = findJsonLd(html, 'JobPosting');
    const statedByPosting = normalizeWorkplace(posting?.jobLocationType ?? posting?.workplaceType);
    if (statedByPosting) return statedByPosting;
    const badges = doc.querySelectorAll(WORKPLACE_SELECTORS);
    for (let i = 0; i < badges.length; i++) {
      const stated = normalizeWorkplace(badges[i].textContent?.trim());
      if (stated) return stated;
    }
    for (const pill of pills) {
      const stated = normalizeWorkplace(pill);
      if (stated) return stated;
    }
    return null;
  }

  /** The pay range LinkedIn shows as "Base pay range" (the employer's, or LinkedIn's own estimate). */
  private salary(doc: any, pills: string[]): Partial<VacancyData> {
    const elements = doc.querySelectorAll(SALARY_SELECTORS);
    const texts: string[] = [];
    for (let i = 0; i < elements.length; i++) texts.push(elements[i].textContent ?? '');
    for (const candidate of [...texts, ...pills]) {
      const raw = candidate.replace(/\s+/g, ' ').trim();
      if (!raw || !CURRENCY.test(raw) || !/\d/.test(raw)) continue;
      const parsed = parseSalaryString(raw);
      if (parsed.salary_min !== undefined || parsed.salary_max !== undefined) return parsed;
    }
    return {};
  }

  /**
   * The top card of the signed-in job view in its server-driven layout, where class names are hashed per build.
   * It is found by what does not change: the company link is labelled "Company, <name>." and sits in one card
   * with the Apply button; the card's links hold the pills ("60K EUR/yr - 145K EUR/yr", "Remote", "Full-time").
   * The title comes from the document title, "<title> | <company> | LinkedIn".
   */
  private signedInTopCard(doc: any): SignedInTopCard | null {
    const companyLink = doc.querySelector('a[aria-label^="Company, "]');
    if (!companyLink) return null;
    let card = companyLink.parentElement;
    while (card && !card.querySelector('[aria-label*="Apply"]')) card = card.parentElement;
    if (!card) return null;

    const [pageTitle, pageCompany] = (doc.title || '').replace(/^\(\d+\+?\)\s*/, '').split(' | ').map((p: string) => p.trim());
    const company = companyLink.textContent?.trim() || pageCompany || undefined;
    const href = companyLink.getAttribute('href') || '';
    const companyPage = href.match(/^(?:https?:\/\/[^/]+)?(\/company\/[^/?#]+)/);

    // The line under the title: "Berlin, Berlin, Germany · Reposted 2 days ago · Over 100 people clicked apply"
    let location: string | undefined;
    const lines = card.querySelectorAll('p');
    for (let i = 0; i < lines.length && !location; i++) {
      const text = lines[i].textContent?.replace(/\s+/g, ' ').trim() || '';
      if (text.includes('·') && lines[i].firstElementChild) location = lines[i].firstElementChild.textContent?.trim() || undefined;
    }

    const pills: string[] = [];
    const links = card.querySelectorAll('a');
    for (let i = 0; i < links.length; i++) {
      if (links[i] === companyLink || links[i].closest('[aria-label*="Apply"]') || links[i].matches('[aria-label*="Apply"]')) continue;
      const text = links[i].textContent?.replace(/\s+/g, ' ').trim();
      if (text && text.length <= 60) pills.push(text);
    }

    return {
      title: pageTitle || undefined,
      company,
      company_url: companyPage ? `https://www.linkedin.com${companyPage[1]}` : undefined,
      location,
      pills,
    };
  }
}
