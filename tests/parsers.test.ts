import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { registry } from '../src';

// Saved vacancy pages, anonymized with scripts/anonymize-fixture.mjs. The whole parse result of each page is
// pinned in tests/fixtures/expected: a parser change shows up as a diff there (update with `npm test -- -u`).
const fixturesDir = path.join(__dirname, 'fixtures');
const files = fs.readdirSync(fixturesDir).filter(f => f.endsWith('.html')).sort();
const sources = [
  { prefix: 'glassdoor-', source: 'Glassdoor', url: 'https://www.glassdoor.com/job-listing/job.htm?jl=1009581177659' },
  { prefix: 'geekjob-', source: 'GeekJob', url: 'https://geekjob.ru/vacancy/691aef77ce60ad56c3046275' },
  { prefix: 'layboard-', source: 'Layboard', url: 'https://layboard.com/vakansiya/2392607/job' },
  { prefix: 'habr-', source: 'Habr Career', url: 'https://career.habr.com/vacancies/1000168669' },
  { prefix: 'avito-', source: 'Avito', url: 'https://www.avito.ru/moskva/vakansii/job_8086146184' },
  { prefix: 'rabotaru-', source: 'Rabota.ru', url: 'https://www.rabota.ru/vacancy/54211993/' },
  { prefix: 'flru-', source: 'FL.ru', url: 'https://www.fl.ru/projects/5523901/job.html' },
  { prefix: 'upwork-', source: 'Upwork', url: 'https://www.upwork.com/jobs/~022104418223352040840/' },
  { prefix: 'superjob-', source: 'SuperJob', url: 'https://superjob.ru/vakansii/job-52236624.html' },
  { prefix: 'indeed-', source: 'Indeed', url: 'https://de.indeed.com/viewjob?jk=baeede3fdb6f9f89' },
];

// Pages a parser reads only partly, with the reason; the test flips when a parser learns them
const knownGaps: Record<string, string> = {
  'avito-2.html': 'Avito shift work layout: hashed class names and no data-marker around the description',
};

const parseFixture = (file: string, url: string) => registry.parse(url, fs.readFileSync(path.join(fixturesDir, file), 'utf8'));

