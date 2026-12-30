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
  { prefix: 'hhru-', source: 'hh.ru', url: 'https://ekaterinburg.hh.ru/vacancy/140630375?hhtmFrom=main' },
  { prefix: 'habr-', source: 'Habr Career', url: 'https://career.habr.com/vacancies/1000168669' },
  { prefix: 'avito-', source: 'Avito', url: 'https://www.avito.ru/moskva/vakansii/job_8086146184' },
  { prefix: 'rabotaru-', source: 'Rabota.ru', url: 'https://www.rabota.ru/vacancy/54211993/' },
  { prefix: 'flru-', source: 'FL.ru', url: 'https://www.fl.ru/projects/5523901/job.html' },
  { prefix: 'upwork-', source: 'Upwork', url: 'https://www.upwork.com/jobs/~022104418223352040840/' },
  { prefix: 'superjob-', source: 'SuperJob', url: 'https://superjob.ru/vakansii/job-52236624.html' },
  { prefix: 'indeed-', source: 'Indeed', url: 'https://de.indeed.com/viewjob?jk=baeede3fdb6f9f89' },
  { prefix: 'linkedin-', source: 'LinkedIn', url: 'https://www.linkedin.com/jobs/view/4427208876/' },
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
      jobLocationType: 'TELECOMMUTE',
    })}</script></head><body><h1>Backend Engineer</h1></body></html>`;
    const data = await registry.parse('https://careers.example.com/jobs/42', html);
    expect(data).toMatchObject({ company: 'Acme Robotics', location: 'Berlin, Germany', city: 'Berlin', country: 'Germany', salary_min: 70000, salary_max: 90000, salary_currency: 'EUR', workplace_type: 'remote' });
  });

  it('LinkedIn: self-contained HTML contract', async () => {
    const data = await registry.parse('https://www.linkedin.com/jobs/view/4460516197/', '<html><body><h1 class="top-card-layout__title">Python Engineer</h1><a class="topcard__org-name-link">Test Corp</a><div class="description__text">Build Python services</div></body></html>');
    expect(data.source).toBe('LinkedIn');
    expect(data.title).toBe('Python Engineer');
    expect(data.company).toBe('Test Corp');
  });

  it('LinkedIn: the pay range from the compensation block, which replaced the page\'s JSON-LD', async () => {
    const guest = await parseFixture('linkedin-1.html', 'https://www.linkedin.com/jobs/view/4427208876/');
    expect(guest).toMatchObject({ company: 'Ashby', salary_min: 60000, salary_max: 145000, salary_currency: 'EUR', salary_period: 'year' });

    // An hourly rate in the title, no compensation block: the range stays unknown rather than guessed
    const hourly = await parseFixture('linkedin-2.html', 'https://www.linkedin.com/jobs/view/4498336310/');
    expect(hourly.salary_min).toBeUndefined();
    expect(hourly.workplace_type).toBe('remote');
  });

  it('LinkedIn: the workplace type the page states wins over the words in the description', async () => {
    const html = (top: string, body = '') => `<html><body><h1 class="job-details-jobs-unified-top-card__job-title">Backend Engineer</h1>${top}<div id="job-details">${body}</div></body></html>`;
    const onSite = await registry.parse('https://www.linkedin.com/jobs/view/4460516197/',
      html('<div class="job-details-fit-level-preferences"><button><span>On-site</span></button><button><span>Full-time</span></button></div>',
        'We are a remote-friendly company, but this role works from the Berlin office.'));
    expect(onSite.workplace_type).toBe('on-site');

    const hybrid = await registry.parse('https://www.linkedin.com/jobs/view/4460516197/',
      html('<span class="job-details-jobs-unified-top-card__workplace-type">Hybrid</span>'));
    expect(hybrid.workplace_type).toBe('hybrid');

    // Pay pills sit next to the workplace ones: only the figure with a currency is a salary
    const paid = await registry.parse('https://www.linkedin.com/jobs/view/4460516197/',
      html('<div><span class="job-details-preferences-and-skills__pill">Remote</span>'
        + '<span class="job-details-preferences-and-skills__pill">$120,000/yr - $150,000/yr</span>'
        + '<span class="job-details-preferences-and-skills__pill">Mid-Senior level</span></div>'));
    expect(paid).toMatchObject({ workplace_type: 'remote', salary_min: 120000, salary_max: 150000, salary_currency: 'USD', salary_period: 'year' });
  });

  it('LinkedIn: a closed vacancy in the language of its country, and by its badge', async () => {
    const page = (body: string) => `<html lang="de"><body><h2 class="top-card-layout__title">Go Dev</h2>${body}</body></html>`;
    const url = 'https://www.linkedin.com/jobs/view/4460516197/';
    const german = await registry.parse(url, page('<figure><figcaption>Es werden keine Bewerbungen mehr angenommen</figcaption></figure>'));
    expect(german.is_closed).toBe(true);
    expect((await registry.parse(url, page('<span class="topcard__flavor--closed">Geschlossen</span>'))).is_closed).toBe(true);
    expect((await registry.parse(url, page('<figcaption>Mehr als 200 Bewerbungen</figcaption>'))).is_closed).toBe(false);
  });

  it('LinkedIn: the signed-in job view of late 2026, with hashed class names', async () => {
    // A real page the extension sends; it states the pay and the workplace type only in the top card's pills
    const data = await parseFixture('linkedin-3.html', 'https://www.linkedin.com/jobs/view/4427208876/');
    expect(data).toMatchObject({
      title: 'Design Engineer - EU', company: 'Ashby', company_url: 'https://www.linkedin.com/company/ashbyhq',
      location: 'Berlin, Berlin, Germany', workplace_type: 'remote',
      salary_min: 60000, salary_max: 145000, salary_currency: 'EUR', salary_period: 'year',
    });
    expect(data.description).toContain('Design Engineer');

    // The pill wins over a word in the description: the same page, hybrid by its pill
    const html = fs.readFileSync(path.join(fixturesDir, 'linkedin-3.html'), 'utf8').replace(/>Remote</, '>Hybrid<');
    expect((await registry.parse('https://www.linkedin.com/jobs/view/4427208876/', html)).workplace_type).toBe('hybrid');
  });

  it('LinkedIn: the signed-in job view states pay and workplace type in short-form pills', async () => {
    // What the job view shows under the title, as the page's own HTML has it (the extension sends this one)
    const pills = `<div class="job-details-fit-level-preferences">
      <button type="button"><strong>60K EUR/yr - 145K EUR/yr</strong></button>
      <button type="button"><svg></svg><strong>Remote</strong></button>
      <button type="button"><svg></svg><strong>Full-time</strong></button>
    </div>`;
    const data = await registry.parse('https://www.linkedin.com/jobs/view/4427208876/',
      `<html><body><h1 class="job-details-jobs-unified-top-card__job-title">Design Engineer - EU</h1>${pills}`
      + '<div id="job-details">We are hiring a design engineer.</div></body></html>');
    expect(data).toMatchObject({
      workplace_type: 'remote', salary_min: 60000, salary_max: 145000, salary_currency: 'EUR', salary_period: 'year',
    });
  });

  it('Indeed: salary from JSON-LD', async () => {
    const data = await parseFixture('indeed-1.html', 'https://de.indeed.com/viewjob?jk=baeede3fdb6f9f89');
    expect(data.company).toBe('n8n');
    expect(data.salary_min).toBe(72800);
    expect(data.salary_max).toBe(144400);
    expect(data.salary_currency).toBe('EUR');
    expect(data.salary_period).toBe('year');
  });

  it('hh.ru: one URL for every city subdomain; ad links keep their query', () => {
    expect(registry.normalizeUrl('https://spb.hh.ru/vacancy/140630375?query=php&hhtmFrom=main')).toBe('https://hh.ru/vacancy/140630375');
    const ad = 'https://adsrv.hh.ru/click?b=1&place=35';
    expect(registry.normalizeUrl(ad)).toBe(ad);
    // The page behind an ad link names its vacancy, which may live on a sister domain
    expect(registry.normalizeUrl(ad, '<link rel="canonical" href="https://astana.hh.kz/vacancy/134966766">')).toBe('https://hh.ru/vacancy/134966766');
    expect(registry.find('https://nothh.ru/vacancy/1')?.source).not.toBe('hh.ru');
  });

  // The anonymized pages have no embedded state (it holds the reader's account): these tests build it
  const hhPage = (vacancy: object, body = '') => {
    const state = JSON.stringify({ vacancyView: { vacancyFull: { vacancy } } });
    return `${body}<template id="HH-Lux-InitialState">${state.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&#34;')}</template>`;
  };
  const hhUrl = 'https://hh.ru/vacancy/120000000';

  it('hh.ru: an archived vacancy that hides its text has it in the embedded state', async () => {
    const body = `<title>Вакансия Грузчик (вакансия в архиве c 28 мая 2025)</title>
      <h1 data-qa="vacancy-title">Грузчик<div data-qa="vacancy-title-archived-text">В архиве с 28 мая 2025</div></h1>`;
    const vacancy = { vacancyId: 120000000, description: '<p>Обязанности:</p> <ul><li>Погрузка &amp; разгрузка</li></ul>', area: { name: 'Челябинск', countryIsoCode: 'RU' } };
    const data = await registry.parse(hhUrl, hhPage(vacancy, body));
    expect(data).toMatchObject({ title: 'Грузчик', is_closed: true, city: 'Челябинск', country: 'Russia' });
    expect(data.description).toMatch(/^Обязанности:\n+Погрузка & разгрузка$/);

    // The state of another vacancy, left from the page before, and a broken one are not used
    expect((await registry.parse(hhUrl, hhPage({ ...vacancy, vacancyId: 1 }, body))).description).toBeUndefined();
    expect((await registry.parse(hhUrl, `${body}<template id="HH-Lux-InitialState">{broken</template>`)).title).toBe('Грузчик');
  });

  it('hh.ru: the pay is the figure on the page with its own period and currency', async () => {
    const pay = async (compensation: object) => {
      const { salary_min, salary_max, salary_currency, salary_period } = await registry.parse(hhUrl, hhPage({ vacancyId: 120000000, compensation }));
      return [salary_min, salary_max, salary_currency, salary_period];
    };
    expect(await pay({ from: 63000, to: 68400, perModeFrom: 350, perModeTo: 380, currencyCode: 'RUR', mode: 'HOUR' })).toEqual([350, 380, 'RUB', 'hour']);
    expect(await pay({ from: 6266, to: 6266, perModeFrom: 188000, perModeTo: 188000, currencyCode: 'RUR', mode: 'FLY_IN_FLY_OUT' })).toEqual([188000, 188000, 'RUB', undefined]);
    expect(await pay({ from: 1500, perModeFrom: 1500, currencyCode: 'BYR', mode: 'MONTH' })).toEqual([1500, undefined, 'BYN', 'month']);
    expect(await pay({ noCompensation: true })).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('hh.ru: countries are named as in the other parsers', async () => {
    const country = async (countryIsoCode: string) => (await registry.parse(hhUrl, hhPage({ vacancyId: 120000000, area: { name: 'X', countryIsoCode } }))).country;
    expect([await country('AE'), await country('GB'), await country('US')]).toEqual(['UAE', 'UK', 'USA']);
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
      // Job alert emails link through /comm/ with tracking and a one-time sign-in token
      ['https://www.linkedin.com/comm/jobs/view/4504578439/?trackingId=Pplice7enTINJf8AjNmCtw%3D%3D&refId=uiDMGgeZaC6bi%2BpXvNtWjw%3D%3D&trk=eml-email_job_alert_digest_01&otpToken=MzA0MTc1', '4504578439'],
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
