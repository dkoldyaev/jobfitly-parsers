import { describe, it, expect } from 'vitest';
// @ts-expect-error plain ESM script without types
import { anonymize } from '../scripts/anonymize-fixture.mjs';

const page = `<!DOCTYPE html><html><head>
<link rel="canonical" href="https://jobs.example.com/vacancy/1?utm=x">
<link rel="stylesheet" href="/app.css"><meta name="csrf-token" content="secret-token">
<script>window.__STATE__ = {"session":"abc"}</script>
<script type="application/ld+json">{"@type":"JobPosting","title":"Engineer","description":"Write to hr@corp.com"}</script>
</head><body>
<nav class="sidebar"><span class="rr-mask">Ivan Petrov</span><a href="/profile?id=42" data-user-id="42">Profile</a></nav>
<h1 data-testid="title" style="color:red" onclick="track()">Engineer</h1>
<div class="rr-mask">$40.00</div>
<p>Call +7 (999) 123-45-67 or ivan.petrov@mail.ru, salary 120 000 ₽. Ivan Petrov will answer.</p>
<a href="mailto:boss@corp.com">mail</a><input value="my search"><img src="https://cdn/avatar.png" alt="Ivan Petrov">
</body></html>`;

describe('anonymize-fixture', () => {
  const out: string = anonymize(page, { redact: ['Ivan Petrov', 'Petrov'] });

  it('drops scripts, styles and tokens but keeps JSON-LD and the canonical link', () => {
    expect(out).not.toContain('__STATE__');
    expect(out).not.toContain('secret-token');
    expect(out).not.toContain('app.css');
    expect(out).toContain('application/ld+json');
    expect(out).toContain('<link rel="canonical" href="https://jobs.example.com/vacancy/1?utm=x">');
  });

  it('masks e-mail addresses, phones and the given names everywhere', () => {
    expect(out).not.toMatch(/Petrov|ivan\.petrov|hr@corp|boss@corp|999/);
    expect(out).toContain('person@example.com');
    expect(out).toContain('+0 000 000-00-00');
    expect(out).toContain('Jane Doe will answer');
  });

  it('keeps what parsers read: selectors, job text, salary, private-marked job content', () => {
    expect(out).toContain('<h1 data-testid="title">Engineer</h1>');
    expect(out).toContain('salary 120 000 ₽');
    expect(out).toContain('$40.00');
  });

  it('strips tracking: inline handlers, styles, data attributes, link queries, form values, media', () => {
    expect(out).not.toMatch(/onclick|style=|data-user-id|id=42|my search|avatar\.png/);
    expect(out).toContain('href="/profile"');
  });
});
