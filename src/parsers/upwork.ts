import { BaseParser } from '../BaseParser';
import { VacancyData } from '../types';
import { cleanText, normalizeWorkplace, extractCanonicalUrl, cleanUrlParams } from '../helpers';
import { createDocument } from '../dom';

export class UpworkParser extends BaseParser {
  name = "upwork";
  source = "Upwork";
  priority = 20;
  needs_extension = true;
  domains = ["upwork.com"];

  matches(url: string): boolean {
    return url.toLowerCase().includes('upwork.com');
  }

  extractJobId(url: string): string | null {
    const match = url.match(/~(0[a-f0-9]+|[a-f0-9]+)(?:\/|\?|$)/i);
    return match ? match[1] : null;
  }

  normalizeUrl(url: string, html?: string): string {
    if (html) {
      const canonical = extractCanonicalUrl(html);
      if (canonical) return cleanUrlParams(canonical);
    }
    const jid = this.extractJobId(url);
    if (jid) {
      return `https://www.upwork.com/jobs/~${jid}/`;
    }
    return cleanUrlParams(url);
  }

  async parse(url: string, html?: string): Promise<VacancyData> {
    url = this.normalizeUrl(url, html);
    const job_id = this.extractJobId(url) || undefined;
    if (!html) return { url, source: this.source, job_id, is_closed: false };

    const doc = createDocument(html);
    
    let title: string | undefined;
    let description: string | undefined;
    let is_closed = false;
    let salary_min: number | undefined;
    let salary_max: number | undefined;
    let salary_currency: string | undefined = "USD";
    let salary_period: string | undefined;

    const h4 = doc.querySelector("h4");
    if (h4) title = h4.textContent?.trim();

    const h1 = doc.querySelector("h1");
    if (!title && h1) title = h1.textContent?.trim();

    const descEl = doc.querySelector('.job-description') || doc.querySelector('[data-test="JobDescription"]') || doc.querySelector('[data-test="Description"]');
    if (descEl) description = cleanText(descEl);

    // The budget is the job feature whose caption says "Hourly" or "Fixed-price"; the client's stats
    // ("$294K total spent") carry dollar amounts too and must not be read as pay
    for (const caption of Array.from(doc.querySelectorAll('li .description'))) {
      const kind = (caption.textContent || "").trim().toLowerCase();
      const hourly = kind === 'hourly';
      if (!hourly && !/^fixed[- ]price$/.test(kind)) continue;
      // "More than 30 hrs/week" shares the "Hourly" caption: only amounts of money count
      const amounts = Array.from(caption.closest('li')!.querySelectorAll('strong'))
        .map(el => (el.textContent || "").match(/\$\s*([\d,]+(?:\.\d+)?)/))
        .filter((match): match is RegExpMatchArray => match !== null)
        .map(match => parseFloat(match[1].replace(/,/g, '')));
      if (!amounts.length) continue;
      salary_min = Math.min(...amounts);
      salary_max = Math.max(...amounts);
      salary_period = hourly ? 'hour' : undefined;
      break;
    }

    const text = doc.body.textContent?.toLowerCase() || "";
    if (text.includes("this job is closed") || text.includes("no longer available")) {
      is_closed = true;
    }

    return {
      url,
      source: this.source,
      job_id,
      title,
      description: description?.substring(0, 15000),
      workplace_type: "remote", // Upwork is always remote
      is_closed,
      salary_min,
      salary_max,
      salary_currency,
      salary_period
    };
  }
}