describe('Saved HTML parser contracts', () => {
  it('every fixture belongs to a known source', () => {
    expect(files.filter(f => !sources.some(s => f.startsWith(s.prefix)))).toEqual([]);
  });

  for (const { prefix, source, url } of sources) {
    const fixtures = files.filter(file => file.startsWith(prefix));
    it(`${source}: has saved pages`, () => {
      expect(fixtures.length).toBeGreaterThan(0);
    });
    for (const file of fixtures) {
      it(`${source}: ${file}`, async () => {
        const data = await parseFixture(file, url);
        expect(data.source).toBe(source);
        expect(data.title).toBeTruthy();
        if (knownGaps[file]) expect(data.description, knownGaps[file]).toBeFalsy();
        else expect(data.description).toBeTruthy();
        await expect(JSON.stringify(data, null, 2) + '\n').toMatchFileSnapshot(`fixtures/expected/${file.replace(/\.html$/, '.json')}`);
      }, 30000);
    }
  }

  it('fills what a parser missed from the page\'s JSON-LD JobPosting', async () => {
    const html = `<html><head><title>Careers</title><script type="application/ld+json">${JSON.stringify({
      '@type': 'JobPosting', title: 'Backend Engineer', description: '<p>Build <b>APIs</b></p>',
      hiringOrganization: { '@type': 'Organization', name: 'Acme Robotics' },
      jobLocation: { '@type': 'Place', address: { addressLocality: 'Berlin', addressCountry: { '@type': 'Country', name: 'Germany' } } },
      baseSalary: { '@type': 'MonetaryAmount', currency: 'EUR', value: { '@type': 'QuantitativeValue', minValue: 70000, maxValue: 90000, unitText: 'YEAR' } },
    })}</script></head><body><h1>Backend Engineer</h1></body></html>`;
    const data = await registry.parse('https://careers.example.com/jobs/42', html);
    expect(data).toMatchObject({ company: 'Acme Robotics', location: 'Berlin, Germany', city: 'Berlin', country: 'Germany', salary_min: 70000, salary_max: 90000, salary_currency: 'EUR' });
  });

  it('LinkedIn: self-contained HTML contract', async () => {
    const data = await registry.parse('https://www.linkedin.com/jobs/view/4460516197/', '<html><body><h1 class="top-card-layout__title">Python Engineer</h1><a class="topcard__org-name-link">Test Corp</a><div class="description__text">Build Python services</div></body></html>');
    expect(data.source).toBe('LinkedIn');
    expect(data.title).toBe('Python Engineer');
    expect(data.company).toBe('Test Corp');
  });

  it('Indeed: salary from JSON-LD', async () => {
    const data = await parseFixture('indeed-1.html', 'https://de.indeed.com/viewjob?jk=baeede3fdb6f9f89');
    expect(data.company).toBe('n8n');
    expect(data.salary_min).toBe(72800);
    expect(data.salary_max).toBe(144400);
    expect(data.salary_currency).toBe('EUR');
    expect(data.salary_period).toBe('year');
  });

  it('Upwork: the budget is the hourly range, not the client\'s spending or the weekly hours', async () => {
    const url = 'https://www.upwork.com/jobs/~022104418223352040840/';
    expect(await parseFixture('upwork-2.html', url)).toMatchObject({ salary_min: 20, salary_max: 40, salary_period: 'hour' });
    const noBudget = await parseFixture('upwork-5.html', url);
    expect(noBudget.salary_min).toBeUndefined();
  });

  it('should normalize URLs properly across parsers', () => {
    const rawLinkedIn = 'https://www.linkedin.com/jobs/search-results/?currentJobId=4460516197&eBP=NON_CHARGEABLE_CHANNEL&refId=hdqrIZIq3pleSxJ6sU0mPQ%3D%3D&trackingId=hAEzi3&keywords=Full+Stack+Engineer&origin=QUALIFICATION_LANDING&geoId=105646813';
    expect(registry.normalizeUrl(rawLinkedIn)).toBe('https://www.linkedin.com/jobs/view/4460516197/');

    // Slug URLs from any country subdomain, percent-encoded slugs and a trailing "?#" are the same posting
    const linkedInSlugs: Array<[string, string]> = [
      ['https://fr.linkedin.com/jobs/view/d%C3%A9veloppeur-react-native-android-ios-f-h-x-at-amaris-consulting-part-of-mantu-4493971447?#', '4493971447'],
      ['https://fr.linkedin.com/jobs/view/d%C3%A9veloppeur-react-native-android-ios-f-h-x-at-amaris-consulting-part-of-mantu-4493971447', '4493971447'],
      ['https://ge.linkedin.com/jobs/view/senior-flutter-engineer-tmt-at-idt-corporation-4500441599?#', '4500441599'],
      ['https://www.linkedin.com/jobs/view/4494819473/?trackingId=abc', '4494819473'],
      ['https://www.linkedin.com/jobs/view/4494819473', '4494819473'],
    ];
    for (const [url, jobId] of linkedInSlugs) {
      expect(registry.extractJobId(url)).toBe(jobId);
      expect(registry.normalizeUrl(url)).toBe(`https://www.linkedin.com/jobs/view/${jobId}/`);
    }

    const rawGlassdoor = 'https://www.glassdoor.com/job-listing/senior-engineer?jl=100987654321&pos=101&ao=123';
    expect(registry.normalizeUrl(rawGlassdoor)).toBe('https://www.glassdoor.com/job-listing/job.htm?jl=100987654321');

    const rawGeekjob = 'https://geekjob.ru/vacancy/64f8a1b2c3d4e5f6?utm_source=tg&utm_medium=post';
    expect(registry.normalizeUrl(rawGeekjob)).toBe('https://geekjob.ru/vacancy/64f8a1b2c3d4e5f6');

    const rawHabr = 'https://career.habr.com/vacancies/1000123456?type=all';
    expect(registry.normalizeUrl(rawHabr)).toBe('https://career.habr.com/vacancies/1000123456');

    const rawUpwork = 'https://www.upwork.com/jobs/~01abc123def456?source=search';
    expect(registry.normalizeUrl(rawUpwork)).toBe('https://www.upwork.com/jobs/~01abc123def456/');

    const rawIndeed = 'https://de.indeed.com/viewjob?jk=294318deae1b3655&from=hp.jobsForYou&tk=123&vjs=3';
    expect(registry.normalizeUrl(rawIndeed)).toBe('https://de.indeed.com/viewjob?jk=294318deae1b3655');

    const rawIndeedSearch = 'https://de.indeed.com/jobs?q=engineer&l=berlin&vjk=baeede3fdb6f9f89';
    expect(registry.normalizeUrl(rawIndeedSearch)).toBe('https://de.indeed.com/viewjob?jk=baeede3fdb6f9f89');
  });
});
