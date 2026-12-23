import { describe, it, expect } from 'vitest';

import {
  cleanText,
  findJsonLd,
  parseJsonLdSalary,
  normalizeCurrency,
  normalizePeriod,
  parseSalaryString,
  normalizeWorkplace,
  cleanUrlParams,
  extractCanonicalUrl
} from '../src/helpers';
import { createDocument } from '../src/dom';

describe('helpers', () => {
  it('cleanText should format HTML correctly', () => {
    const html = '<div>Hello<br>World<p>Paragraph</p><ul><li>Item 1</li><li>Item 2</li></ul></div>';
    const doc = createDocument(html);
    const text = cleanText(doc.body);
    expect(text).toContain('Hello');
    expect(text).toContain('World');
    expect(text).toContain('Paragraph');
    expect(text).toContain('Item 1');
    expect(text).toContain('Item 2');
  });

  it('findJsonLd should find JobPosting', () => {
    const html = `
      <html>
        <head>
          <script type="application/ld+json">
            {
              "@context": "http://schema.org",
              "@type": "JobPosting",
              "title": "Software Engineer"
            }
          </script>
        </head>
      </html>
    `;
    const data = findJsonLd(html);
    expect(data).toBeDefined();
    expect(data['@type']).toBe('JobPosting');
    expect(data.title).toBe('Software Engineer');
  });

  it('parseJsonLdSalary should parse salary object', () => {
    const data = {
      baseSalary: {
        currency: 'USD',
        value: {
          unitText: 'YEAR',
          minValue: 100000,
          maxValue: 150000
        }
      }
    };
    const parsed = parseJsonLdSalary(data);
    expect(parsed.salary_min).toBe(100000);
    expect(parsed.salary_max).toBe(150000);
    expect(parsed.salary_currency).toBe('USD');
    expect(parsed.salary_period).toBe('year');
  });

  it('parseSalaryString should handle unstructured salaries', () => {
    expect(parseSalaryString('от 100 000 ₽ на руки')).toEqual({
      salary_min: 100000,
      salary_currency: 'RUB',
      salary_period: 'month'
    });
    
    expect(parseSalaryString('$25 - $50 / hr')).toEqual({
      salary_min: 25,
      salary_max: 50,
      salary_currency: 'USD',
      salary_period: 'hour'
    });

    expect(parseSalaryString('261 900 — 371 000 руб.')).toEqual({
      salary_min: 261900,
      salary_max: 371000,
      salary_currency: 'RUB',
      salary_period: 'month'
    });
  });

  it('parseSalaryString reads short forms, thousands separators and the page\'s language', () => {
    // LinkedIn's signed-in job view abbreviates, its guest page spells the figures out
    expect(parseSalaryString('60K EUR/yr - 145K EUR/yr')).toEqual({
      salary_min: 60000, salary_max: 145000, salary_currency: 'EUR', salary_period: 'year',
    });
    expect(parseSalaryString('€60,000.00/yr - €145,000.00/yr')).toEqual({
      salary_min: 60000, salary_max: 145000, salary_currency: 'EUR', salary_period: 'year',
    });
    // The same page served in German: "hr" ends "Jahr" but never means an hourly rate there
    expect(parseSalaryString('60.000,00 €–145.000,00 €/Jahr')).toEqual({
      salary_min: 60000, salary_max: 145000, salary_currency: 'EUR', salary_period: 'year',
    });
    expect(parseSalaryString('$90.00-$155.00/hr')).toEqual({
      salary_min: 90, salary_max: 155, salary_currency: 'USD', salary_period: 'hour',
    });
    expect(parseSalaryString("CHF 120'000 - 140'000")).toEqual({ salary_min: 120000, salary_max: 140000 });
    expect(parseSalaryString('от 150 тыс. руб.')).toEqual({ salary_min: 150000, salary_currency: 'RUB', salary_period: 'month' });
    // A figure that is no rate: a Swedish krona amount is not thousands of kronor
    expect(parseSalaryString('100 000 kr')).toEqual({ salary_min: 100000, salary_max: 100000 });
  });

  it('normalizePeriod reads per-period abbreviations only as words of their own', () => {
    expect(normalizePeriod('/yr')).toBe('year');
    expect(normalizePeriod('$90 per hr')).toBe('hour');
    expect(normalizePeriod('40 hrs')).toBe('hour');
    expect(normalizePeriod('Jahr')).toBe('year');
    expect(normalizePeriod('Monat')).toBe('month');
    expect(normalizePeriod('за смену')).toBe('day');
    expect(normalizePeriod('Vollzeit')).toBeNull();
  });

  it('normalizeWorkplace should detect remote, hybrid, on-site', () => {
    expect(normalizeWorkplace('Удаленная работа')).toBe('remote');
    expect(normalizeWorkplace('Гибридный формат')).toBe('hybrid');
    expect(normalizeWorkplace('В офисе')).toBe('on-site');
  });

  it('cleanUrlParams and extractCanonicalUrl work as expected', () => {
    expect(cleanUrlParams('https://www.example.com/jobs/123?utm_source=test&ref=abc#section')).toBe('https://www.example.com/jobs/123');
    const htmlWithCanonical = '<html><head><link rel="canonical" href="https://example.com/canonical/job/456"></head></html>';
    expect(extractCanonicalUrl(htmlWithCanonical)).toBe('https://example.com/canonical/job/456');
  });
});

